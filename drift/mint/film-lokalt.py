#!/usr/bin/env python3
"""film-lokalt.py — introfilmen och slutfilmerna från bänkens EGEN disk (T3, Klara 2026-12-14, slutfilmerna 2026-12-17).

Serverar BARA repots assets/trailer-film/ och assets/slutfilm/ på http://127.0.0.1:8767/assets/… så att
bänkskärmen spelar filmerna utan att hämta dem över wifi. Spelet (ui.js) jämför först varje lokal film
med serverns och använder den lokala BARA om de är identiska — annars spelas serverns kopia som förut. Klockan (/time) hämtas fortfarande från servern, så alla skärmar är i synk.

Bara python3-standardbibliotek (Node finns inte på alla bänkar). Range-stöd: filmspelaren spolar i
klippen. Startas av systemd-user-tjänsten eco-loco-film (drift/mint/installera-film-lokalt.sh).
"""
import http.server, os, re, socketserver, sys

PORT = int(os.environ.get('ECO_FILM_PORT', '8767'))
REPO = os.environ.get('ECO_REPO') or os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
# Bara de här mapparna går att läsa — inget annat i repot.
ROTTER = {f'/assets/{m}/': os.path.join(REPO, 'assets', m) for m in ('trailer-film', 'slutfilm')}
TYPER = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json',
         '.css': 'text/css', '.mp4': 'video/mp4', '.webm': 'video/webm', '.png': 'image/png',
         '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg',
         '.wav': 'audio/wav', '.vtt': 'text/vtt'}


class Hanterare(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *a):   # logga bara sidor/kontroller, inte varje videobit → journalen visar att filmen används
        if '/video/' not in self.path:
            print('film-lokalt:', fmt % a, flush=True)

    def _cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.send_header('Access-Control-Allow-Headers', '*')

    def do_OPTIONS(self):
        self.send_response(204); self._cors(); self.send_header('Content-Length', '0'); self.end_headers()

    def do_HEAD(self):
        self.do_GET(kropp=False)

    def do_GET(self, kropp=True):
        sokvag = self.path.split('?', 1)[0]
        if sokvag == '/ok':
            data = b'{"ok":true}'
            self.send_response(200); self._cors()
            self.send_header('Content-Type', 'application/json'); self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(data))); self.end_headers()
            if kropp: self.wfile.write(data)
            return
        prefix = next((p for p in ROTTER if sokvag.startswith(p)), None)
        if not prefix:
            return self._fel(404)
        rot = ROTTER[prefix]; rel = sokvag[len(prefix):]
        fil = os.path.realpath(os.path.join(rot, *[d for d in rel.split('/') if d not in ('', '.', '..')]))
        if not fil.startswith(os.path.realpath(rot) + os.sep) or not os.path.isfile(fil):
            return self._fel(404)
        storlek = os.path.getsize(fil)
        start, slut, status = 0, storlek - 1, 200
        m = re.match(r'bytes=(\d*)-(\d*)$', self.headers.get('Range', '') or '')
        if m and storlek:
            if m.group(1):
                start = int(m.group(1)); slut = int(m.group(2)) if m.group(2) else storlek - 1
            else:
                start = max(0, storlek - int(m.group(2) or 0))
            slut = min(slut, storlek - 1)
            if start > slut:
                self.send_response(416); self._cors(); self.send_header('Content-Range', f'bytes */{storlek}')
                self.send_header('Content-Length', '0'); self.end_headers(); return
            status = 206
        self.send_response(status); self._cors()
        self.send_header('Content-Type', TYPER.get(os.path.splitext(fil)[1].lower(), 'application/octet-stream'))
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Cache-Control', 'no-cache')
        if status == 206: self.send_header('Content-Range', f'bytes {start}-{slut}/{storlek}')
        self.send_header('Content-Length', str(slut - start + 1))
        self.end_headers()
        if not kropp: return
        try:
            with open(fil, 'rb') as f:
                f.seek(start); kvar = slut - start + 1
                while kvar > 0:
                    bit = f.read(min(256 * 1024, kvar))
                    if not bit: break
                    self.wfile.write(bit); kvar -= len(bit)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _fel(self, kod):
        self.send_response(kod); self._cors(); self.send_header('Content-Length', '0'); self.end_headers()


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == '__main__':
    if not any(os.path.isdir(m) for m in ROTTER.values()):
        sys.exit(f'film-lokalt: hittar inga filmer i {REPO}/assets')
    print(f'film-lokalt: serverar {", ".join(ROTTER)} på http://127.0.0.1:{PORT}', flush=True)
    Server(('127.0.0.1', PORT), Hanterare).serve_forever()
