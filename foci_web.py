#!/usr/bin/env python3
"""Foci elemző weboldala. Csak ezen a gépen érhető el, a böngészőben nyílik meg.

    python3 foci_web.py            indítás és a böngésző megnyitása
    python3 foci_web.py --leallit  a futó példány leállítása
"""
import json
import os
import sys
import threading
import traceback
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import figyelo
import foci

APP_ID = "foci-elemzo"
PORTS = range(8765, 8775)
HERE = os.path.dirname(os.path.abspath(__file__))
LOG = os.path.join(HERE, "hiba.log")
HEADER = "X-Foci"       # ezt idegen weboldal nem tudja elküldeni


def number(text):
    try:
        return float(text.strip().replace(",", "."))
    except ValueError:
        raise foci.FociError("Az oddsokat számként add meg, például 1.95") from None


def read_odds(q):
    values = [q.get(k, "").strip() for k in ("o1", "ox", "o2")]
    if not any(values):
        return None
    if not all(values):
        raise foci.FociError("Mindhárom oddsot add meg, vagy hagyd mindet üresen.")
    return [number(v) for v in values]


def api_matches(q):
    try:
        days = min(max(int(q.get("napok", 7)), 1), 60)
    except ValueError:
        raise foci.FociError("Hibás napszám.") from None
    return foci.upcoming_matches(q.get("liga", ""), days)


def api_analysis(q):
    return foci.analysis(q.get("hazai", ""), q.get("vendeg", ""), read_odds(q),
                         q.get("liga") or None)


def api_virtual(q):
    odds = read_odds(q)
    if not odds:
        raise foci.FociError("Add meg a három oddsot.")
    return {"odds": odds, **foci.odds_analysis((0, 0, 0), odds)}


def watch_add(body):
    return figyelo.add(str(body.get("text", "")), bool(body.get("repeats")))


def watch_remove(body):
    index = body.get("index")
    if index is not None and not isinstance(index, int):
        raise foci.FociError("Hibás sorszám.")
    if index is None and body.get("all") is not True:
        raise foci.FociError("Nincs megadva, mit töröljek.")
    figyelo.remove(index)
    return {"ok": True}


POST_API = {"/api/figyelo/hozzaad": watch_add, "/api/figyelo/torles": watch_remove}
MAX_BODY = 2_000_000
API = {
    "/api/ping": lambda q: {"app": APP_ID},
    "/api/ligak": lambda q: [{"key": k, "name": v[2]} for k, v in foci.LEAGUES.items()],
    "/api/meccsek": api_matches,
    "/api/elemzes": api_analysis,
    "/api/virtualis": api_virtual,
    "/api/figyelo": lambda q: figyelo.report(q.get("a", ""), q.get("b", "")),
}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass        # ablak nélküli indításnál nincs hova írni

    def send(self, status, body, ctype="application/json; charset=utf-8"):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def local(self):
        port = self.server.server_port
        if self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}"):
            return True
        self.send(403, {"error": "Tiltott cím."})
        return False

    def do_GET(self):
        if not self.local():
            return
        url = urllib.parse.urlsplit(self.path)
        if url.path == "/":
            with open(os.path.join(HERE, "foci.html"), "rb") as f:
                self.send(200, f.read(), "text/html; charset=utf-8")
            return
        action = API.get(url.path)
        if not action:
            self.send(404, {"error": "Nincs ilyen oldal."})
            return
        self.run(lambda: action(dict(urllib.parse.parse_qsl(url.query))))

    def run(self, action):
        try:
            self.send(200, action())
        except foci.FociError as e:
            self.send(400, {"error": str(e)})
        except ConnectionError:
            pass    # a böngésző közben továbblépett
        except Exception:
            with open(LOG, "a", encoding="utf-8") as f:
                f.write(traceback.format_exc() + "\n")
            self.send(500, {"error": f"Váratlan hiba. Részletek: {LOG}"})

    def do_POST(self):
        if not self.local():
            return
        if self.headers.get(HEADER) != "1":
            self.send(403, {"error": "Tiltott művelet."})
            return
        if self.path in POST_API:
            try:
                size = int(self.headers.get("Content-Length") or 0)
                if not 0 < size <= MAX_BODY:
                    raise ValueError
                body = json.loads(self.rfile.read(size))
                if not isinstance(body, dict):
                    raise ValueError
            except ValueError:
                self.close_connection = True
                self.send(400, {"error": "Hibás vagy túl nagy adat."})
                return
            self.run(lambda: POST_API[self.path](body))
            return
        if self.path != "/api/leallit":
            self.send(404, {"error": "Nincs ilyen művelet."})
            return
        self.send(200, {"ok": True})
        threading.Thread(target=self.server.shutdown).start()


class Server(ThreadingHTTPServer):
    daemon_threads = True
    # Windowson ezzel két program is ráülhetne ugyanarra a portra.
    allow_reuse_address = os.name != "nt"


def make_server(port):
    return Server(("127.0.0.1", port), Handler)


def request(port, path, method="GET"):
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", method=method,
                                 headers={HEADER: "1"})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(req, timeout=2) as r:
        return json.loads(r.read())


def running_port():
    for port in PORTS:
        try:
            if request(port, "/api/ping") == {"app": APP_ID}:
                return port
        except (OSError, ValueError):
            pass
    return None


def main():
    port = running_port()
    if "--leallit" in sys.argv:
        if port:
            request(port, "/api/leallit", "POST")
        return
    if port:        # már fut: elég megnyitni
        webbrowser.open(f"http://127.0.0.1:{port}/")
        return
    for port in PORTS:
        try:
            server = make_server(port)
            break
        except OSError:
            continue
    else:
        sys.exit("Nincs szabad port a weboldalhoz.")
    url = f"http://127.0.0.1:{port}/"
    print(f"Foci elemző: {url}  (leállítás: a weboldal Kilépés gombja)")
    if "--nincs-bongeszo" not in sys.argv:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    server.server_close()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(traceback.format_exc() + "\n")
        raise
