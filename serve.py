#!/usr/bin/env python3
"""Serve one copy of Shinykitt (prod or staging) on 127.0.0.1 only.

Static files from the app folder, no directory listing, no dotfiles, GET and HEAD only.
WebAssembly goes out as application/wasm so the engine can stream-compile.
    python3 serve.py --dir deploy/staging --port 8807
"""
import argparse, functools, http.server, os

TYPES = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
    ".json": "application/json", ".webmanifest": "application/manifest+json", ".wasm": "application/wasm",
    ".png": "image/png", ".mp3": "audio/mpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2",
}


class Handler(http.server.SimpleHTTPRequestHandler):
    server_version = "Shinykitt"
    sys_version = ""
    extensions_map = dict(TYPES)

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
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        super().end_headers()

    def do_POST(self):
        self.send_error(405)

    def log_message(self, fmt, *args):
        pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", required=True)
    ap.add_argument("--port", type=int, required=True)
    ap.add_argument("--host", default="127.0.0.1")
    a = ap.parse_args()
    handler = functools.partial(Handler, directory=os.path.abspath(a.dir))
    http.server.ThreadingHTTPServer((a.host, a.port), handler).serve_forever()


if __name__ == "__main__":
    main()
