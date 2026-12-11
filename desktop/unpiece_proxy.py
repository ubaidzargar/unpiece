#!/usr/bin/env python3
"""
Unpiece Proxy for coding agents (OpenCode, Claude Code, Aider…) and any tool
that lets you change the AI address ("base URL").

    your tool  ->  http://127.0.0.1:8787/<provider>/...  ->  the real AI company
                   hides Aadhaar, PAN, keys, passwords…      gets labels only
                   puts real values back in replies,
                   including file edits the agent makes

Runs only on your computer. Unpiece has no server. Values are kept in memory
and forgotten when the proxy stops. Logs never show values.

Run:   python3 unpiece_proxy.py          (Ctrl+C to stop)
Providers:  /anthropic  /openai  /zen  /openrouter  /deepseek  /gemini
SPDX-License-Identifier: Apache-2.0
"""
import copy
import json
import os
import re
import sys
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import unpiece_core as U  # noqa: E402

PORT = int(os.environ.get('UNPIECE_PORT', '8787'))
UPSTREAMS = {
    'anthropic': 'https://api.anthropic.com',
    'openai': 'https://api.openai.com',
    'zen': 'https://opencode.ai/zen',
    'openrouter': 'https://openrouter.ai/api',
    'deepseek': 'https://api.deepseek.com',
    'gemini': 'https://generativelanguage.googleapis.com',
}
# Tests point providers at a local fake server with UNPIECE_UPSTREAMS='{"anthropic":"http://127.0.0.1:9999"}'
UPSTREAMS.update(json.loads(os.environ.get('UNPIECE_UPSTREAMS', '{}')))

# Only text the user or their files contribute is checked: message content, system prompts, tool results.
TEXT_KEYS = {'messages', 'system', 'input', 'instructions', 'prompt', 'contents', 'systemInstruction'}
SKIP_KEYS = {'model', 'tools', 'tool_choice', 'metadata', 'stream', 'max_tokens', 'temperature', 'top_p',
             'stop', 'id', 'type', 'role', 'name', 'tool_use_id', 'tool_call_id', 'cache_control', 'signature'}
LABEL_TAIL = re.compile(r'\[[A-Z0-9_ ]{0,24}$')     # a label that may continue in the next streamed piece
HOP = {'host', 'content-length', 'accept-encoding', 'connection', 'transfer-encoding', 'keep-alive'}


class Session:
    def __init__(self):
        self.map = {}
        self.lock = threading.Lock()

    def redact_text(self, s, counts):
        found = U.detect(s)
        if not found:
            return s
        with self.lock:
            safe, self.map = U.redact(s, found, self.map)
        for f in found:
            counts[f['label']] = counts.get(f['label'], 0) + 1
        return safe

    def restore(self, s, in_json=False):
        if '[' not in s and '_' not in s:
            return s
        with self.lock:
            m = dict(self.map)
        if not m:
            return s
        if in_json:   # value is going inside a JSON string (streamed tool arguments)
            m = {k: json.dumps(v)[1:-1] for k, v in m.items()}
        return U.restore(s, m)


S = Session()


def walk_redact(node, counts, inside=False):
    if isinstance(node, str):
        return S.redact_text(node, counts) if inside else node
    if isinstance(node, list):
        return [walk_redact(x, counts, inside) for x in node]
    if isinstance(node, dict):
        out = {}
        for k, v in node.items():
            if k in SKIP_KEYS and not isinstance(v, (dict, list)) and k != 'text':
                out[k] = v
            elif k in ('tools', 'tool_choice', 'metadata'):
                out[k] = v
            else:
                out[k] = walk_redact(v, counts, inside or k in TEXT_KEYS)
        return out
    return node


def walk_restore(node):
    if isinstance(node, str):
        return S.restore(node)
    if isinstance(node, list):
        return [walk_restore(x) for x in node]
    if isinstance(node, dict):
        return {k: walk_restore(v) for k, v in node.items()}
    return node


# ----------------------------------------------------------------- streaming
DELTA_PATHS = [
    # (path to the text field, is it a piece of JSON)
    (('delta', 'text'), False),                     # Anthropic text
    (('delta', 'partial_json'), True),              # Anthropic tool input
    (('delta', 'thinking'), False),
]


def _get(d, path):
    for p in path:
        if not isinstance(d, dict) or p not in d:
            return None
        d = d[p]
    return d


def _set(d, path, val):
    for p in path[:-1]:
        d = d[p]
    d[path[-1]] = val


class StreamFixer:
    """Restores labels in streamed replies, even when a label is split across pieces."""

    def __init__(self):
        self.hold = {}       # field key -> held text
        self.last = {}       # field key -> (event name, data template, path)

    def _fields(self, data):
        out = []
        for path, is_json in DELTA_PATHS:
            v = _get(data, path)
            if isinstance(v, str):
                out.append((('a', data.get('index', 0)) + path, path, is_json))
        for ci, ch in enumerate(data.get('choices') or []):            # OpenAI chat
            if not isinstance(ch, dict):
                continue
            if isinstance(_get(ch, ('delta', 'content')), str):
                out.append((('o', ci, 'content'), ('choices', ci, 'delta', 'content'), False))
            for ti, tc in enumerate(_get(ch, ('delta', 'tool_calls')) or []):
                if isinstance(_get(tc, ('function', 'arguments')), str):
                    out.append((('o', ci, 't', ti), ('choices', ci, 'delta', 'tool_calls', ti, 'function', 'arguments'), True))
        if data.get('type') == 'response.output_text.delta' and isinstance(data.get('delta'), str):   # OpenAI responses
            out.append((('r', data.get('output_index', 0)), ('delta',), False))
        if data.get('type') == 'response.function_call_arguments.delta' and isinstance(data.get('delta'), str):
            out.append((('rf', data.get('output_index', 0)), ('delta',), True))
        return out

    def fix(self, event, data):
        """Returns a list of (event, data) to send in place of this one."""
        out = []
        for key, path, is_json in self._fields(data):
            text = self.hold.pop(key, '') + _getp(data, path)
            m = LABEL_TAIL.search(text)
            keep = text[m.start():] if m else ''
            if keep:
                text = text[:m.start()]
                self.hold[key] = keep
            _setp(data, path, S.restore(text, in_json=is_json))
            self.last[key] = (event, copy.deepcopy(data), path, is_json)
        # A block or message is ending: flush anything still held, as an extra piece first.
        ending = data.get('type') in ('content_block_stop', 'message_delta', 'message_stop', 'response.output_text.done',
                                      'response.function_call_arguments.done', 'response.completed') or \
            any(isinstance(ch, dict) and ch.get('finish_reason') for ch in (data.get('choices') or []))
        if ending:
            for key in list(self.hold):
                ev, tmpl, path, is_json = self.last.get(key, (None, None, None, None))
                held = self.hold.pop(key)
                if tmpl is not None:
                    piece = copy.deepcopy(tmpl)
                    _setp(piece, path, S.restore(held, in_json=is_json))
                    out.append((ev, piece))
        out.append((event, data))
        return out


def _getp(d, path):
    for p in path:
        d = d[p]
    return d


def _setp(d, path, val):
    for p in path[:-1]:
        d = d[p]
    d[path[-1]] = val


# ----------------------------------------------------------------- server
class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *args):
        pass

    def _route(self):
        parts = self.path.lstrip('/').split('/', 1)
        base = UPSTREAMS.get(parts[0])
        if not base:
            return None
        return base + '/' + (parts[1] if len(parts) > 1 else '')

    def do_GET(self):
        self._proxy(None)

    def do_POST(self):
        n = int(self.headers.get('Content-Length') or 0)
        self._proxy(self.rfile.read(n) if n else b'')

    def _proxy(self, body):
        url = self._route()
        if not url:
            msg = json.dumps({'error': 'Unknown provider. Use one of: ' + ', '.join('/' + k for k in UPSTREAMS)}).encode()
            self.send_response(404); self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(msg))); self.end_headers(); self.wfile.write(msg)
            return
        counts = {}
        if body and 'json' in (self.headers.get('Content-Type') or '') and not self.headers.get('Content-Encoding'):
            try:
                body = json.dumps(walk_redact(json.loads(body), counts), ensure_ascii=False).encode('utf-8')
            except ValueError:
                pass
        if counts:
            print('Unpiece: hid ' + ', '.join(f'{n} × {k}' for k, n in counts.items()) +
                  f' before sending to {self.path.split("/")[1]}', flush=True)
        headers = {k: v for k, v in self.headers.items() if k.lower() not in HOP}
        headers['Accept-Encoding'] = 'identity'
        req = urllib.request.Request(url, data=body, method=self.command, headers=headers)
        try:
            resp = urllib.request.urlopen(req, timeout=600)
        except urllib.error.HTTPError as e:
            resp = e
        except Exception as e:
            msg = json.dumps({'error': f'Unpiece proxy could not reach {url}: {e}'}).encode()
            self.send_response(502); self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(msg))); self.end_headers(); self.wfile.write(msg)
            return
        ctype = resp.headers.get('Content-Type', '')
        self.send_response(resp.status)
        for k, v in resp.headers.items():
            if k.lower() not in HOP and k.lower() != 'content-encoding':
                self.send_header(k, v)
        if 'text/event-stream' in ctype:
            self.send_header('Transfer-Encoding', 'chunked'); self.end_headers()
            self._stream(resp)
        else:
            data = resp.read()
            if 'json' in ctype:
                try:
                    data = json.dumps(walk_restore(json.loads(data)), ensure_ascii=False).encode('utf-8')
                except ValueError:
                    pass
            self.send_header('Content-Length', str(len(data))); self.end_headers()
            self.wfile.write(data)

    def _chunk(self, b):
        if b:
            self.wfile.write(f'{len(b):X}\r\n'.encode() + b + b'\r\n'); self.wfile.flush()

    def _stream(self, resp):
        fixer = StreamFixer()
        event, datalines = None, []

        def emit(ev, payload):
            out = (f'event: {ev}\n' if ev else '') + f'data: {payload}\n\n'
            self._chunk(out.encode('utf-8'))

        def flush():
            nonlocal event, datalines
            if not datalines and event is None:
                return
            raw = '\n'.join(datalines)
            try:
                data = json.loads(raw)
                for ev, d in fixer.fix(event, data):
                    emit(ev, json.dumps(d, ensure_ascii=False))
            except ValueError:
                emit(event, raw)                  # e.g. "[DONE]"
            event, datalines = None, []

        for line in resp:
            line = line.decode('utf-8', 'replace').rstrip('\r\n')
            if line == '':
                flush()
            elif line.startswith('event:'):
                event = line[6:].strip()
            elif line.startswith('data:'):
                datalines.append(line[5:].lstrip())
        flush()
        self._chunk(b'')
        self.wfile.write(b'0\r\n\r\n'); self.wfile.flush()


def serve(port=PORT):
    srv = ThreadingHTTPServer(('127.0.0.1', port), Handler)
    return srv


def main():
    srv = serve()
    print(f'Unpiece Proxy is on: http://127.0.0.1:{PORT}')
    for k, v in UPSTREAMS.items():
        print(f'  /{k:<11} -> {v}')
    print('Point your tool at one of these. Values are kept in memory only. Ctrl+C to stop.')
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print('\nUnpiece Proxy stopped. Hidden values were forgotten.')


if __name__ == '__main__':
    main()
