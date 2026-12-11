#!/usr/bin/env python3
"""
Unpiece Guard for desktop AI apps (ChatGPT app, Claude app, any app).

Watches the clipboard on your computer:
  * You copy text with an Aadhaar, PAN, card number…  ->  it asks to replace the
    clipboard with a safe version ([AADHAAR_1]) before you paste it into an AI app.
  * You copy an AI reply that contains those labels   ->  it offers to put the
    real values back, on your computer only.

Runs entirely on your computer. No network. No extra installs.
Mac: uses pbpaste/pbcopy and the Mac's own dialogs. Windows: PowerShell (experimental).

Limits (v0.2): it sees only what you copy and paste, not what you type directly
into an app. Hidden values are kept in memory until you quit the guard.

Run:   python3 unpiece_guard.py
Stop:  Ctrl+C
SPDX-License-Identifier: Apache-2.0
"""
import os
import platform
import re
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import unpiece_core as U  # noqa: E402

LABEL_RX = re.compile(r'\[([A-Z0-9_]+?)_(\d+)\]')
NEVER_KEEP = {t.upper() for t in U.NEVER_KEEP}


def mask(v):
    v = str(v)
    return '•' * len(v) if len(v) <= 6 else v[:2] + '•' * max(3, len(v) - 6) + v[-4:]


# ----------------------------------------------------------------- backends
class MacBackend:
    env = dict(os.environ, LANG='en_US.UTF-8', LC_ALL='en_US.UTF-8')

    def read(self):
        r = subprocess.run(['pbpaste'], capture_output=True, env=self.env)
        return r.stdout.decode('utf-8', 'replace')

    def write(self, text):
        subprocess.run(['pbcopy'], input=text.encode('utf-8'), env=self.env)

    def ask(self, message, yes, no):
        esc = lambda s: s.replace('\\', '\\\\').replace('"', '\\"')
        script = (f'display dialog "{esc(message)}" with title "Unpiece" buttons {{"{esc(no)}", "{esc(yes)}"}} '
                  f'default button "{esc(yes)}" with icon caution giving up after 120')
        r = subprocess.run(['osascript', '-e', script], capture_output=True, text=True)
        return f'button returned:{yes}' in r.stdout

    def notify(self, message):
        esc = message.replace('\\', '\\\\').replace('"', '\\"')
        subprocess.run(['osascript', '-e', f'display notification "{esc}" with title "Unpiece"'], capture_output=True)


class WindowsBackend:  # experimental, untested
    def _ps(self, cmd, data=None):
        return subprocess.run(['powershell', '-NoProfile', '-Command', cmd], input=data, capture_output=True)

    def read(self):
        return self._ps('Get-Clipboard -Raw').stdout.decode('utf-8', 'replace').rstrip('\r\n')

    def write(self, text):
        self._ps('[Console]::InputEncoding=[Text.Encoding]::UTF8; [Console]::In.ReadToEnd() | Set-Clipboard', text.encode('utf-8'))

    def ask(self, message, yes, no):
        m = message.replace("'", "''")
        r = self._ps("Add-Type -AssemblyName System.Windows.Forms; "
                     f"[System.Windows.Forms.MessageBox]::Show('{m}', 'Unpiece', 'YesNo', 'Warning')")
        return b'Yes' in r.stdout

    def notify(self, message):
        print('Unpiece:', message)


# ----------------------------------------------------------------- guard logic
class Guard:
    def __init__(self, backend):
        self.b = backend
        self.map = {}                 # label -> value, memory only
        self.last_seen = None
        self.ignore = set()           # texts the user chose to keep, or that we wrote

    def tick(self):
        text = self.b.read()
        if not text or text == self.last_seen:
            return None
        self.last_seen = text
        if text in self.ignore:
            return None
        r = U.analyze(text)
        if r['findings']:
            return self._offer_protect(text, r['findings'])
        if LABEL_RX.search(text) and any(lbl in self.map for lbl in self._labels(text)):
            return self._offer_restore(text)
        return None

    def _labels(self, text):
        return {f'[{m.group(1)}_{m.group(2)}]' for m in LABEL_RX.finditer(text)}

    def _offer_protect(self, text, findings):
        kinds = []
        for f in findings:
            item = f"{f['label']}: {mask(f['value'])}"
            if item not in kinds: kinds.append(item)
        msg = ('You copied private details:\n\n' + '\n'.join('• ' + k for k in kinds[:6]) +
               '\n\nReplace your clipboard with a safe version before pasting into an AI app?')
        if not self.b.ask(msg, 'Replace with safe version', 'Keep as is'):
            self.ignore.add(text)
            return 'kept'
        safe, mapping = U.redact(text, findings, self.map)
        for label, value in mapping.items():
            m = LABEL_RX.fullmatch(label)
            if m and m.group(1) in NEVER_KEEP:
                continue              # CVV, OTP, passwords…: hidden and forgotten
            self.map[label] = value
        self.b.write(safe)
        self.ignore.add(safe); self.last_seen = safe
        self.b.notify('Clipboard protected. Paste it into the AI app.')
        return 'protected'

    def _offer_restore(self, text):
        n = len([l for l in self._labels(text) if l in self.map])
        if not self.b.ask(f'This text has {n} hidden value{"s" if n != 1 else ""} from Unpiece.\n\n'
                          'Put the real values back in your clipboard? (Stays on this computer.)',
                          'Put real values back', 'Leave labels'):
            self.ignore.add(text)
            return 'left'
        out = U.restore(text, self.map)
        self.b.write(out)
        self.ignore.add(out); self.last_seen = out
        return 'restored'


def main():
    system = platform.system()
    if system == 'Darwin': backend = MacBackend()
    elif system == 'Windows': backend = WindowsBackend()
    else:
        print('Unpiece Guard supports Mac (and experimental Windows) for now.'); return 1
    g = Guard(backend)
    g.last_seen = backend.read()      # don't react to whatever was already copied
    print('Unpiece Guard is on. Copy text as usual; it warns before private details reach an AI app.')
    print('Hidden values are kept in memory only. Press Ctrl+C to stop.')
    try:
        while True:
            try:
                g.tick()
            except Exception as e:  # keep guarding even if one check fails
                print('Unpiece: skipped one check:', e)
            time.sleep(0.7)
    except KeyboardInterrupt:
        print('\nUnpiece Guard stopped. Hidden values were forgotten.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
