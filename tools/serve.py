#!/usr/bin/env python3
"""Run Playerr on your own computer: python3 tools/serve.py  then open http://localhost:8080
Add ?offline=1 to any page to look around the 3D worlds without signing in (only works on localhost).
POST /__save?name=<file> saves a JPEG into img/worlds (used once to make the world thumbnails; &dir=homes or thumbs for houses and furniture)."""
import http.server, os, socketserver, base64, re, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json'}
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def do_POST(self):
        m = re.match(r'^/__save\?name=([a-z0-9_-]+)(?:&dir=(homes|thumbs))?$', self.path)
        if not m or self.client_address[0] not in ('127.0.0.1', '::1'):
            self.send_error(404); return
        data = self.rfile.read(int(self.headers.get('Content-Length', 0))).decode()
        raw = base64.b64decode(data.split(',', 1)[1])
        folder = os.path.join(ROOT, *{'homes': ('img', 'homes'), 'thumbs': ('assets', 'models', 'home', 'thumbs')}.get(m.group(2), ('img', 'worlds'))); os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, m.group(1) + ('.png' if m.group(2) == 'thumbs' else '.jpg')), 'wb') as f: f.write(raw)
        self.send_response(200); self.end_headers(); self.wfile.write(b'ok')

# threaded, with a long queue: a game page asks for ~60 files at once
class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True; daemon_threads = True; request_queue_size = 256
with Server(('127.0.0.1', PORT), Handler) as httpd:
    print(f'Playerr running at http://localhost:{PORT}  (Ctrl+C to stop)')
    httpd.serve_forever()
