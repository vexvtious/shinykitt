#!/usr/bin/env python3
"""Serve Shinykitt on 127.0.0.1 only (Caddy puts it on the tunnel).

Static files from the app folder, no directory listing, no dotfiles, GET and HEAD only.
WebAssembly goes out as application/wasm so the engine can stream-compile.
With --data, the Dex marks live there too (dexsync.py):
    GET  /api/dex              every line on blackbird, as JSON
    POST /api/dex              {"lines": {...}, "first": bool} from the phone; answers with every line after the merge
    GET  /api/dex/summary.txt  the Dex part of Copy for Claude, for the main chat (read-only)
and the Emerald hunts from the HUNT tab (huntsync.py, 0.15.0), in hunts.json beside the marks:
    GET  /api/hunts            every hunt on blackbird
    POST /api/hunts            {"hunts": {...}} from the phone; answers with every hunt after the merge
    GET  /api/hunts/summary.txt  one line per hunt, for the main chat (read-only)
    python3 serve.py --dir deploy/prod --port 8806 --data /home/claude/projects/shinykitt-data
"""
import argparse, functools, http.server, json, os

import dexsync
import huntsync

MAX_BODY = 1_000_000

TYPES = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
    ".json": "application/json", ".webmanifest": "application/manifest+json", ".wasm": "application/wasm",
    ".png": "image/png", ".mp3": "audio/mpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2",
}


class Handler(http.server.SimpleHTTPRequestHandler):
    server_version = "Shinykitt"
    sys_version = ""
    extensions_map = dict(TYPES)

    def __init__(self, *args, store=None, hunts=None, **kw):
        self.store = store
        self.hunts = hunts
        super().__init__(*args, **kw)

    def _api_path(self):
        bare = self.path.split("?")[0].split("#")[0]
        return bare if bare.startswith("/api/") else None

    def _send(self, code, body, ctype="application/json"):
        data = body if isinstance(body, bytes) else body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self._api = True
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def _json(self, code, obj):
        self._send(code, json.dumps(obj, ensure_ascii=False, separators=(",", ":")))

    def _api_get(self, path):
        if self.store is None:
            return self.send_error(404)
        if path in ("/api/hunts", "/api/hunts/summary.txt"):
            try:
                h = self.hunts.read()
            except (OSError, ValueError):
                return self._json(500, {"error": "hunts file unreadable"})
            if path == "/api/hunts":
                return self._json(200, h)
            return self._send(200, huntsync.summary(h), "text/plain; charset=utf-8")
        try:
            d = self.store.read()
        except (OSError, ValueError):
            return self._json(500, {"error": "marks file unreadable"})
        if path == "/api/dex":
            return self._json(200, d)
        if path == "/api/dex/summary.txt":
            return self._send(200, dexsync.summary(d), "text/plain; charset=utf-8")
        return self.send_error(404)

    def do_GET(self):
        path = self._api_path()
        if path:
            return self._api_get(path)
        return super().do_GET()

    def do_HEAD(self):
        path = self._api_path()
        if path:
            return self._api_get(path)
        return super().do_HEAD()

    def send_head(self):
        bare = self.path.split("?")[0].split("#")[0]
        path = self.translate_path(bare)
        if bare.endswith("/"):
            path = os.path.join(path, "index.html")
        rel = os.path.relpath(path, self.directory)
        if (rel.startswith("..") or any(part.startswith(".") for part in rel.split(os.sep))
                or os.path.splitext(path)[1] not in TYPES or not os.path.isfile(path)):
            self.send_error(404)
            return None
        return super().send_head()

    def list_directory(self, path):
        self.send_error(404)
        return None

    def end_headers(self):
        # Always revalidate: the service worker keeps the offline copy, so the server never has to.
        # The marks are never stored by anything in between.
        self.send_header("Cache-Control", "no-store" if getattr(self, "_api", False) else "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        super().end_headers()

    def do_POST(self):
        path = self._api_path()
        if path not in ("/api/dex", "/api/hunts") or self.store is None:
            return self.send_error(405)
        # Only the app itself: a page elsewhere can't send this header without the browser asking first,
        # and this server never says yes to that.
        if (self.headers.get("X-Shinykitt") != "1"
                or not (self.headers.get("Content-Type") or "").startswith("application/json")):
            return self._json(403, {"error": "not from Shinykitt"})
        try:
            n = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            n = -1
        if n <= 0 or n > MAX_BODY:
            return self._json(413 if n > MAX_BODY else 400, {"error": "bad size"})
        if path == "/api/hunts":
            try:
                body = json.loads(self.rfile.read(n).decode("utf-8"))
                hunts = body["hunts"]
                if not isinstance(hunts, dict):
                    raise ValueError
            except (ValueError, KeyError, TypeError, UnicodeDecodeError):
                return self._json(400, {"error": "not hunts"})
            try:
                return self._json(200, self.hunts.merge(hunts))
            except (OSError, ValueError):
                return self._json(500, {"error": "couldn't save on blackbird"})
        try:
            body = json.loads(self.rfile.read(n).decode("utf-8"))
            lines = body["lines"]
            first = body.get("first") is True
            if not isinstance(lines, dict):
                raise ValueError
        except (ValueError, KeyError, TypeError, UnicodeDecodeError):
            return self._json(400, {"error": "not Dex lines"})
        try:
            d = self.store.merge(lines, gentle=first)
        except (OSError, ValueError):
            return self._json(500, {"error": "couldn't save on blackbird"})
        return self._json(200, d)

    def log_message(self, fmt, *args):
        pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", required=True)
    ap.add_argument("--port", type=int, required=True)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--data", help="folder for the Dex marks (dex.json) and hunts (hunts.json); without it the app keeps them on the phone only")
    a = ap.parse_args()
    store = dexsync.Store(a.data) if a.data else None
    hunts = huntsync.Store(a.data) if a.data else None
    handler = functools.partial(Handler, directory=os.path.abspath(a.dir), store=store, hunts=hunts)
    http.server.ThreadingHTTPServer((a.host, a.port), handler).serve_forever()


if __name__ == "__main__":
    main()
