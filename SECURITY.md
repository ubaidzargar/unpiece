# Security and threat model

## Reporting a vulnerability

Please report security problems privately, not in a public issue. Until a dedicated address exists, open a GitHub security advisory on this repository ("Report a vulnerability" under the Security tab).

## What Unpiece protects against

- **Accidental disclosure** of identifiers and secrets to AI services by the user.
- **Gradual profiling** across many chats with the same AI service (Mosaic Guard).

## What Unpiece does not protect against

Being honest about limits matters more for a privacy tool than anything else.

1. **The AI website's own scripts can see restored values.** When "Show real values in replies" is on, real values are written back into the page so you can read them. The website's code could, in principle, read that text. If that matters to you, turn the setting off in the popup; you will then see labels like `[AADHAAR_1]` in replies.
2. **Anything Unpiece doesn't detect is sent.** Detection is pattern-based in v0.1. Names, addresses and free-form personal stories are mostly not caught yet.
3. **Files, images and voice** are not inspected in v0.1.
4. **Other browser extensions** with access to the same pages can read what you type, before or after Unpiece.
5. **Malware or a compromised browser** is out of scope.
6. **Mosaic Guard is a heuristic.** Its weights are illustrative defaults; a low score is not a guarantee of anonymity.
7. **Site changes.** If an AI website changes how its message box or Send button works, interception can fail until its adapter is updated. Unpiece is generic by design (any text box, Enter key, any "Send" button), but this is still the most likely failure.

## What is stored

- Per AI website: which *categories* of detail were shared (e.g. "employer") and which *types* of identifier were sent with real values. Never message text and never actual values.
- A list of up to 500 recent actions (site, action, categories, time).
- Encrypted with AES-GCM 256. The key is generated on your device with WebCrypto, marked non-extractable, and kept in the extension's IndexedDB. Clearing browser data for the extension erases the key and therefore the data.
- **Values vault (v0.2):** label → real value, per AI site, kept until you delete it in the popup. Locked with a random AES-256-GCM data key. That data key is itself locked by the device key, or, if you add a passphrase, by a key made from it (PBKDF2-SHA256, 600,000 rounds). With a passphrase, the unlocked key lives only in browser session memory and locks itself after 30 idle minutes or when the browser closes. There is no way to recover a forgotten passphrase.
- **Never stored, not even locked:** CVV, OTP and PINs, passwords, API keys, card numbers. They are hidden from the AI and kept only in the open tab's memory.

## Desktop guard (Mac)

Reads and writes the clipboard with the Mac's own `pbpaste`/`pbcopy` and asks with system dialogs. Values are kept in memory only and forgotten when the guard stops. It sees only copied text, not typing in other apps.

## Android keyboard

No internet permission. Values are kept in memory only. The Mosaic Guard tally (kinds of detail, never the words) is in the app's private storage. Password fields are never analysed.

## Network

The extension makes no network requests. It requests only the `storage` permission and runs only on the AI chat sites listed in `manifest.json`.
