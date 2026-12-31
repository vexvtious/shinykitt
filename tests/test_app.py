"""Unit tests for Shinykitt's blackbird setup: ports, version, offline file list, the server and the units.

Run: python3 -m unittest discover -s tests -q   (scripts/deploy.sh runs these first)
"""
import http.client
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(ROOT, "docs")

# Every port already on the Stardustt Ports list (Dec 31 2026), so a new pair can't clash.
TAKEN = {22, 53, 80, 443, 445, 3389, 5055, 8096, 8443, 8444, 8445, 8447, 8448, 8449, 8450, 8451, 8452, 8453,
         8454, 8455, 8456, 8457, 8765, 8770, 8782, 8783, 8792, 8793, 8794, 8795, 8796, 8797, 8798, 8799,
         8800, 8801, 8802, 8803, 8804, 8805, 8920, 9000, 51820}


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return f.read()


def ports():
    return {k: int(v) for k, v in re.findall(r"^([A-Z_]+)=(\d+)$", read("ports.env"), re.M)}


class Ports(unittest.TestCase):
    def test_four_ports_all_free(self):
        p = ports()
        self.assertEqual(set(p), {"PROD_PUBLIC", "PROD_LOCAL", "STAGING_PUBLIC", "STAGING_LOCAL"})
        self.assertEqual(len(set(p.values())), 4)
        self.assertFalse(set(p.values()) & TAKEN, "a port is already on the Ports list")

    def test_units_read_the_ports_file(self):
        for env in ("prod", "staging"):
            unit = read("systemd", "user", f"shinykitt-{env}.service")
            self.assertIn("EnvironmentFile=/home/claude/projects/shinykitt/ports.env", unit)
            self.assertIn(f"--dir deploy/{env} --port ${{{env.upper()}_LOCAL}}", unit)
            self.assertNotIn("--host", unit)  # serve.py defaults to 127.0.0.1


class Version(unittest.TestCase):
    def test_one_version_and_it_is_in_the_changelog(self):
        v = read("VERSION").strip()
        self.assertRegex(v, r"^\d+\.\d+\.\d+$")
        self.assertIn(f"## {v} ", read("CHANGELOG.md"))
        # The repo copy carries placeholders only; deploy.sh writes the real version.
        self.assertIn("'__BUILD__'", read("docs", "sw.js"))
        self.assertIn("version: 'dev'", read("docs", "version.js"))
        self.assertNotIn(v, read("docs", "app.js"))

    def test_version_is_the_last_thing_on_the_page(self):
        html = read("docs", "index.html")
        self.assertRegex(html, r'</nav>\s*<footer class="ver" id="app-version">[^<]*</footer>\s*</div>')
        self.assertLess(html.index('src="version.js"'), html.index('src="app.js"'))


class Offline(unittest.TestCase):
    def test_every_cached_file_exists(self):
        sw = read("docs", "sw.js")
        files = re.findall(r"^\s*'([^']+)',$", sw.split("const FILES = [")[1].split("];")[0], re.M)
        self.assertIn("version.js", files)
        self.assertIn("engine/pf.wasm", files)
        for f in files:
            if f != "./":
                self.assertTrue(os.path.isfile(os.path.join(DOCS, f)), f)

    def test_no_outside_addresses_needed_to_run(self):
        for name in ("index.html", "app.js", "worker.js", "sw.js", "style.css"):
            text = read("docs", name)
            for url in re.findall(r"""(?:src|href)=["'](https?:[^"']+)""", text):
                self.assertRegex(url, r"^https://github\.com/", f"{name} loads {url}")


class Server(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        shutil.copytree(DOCS, os.path.join(cls.tmp, "site"))
        with open(os.path.join(cls.tmp, "site", ".secret"), "w") as f:
            f.write("x")
        s = socket.socket(); s.bind(("127.0.0.1", 0)); cls.port = s.getsockname()[1]; s.close()
        cls.proc = subprocess.Popen([sys.executable, os.path.join(ROOT, "serve.py"), "--dir", os.path.join(cls.tmp, "site"), "--port", str(cls.port)])
        for _ in range(50):
            try:
                socket.create_connection(("127.0.0.1", cls.port), timeout=0.2).close(); break
            except OSError:
                time.sleep(0.1)

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate(); cls.proc.wait()
        shutil.rmtree(cls.tmp)

    def get(self, path, method="GET"):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request(method, path)
        r = c.getresponse(); r.read(); c.close()
        return r

    def test_pages_and_types(self):
        for path, ctype in [("/", "text/html"), ("/app.js", "text/javascript"), ("/sw.js", "text/javascript"),
                            ("/engine/pf.wasm", "application/wasm"), ("/manifest.webmanifest", "application/manifest+json"),
                            ("/fonts/vt323.woff2", "font/woff2"), ("/icons/icon-192.png", "image/png")]:
            r = self.get(path)
            self.assertEqual(r.status, 200, path)
            self.assertTrue(r.getheader("Content-Type").startswith(ctype), (path, r.getheader("Content-Type")))
            self.assertEqual(r.getheader("Cache-Control"), "no-cache")
            self.assertEqual(r.getheader("X-Content-Type-Options"), "nosniff")

    def test_nothing_else(self):
        for path in ("/.secret", "/../serve.py", "/engine/", "/fonts", "/nope.html", "/engine/pf.wasm.map"):
            self.assertEqual(self.get(path).status, 404, path)
        self.assertEqual(self.get("/", "POST").status, 405)

    def test_head(self):
        self.assertEqual(self.get("/", "HEAD").status, 200)


if __name__ == "__main__":
    unittest.main()
