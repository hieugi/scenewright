# Static file server for review rounds: every response carries Cache-Control: no-store, so a reload always runs the
# files on disk. A plain `python3 -m http.server` sends no Cache-Control, and browsers then reuse cached ES modules
# next to new ones: a change looks absent, or the page runs a mix of two rounds (references/conventions.md §7).
# Usage: timeout 2h python3 -I serve.py <bind address> <port> <folder>
import functools, http.server, sys

class NoStore(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def send_head(self):
        # no conditional requests: always send the file (If-Modified-Since could answer 304 for an old copy)
        for h in ('If-Modified-Since', 'If-None-Match'):
            if h in self.headers: del self.headers[h]
        return super().send_head()

if len(sys.argv) != 4:
    sys.exit('usage: python3 -I serve.py <bind address> <port> <folder>')
bind, port, folder = sys.argv[1], int(sys.argv[2]), sys.argv[3]
handler = functools.partial(NoStore, directory=folder)
NoStore.extensions_map.update({'.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm'})
with http.server.ThreadingHTTPServer((bind, port), handler) as srv:
    print(f'serving {folder} at http://{bind}:{port}/ (no-store)', flush=True)
    srv.serve_forever()
