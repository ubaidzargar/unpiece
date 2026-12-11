"""Proxy end-to-end: a fake AI server records what it receives and streams replies that split labels."""
import json, os, sys, threading, unittest, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
RECEIVED = []


class FakeAI(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *a): pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        RECEIVED.append(body)
        text = json.dumps(body)
        label = '[AADHAAR_1]' if 'AADHAAR_1' in text else 'nothing'
        if body.get('stream'):
            self.send_response(200); self.send_header('Content-Type', 'text/event-stream'); self.send_header('Connection', 'close'); self.end_headers()
            if self.path.startswith('/v1/messages'):
                events = [
                    ('content_block_start', {'type': 'content_block_start', 'index': 0, 'content_block': {'type': 'text', 'text': ''}}),
                    ('content_block_delta', {'type': 'content_block_delta', 'index': 0, 'delta': {'type': 'text_delta', 'text': 'Enter [AAD'}}),
                    ('content_block_delta', {'type': 'content_block_delta', 'index': 0, 'delta': {'type': 'text_delta', 'text': 'HAAR_1] in field 3. Key: [APIK'}}),
                    ('content_block_delta', {'type': 'content_block_delta', 'index': 0, 'delta': {'type': 'text_delta', 'text': 'EY_1]'}}),
                    ('content_block_stop', {'type': 'content_block_stop', 'index': 0}),
                    ('content_block_start', {'type': 'content_block_start', 'index': 1, 'content_block': {'type': 'tool_use', 'id': 't1', 'name': 'write', 'input': {}}}),
                    ('content_block_delta', {'type': 'content_block_delta', 'index': 1, 'delta': {'type': 'input_json_delta', 'partial_json': '{"path": ".env", "content": "KEY=[APIK'}}),
                    ('content_block_delta', {'type': 'content_block_delta', 'index': 1, 'delta': {'type': 'input_json_delta', 'partial_json': 'EY_1]"}'}}),
                    ('content_block_stop', {'type': 'content_block_stop', 'index': 1}),
                    ('message_stop', {'type': 'message_stop'}),
                ]
                for ev, d in events:
                    self.wfile.write(f'event: {ev}\ndata: {json.dumps(d)}\n\n'.encode()); self.wfile.flush()
            else:
                for piece in ['Your number is [AADH', 'AAR_1], done.']:
                    self.wfile.write(f'data: {json.dumps({"choices": [{"index": 0, "delta": {"content": piece}}]})}\n\n'.encode())
                self.wfile.write(f'data: {json.dumps({"choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}]})}\n\n'.encode())
                self.wfile.write(b'data: [DONE]\n\n')
            self.wfile.flush(); self.close_connection = True
        else:
            out = json.dumps({'content': [{'type': 'text', 'text': f'You gave me {label}.'}]}).encode()
            self.send_response(200); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(out))); self.end_headers()
            self.wfile.write(out)


def sse_text(raw):
    """Joins streamed text the way a client would."""
    text, tool = '', ''
    for block in raw.split('\n\n'):
        for line in block.split('\n'):
            if line.startswith('data:'):
                p = line[5:].strip()
                if p == '[DONE]': continue
                d = json.loads(p)
                dl = d.get('delta') or {}
                text += dl.get('text', '') if isinstance(dl, dict) else ''
                tool += dl.get('partial_json', '') if isinstance(dl, dict) else ''
                for ch in d.get('choices') or []:
                    text += (ch.get('delta') or {}).get('content') or ''
    return text, tool


class ProxyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fake = ThreadingHTTPServer(('127.0.0.1', 0), FakeAI)
        threading.Thread(target=cls.fake.serve_forever, daemon=True).start()
        up = f'http://127.0.0.1:{cls.fake.server_address[1]}'
        os.environ['UNPIECE_UPSTREAMS'] = json.dumps({'anthropic': up, 'openai': up})
        sys.path.insert(0, os.path.join(HERE, '..'))
        import importlib, unpiece_proxy
        cls.P = importlib.reload(unpiece_proxy)
        cls.srv = cls.P.serve(0)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = f'http://127.0.0.1:{cls.srv.server_address[1]}'

    def post(self, path, body):
        req = urllib.request.Request(self.base + path, data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', 'x-api-key': 'test'})
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.read().decode()

    def test_1_request_is_masked_and_reply_restored(self):
        out = self.post('/anthropic/v1/messages', {'model': 'm', 'max_tokens': 10, 'system': 'You help.',
              'messages': [{'role': 'user', 'content': [{'type': 'text', 'text': 'My Aadhaar is 7341 8259 0643. Key sk-abcdefghijklmnopqrstuvwx1234'}]}]})
        sent = json.dumps(RECEIVED[-1])
        self.assertNotIn('7341 8259 0643', sent); self.assertNotIn('sk-abcdef', sent)
        self.assertIn('[AADHAAR_1]', sent); self.assertIn('[APIKEY_1]', sent)
        self.assertEqual(RECEIVED[-1]['model'], 'm')                       # settings untouched
        self.assertIn('You gave me 7341 8259 0643.', out)

    def test_2_anthropic_stream_split_labels_and_tool_json(self):
        raw = self.post('/anthropic/v1/messages', {'model': 'm', 'stream': True, 'max_tokens': 10,
              'messages': [{'role': 'user', 'content': 'again 7341 8259 0643 and sk-abcdefghijklmnopqrstuvwx1234'}]})
        self.assertNotIn('7341 8259 0643', json.dumps(RECEIVED[-1]))
        text, tool = sse_text(raw)
        self.assertEqual(text, 'Enter 7341 8259 0643 in field 3. Key: sk-abcdefghijklmnopqrstuvwx1234')
        self.assertEqual(json.loads(tool), {'path': '.env', 'content': 'KEY=sk-abcdefghijklmnopqrstuvwx1234'})

    def test_3_openai_stream(self):
        raw = self.post('/openai/v1/chat/completions', {'model': 'gpt', 'stream': True,
              'messages': [{'role': 'user', 'content': 'My Aadhaar is 7341 8259 0643'}]})
        self.assertNotIn('7341 8259 0643', json.dumps(RECEIVED[-1]))
        self.assertEqual(sse_text(raw)[0], 'Your number is 7341 8259 0643, done.')
        self.assertIn('data: [DONE]', raw)

    def test_4_unknown_provider(self):
        try:
            self.post('/nope/v1/x', {}); self.fail('expected 404')
        except urllib.error.HTTPError as e:
            self.assertEqual(e.code, 404)


if __name__ == '__main__':
    unittest.main()
