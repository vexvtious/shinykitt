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
    def test_one_copy_two_ports_both_free(self):
        # One environment since Jan 2027: staging (8459/8807) is retired.
        p = ports()
        self.assertEqual(set(p), {"PROD_PUBLIC", "PROD_LOCAL"})
        self.assertEqual(len(set(p.values())), 2)
        self.assertFalse(set(p.values()) & TAKEN, "a port is already on the Ports list")
        self.assertEqual(os.listdir(os.path.join(ROOT, "systemd", "user")), ["shinykitt-prod.service"])

    def test_unit_reads_the_ports_file_and_keeps_marks_outside_the_repo(self):
        unit = read("systemd", "user", "shinykitt-prod.service")
        self.assertIn("EnvironmentFile=/home/claude/projects/shinykitt/ports.env", unit)
        self.assertIn("--dir deploy/prod --port ${PROD_LOCAL} --data /home/claude/projects/shinykitt-data", unit)
        self.assertNotIn("--host", unit)  # serve.py defaults to 127.0.0.1

    def test_deploy_tests_the_new_copy_never_the_real_marks(self):
        deploy = read("scripts", "deploy.sh")
        self.assertIn('node tests/workflows.cjs "$NEW" prod', deploy)
        self.assertNotIn("staging", deploy.split("set -e", 1)[1])
        # check mode stops before anything live changes
        self.assertLess(deploy.index('if [ "$MODE" = check ]'), deploy.index('mkdir -p "$DATA"'))
        wf = read("tests", "workflows.cjs")
        self.assertIn("mkdtempSync", wf)
        self.assertNotIn("shinykitt-data", wf)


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


class Dex(unittest.TestCase):
    """The shiny tracker moved in from the Bank Run Shinydex (0.13.0)."""

    def test_species_data(self):
        import json
        with open(os.path.join(DOCS, "dex", "species.json"), encoding="utf-8") as f:
            data = json.load(f)
        self.assertEqual(len(data), 807)
        self.assertEqual([p["id"] for p in data], list(range(1, 808)))
        for p in data:
            for k in ("n", "g", "t", "ch", "enc", "av", "fx"):
                self.assertIn(k, p, (p["id"], k))
        by = {p["id"]: p for p in data}
        self.assertEqual(by[487]["n"], "Giratina")
        self.assertEqual(by[487]["ch"], 248)  # line numbers are the keys of saved lines: they must not change
        self.assertEqual(by[151]["ch"], 78)

    def test_everything_dex_js_imports_exists(self):
        data = read("docs", "dex-data.js")
        exported = set(re.findall(r"^export const (\w+)", data, re.M))
        imported = re.search(r"import \{([^}]+)\} from './dex-data.js'", read("docs", "dex.js")).group(1)
        for name in (n.strip() for n in imported.split(",")):
            self.assertIn(name, exported)
        self.assertEqual(len(re.findall(r"\{k:'", data)), 10, "ten games")

    def test_big_files_stay_out_of_the_repo(self):
        # Sprite sheets and cries live on blackbird (scripts/get-assets.sh), never in docs/.
        self.assertIn("docs/dex/sprites/", read(".gitignore"))
        self.assertIn("docs/dex/cries/", read(".gitignore"))
        for root, _, files in os.walk(DOCS):
            if os.sep + "dex" + os.sep + "sprites" in root + os.sep or os.sep + "dex" + os.sep + "cries" in root + os.sep:
                continue
            for f in files:
                self.assertLess(os.path.getsize(os.path.join(root, f)), 2_500_000, f)
        self.assertRegex(read("scripts", "get-assets.sh"), r"SHA=[0-9a-f]{64}")
        self.assertIn("sha256sum -c", read("scripts", "get-assets.sh"))

    def test_dex_tab_and_scripts(self):
        html = read("docs", "index.html")
        self.assertIn('data-screen="dex"', html)
        self.assertIn('data-go="dex"', html)
        self.assertLess(html.index('src="app.js"'), html.index('src="dex.js"'))

    def test_store_logic(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node not installed")
        r = subprocess.run([node, os.path.join(ROOT, "tests", "dex_store_test.mjs")], capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr or r.stdout)


class Server(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        shutil.copytree(DOCS, os.path.join(cls.tmp, "site"))
        with open(os.path.join(cls.tmp, "site", ".secret"), "w") as f:
            f.write("x")
        os.makedirs(os.path.join(cls.tmp, "site", "dex", "cries"), exist_ok=True)
        with open(os.path.join(cls.tmp, "site", "dex", "cries", "g1.mp3"), "wb") as f:
            f.write(b"ID3")
        s = socket.socket(); s.bind(("127.0.0.1", 0)); cls.port = s.getsockname()[1]; s.close()
        cls.data = os.path.join(cls.tmp, "marks")
        cls.proc = subprocess.Popen([sys.executable, os.path.join(ROOT, "serve.py"), "--dir", os.path.join(cls.tmp, "site"),
                                     "--port", str(cls.port), "--data", cls.data])
        s = socket.socket(); s.bind(("127.0.0.1", 0)); cls.port2 = s.getsockname()[1]; s.close()
        cls.proc2 = subprocess.Popen([sys.executable, os.path.join(ROOT, "serve.py"), "--dir", os.path.join(cls.tmp, "site"),
                                      "--port", str(cls.port2)])  # no --data: marks stay on the phone
        for port in (cls.port, cls.port2):
            for _ in range(50):
                try:
                    socket.create_connection(("127.0.0.1", port), timeout=0.2).close(); break
                except OSError:
                    time.sleep(0.1)

    @classmethod
    def tearDownClass(cls):
        for p in (cls.proc, cls.proc2):
            p.terminate(); p.wait()
        shutil.rmtree(cls.tmp)

    def get(self, path, method="GET", port=None):
        c = http.client.HTTPConnection("127.0.0.1", port or self.port, timeout=5)
        c.request(method, path)
        r = c.getresponse(); r.body = r.read(); c.close()
        return r

    def post(self, body, headers=None):
        import json
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        h = {"Content-Type": "application/json", "X-Shinykitt": "1"} if headers is None else headers
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request("POST", "/api/dex", data, h)
        r = c.getresponse(); r.body = r.read(); c.close()
        return r

    def test_marks_api(self):
        import json
        rec = {"target": True, "line": "TEST Giratina", "updated": "2026-12-31T12:00:00.000Z"}
        r = self.post({"lines": {"248": rec}})
        self.assertEqual(r.status, 200)
        self.assertEqual(r.getheader("Cache-Control"), "no-store")
        self.assertTrue(json.loads(r.body)["lines"]["248"]["target"])
        r = self.get("/api/dex")
        self.assertEqual(r.status, 200)
        self.assertEqual(r.getheader("Cache-Control"), "no-store")
        self.assertIn("248", json.loads(r.body)["lines"])
        r = self.get("/api/dex/summary.txt")
        self.assertTrue(r.getheader("Content-Type").startswith("text/plain"))
        self.assertIn("TEST Giratina", r.body.decode())
        self.assertEqual(oct(os.stat(self.data).st_mode & 0o777), "0o700")
        self.assertEqual(oct(os.stat(os.path.join(self.data, "dex.json")).st_mode & 0o777), "0o600")

    def test_marks_api_refuses(self):
        rec = {"248": {"target": True, "updated": "2026-12-31T12:00:00.000Z"}}
        self.assertEqual(self.post({"lines": rec}, {"Content-Type": "application/json"}).status, 403)  # no app header
        self.assertEqual(self.post({"lines": rec}, {"Content-Type": "text/plain", "X-Shinykitt": "1"}).status, 403)
        self.assertEqual(self.post(b"not json").status, 400)
        self.assertEqual(self.post({"lines": [1, 2]}).status, 400)
        self.assertEqual(self.post(b"x" * 1_000_001).status, 413)
        self.assertEqual(self.get("/api/other").status, 404)
        # Without --data the API isn't there at all.
        self.assertEqual(self.get("/api/dex", port=self.port2).status, 404)
        self.assertEqual(self.get("/", port=self.port2).status, 200)

    def test_sync_code_against_this_server(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node not installed")
        s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
        data = tempfile.mkdtemp()
        proc = subprocess.Popen([sys.executable, os.path.join(ROOT, "serve.py"), "--dir", DOCS, "--port", str(port), "--data", data])
        try:
            for _ in range(50):
                try:
                    socket.create_connection(("127.0.0.1", port), timeout=0.2).close(); break
                except OSError:
                    time.sleep(0.1)
            r = subprocess.run([node, os.path.join(ROOT, "tests", "dex_sync_test.mjs")], capture_output=True, text=True, timeout=120,
                               env={**os.environ, "SK_BASE": f"http://127.0.0.1:{port}/"})
            self.assertEqual(r.returncode, 0, r.stderr or r.stdout)
        finally:
            proc.terminate(); proc.wait(); shutil.rmtree(data)

    def test_pages_and_types(self):
        for path, ctype in [("/", "text/html"), ("/app.js", "text/javascript"), ("/sw.js", "text/javascript"),
                            ("/engine/pf.wasm", "application/wasm"), ("/manifest.webmanifest", "application/manifest+json"),
                            ("/fonts/vt323.woff2", "font/woff2"), ("/icons/icon-192.png", "image/png"),
                            ("/dex/species.json", "application/json"), ("/dex/icons.png", "image/png"),
                            ("/dex/cries/g1.mp3", "audio/mpeg")]:
            r = self.get(path)
            self.assertEqual(r.status, 200, path)
            self.assertTrue(r.getheader("Content-Type").startswith(ctype), (path, r.getheader("Content-Type")))
            self.assertEqual(r.getheader("Cache-Control"), "no-cache")
            self.assertEqual(r.getheader("X-Content-Type-Options"), "nosniff")
        self.assertEqual(self.get("/dex-sync.js").status, 200)

    def test_nothing_else(self):
        for path in ("/.secret", "/../serve.py", "/engine/", "/fonts", "/nope.html", "/engine/pf.wasm.map"):
            self.assertEqual(self.get(path).status, 404, path)
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request("POST", "/", b"{}", {"Content-Type": "application/json", "X-Shinykitt": "1"})
        self.assertEqual(c.getresponse().status, 405); c.close()

    def test_head(self):
        self.assertEqual(self.get("/", "HEAD").status, 200)


if __name__ == "__main__":
    unittest.main()
