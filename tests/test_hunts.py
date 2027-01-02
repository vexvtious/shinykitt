"""Unit tests for the HUNT tab (0.15.0): its files, its maths and saving (node), and the hunts on blackbird
(huntsync.py, /api/hunts, the nightly backup). Test hunts only, in throwaway folders; never
/home/claude/projects/shinykitt-data.
Run: python3 -m unittest discover -s tests -q
"""
import http.client
import json
import multiprocessing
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
sys.path.insert(0, ROOT)
import dexsync  # noqa: E402
import huntsync  # noqa: E402

T1, T2 = "2027-01-01T12:00:00.000Z", "2027-01-01T13:00:00.000Z"
NODE = shutil.which("node")


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return f.read()


def hunt(hid="test-lugia", **kw):
    h = {"id": hid, "name": "TEST Lugia", "species": 249, "nature": 5, "ivs": [27, 30, 31, 31, 26, 31], "seed": 0x2A91,
         "advance": 72393, "step": "painting", "log": [], "updated": T1}
    h.update(kw)
    return h


def _hammer(folder, start):
    s = huntsync.Store(folder)
    for i in range(start, start + 20):
        s.merge({f"test-{i}": hunt(f"test-{i}", updated=T2)})


class Files(unittest.TestCase):
    def test_tab_scripts_and_offline_copy(self):
        html = read("docs", "index.html")
        self.assertIn('data-screen="hunt"', html)
        self.assertIn('data-go="hunt"', html)
        self.assertLess(html.index('src="dex.js"'), html.index('src="emerald.js"'))
        sw = read("docs", "sw.js")
        for f in ("emerald.js", "em-rng.js", "em-data.js", "em-store.js", "em-sync.js", "em-worker.js", "phase-timer.js"):
            self.assertIn(f"'{f}',", sw, f)
            self.assertTrue(os.path.isfile(os.path.join(DOCS, f)), f)

    def test_everything_imported_exists(self):
        for name in ("emerald.js", "em-worker.js", "em-sync.js", "app.js"):
            text = read("docs", name)
            for names, mod in re.findall(r"import \{([^}]+)\} from '\./([\w.-]+)'", text):
                exported = set(re.findall(r"^export (?:const|function|let) (\w+)", read("docs", mod), re.M))
                for n in (x.strip().split(" as ")[0] for x in names.split(",")):
                    self.assertIn(n, exported, f"{name} imports {n} from {mod}")

    def test_no_personal_ids_in_the_repo(self):
        # The repo is public (GitHub Pages): Thomas's TID/SID live only in his import link and on blackbird.
        for root, _, files in os.walk(ROOT):
            if ".git" in root or "third_party" in root:
                continue
            for f in files:
                if f.endswith((".js", ".py", ".md", ".html", ".json", ".cjs", ".mjs")):
                    with open(os.path.join(root, f), encoding="utf-8", errors="ignore") as fh:
                        text = fh.read()
                    for ident in ("4653" + "6", "2909" + "1"):
                        self.assertNotIn(ident, text, f)

    def test_maths_and_saving(self):
        if not NODE:
            self.skipTest("node not installed")
        for t in ("em_rng_test.mjs", "em_store_test.mjs"):
            r = subprocess.run([NODE, os.path.join(ROOT, "tests", t)], capture_output=True, text=True, timeout=300)
            self.assertEqual(r.returncode, 0, r.stderr or r.stdout)


class Store(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.s = huntsync.Store(self.dir)

    def tearDown(self):
        shutil.rmtree(self.dir)

    def test_newest_wins_hunt_by_hunt(self):
        self.s.merge({"test-lugia": hunt(wait=3000), "test-two": hunt("test-two")})
        d = self.s.merge({"test-lugia": hunt(wait=2348, updated=T2), "test-two": hunt("test-two", wait=9, updated="2026-12-01T00:00:00.000Z")})
        self.assertEqual(d["hunts"]["test-lugia"]["wait"], 2348)
        self.assertNotIn("wait", d["hunts"]["test-two"])
        d = self.s.merge({"test-two": {"gone": True, "updated": T2}})
        self.assertTrue(d["hunts"]["test-two"]["gone"])
        self.assertEqual(oct(os.stat(self.s.path).st_mode & 0o777), "0o600")

    def test_refuses_what_is_not_a_hunt(self):
        d = self.s.merge({"Bad ID": hunt("Bad ID"), "test-x": hunt("other-id"), "test-y": hunt("test-y", step="nope"),
                          "test-z": hunt("test-z", note="x" * 30000), "test-w": {"id": "test-w", "step": "target"}})
        self.assertEqual(d["hunts"], {})
        with self.assertRaises(ValueError):
            self.s.merge([1, 2])

    def test_four_writers_at_once(self):
        ps = [multiprocessing.Process(target=_hammer, args=(self.dir, i * 100)) for i in range(4)]
        for p in ps:
            p.start()
        for p in ps:
            p.join()
        self.assertEqual(len(self.s.read()["hunts"]), 80)

    def test_shares_the_folder_with_the_dex(self):
        dexsync.Store(self.dir).merge({"248": {"target": True, "updated": T1}})
        self.s.merge({"test-lugia": hunt()})
        self.assertIn("248", dexsync.Store(self.dir).read()["lines"])
        self.assertIn("test-lugia", self.s.read()["hunts"])

    def test_summary(self):
        self.s.merge({"test-lugia": hunt(step="finish", log=[{"t": T1, "step": "finish", "aim": 72393, "hit": 73045, "note": ""}])})
        txt = huntsync.summary(self.s.read())
        self.assertIn("TEST Lugia: Bold 27/30/31/31/26/31 seed 2A91 advance 72,393, at finish, last hit 73,045", txt)

    def test_nightly_backup_keeps_both(self):
        backups = os.path.join(self.dir, "backups")
        env = {**os.environ, "SHINYKITT_DATA": self.dir, "SHINYKITT_BACKUPS": backups}
        sh = os.path.join(ROOT, "scripts", "nightly-backup.sh")
        self.s.merge({"test-lugia": hunt()})
        dexsync.Store(self.dir).merge({"248": {"target": True, "updated": T1}})
        r = subprocess.run(["sh", sh], capture_output=True, text=True, env=env, timeout=30)
        self.assertEqual(r.returncode, 0, r.stderr)
        names = sorted(os.listdir(backups))
        self.assertEqual([n.split("-")[0] for n in names], ["dex", "hunts"])
        with open(os.path.join(backups, names[1])) as f:
            self.assertIn("test-lugia", json.load(f)["hunts"])
        self.assertIn("1 hunts", r.stdout)


class Api(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        cls.data = os.path.join(cls.tmp, "data")
        s = socket.socket(); s.bind(("127.0.0.1", 0)); cls.port = s.getsockname()[1]; s.close()
        cls.proc = subprocess.Popen([sys.executable, os.path.join(ROOT, "serve.py"), "--dir", DOCS, "--port", str(cls.port), "--data", cls.data])
        for _ in range(50):
            try:
                socket.create_connection(("127.0.0.1", cls.port), timeout=0.2).close(); break
            except OSError:
                time.sleep(0.1)

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate(); cls.proc.wait()
        shutil.rmtree(cls.tmp)

    def req(self, method, path, body=None, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        data = body if isinstance(body, (bytes, type(None))) else json.dumps(body).encode()
        c.request(method, path, data, {"Content-Type": "application/json", "X-Shinykitt": "1"} if headers is None else headers)
        r = c.getresponse(); r.body = r.read(); c.close()
        return r

    def test_hunts_api(self):
        r = self.req("POST", "/api/hunts", {"hunts": {"test-lugia": hunt()}})
        self.assertEqual(r.status, 200)
        self.assertEqual(r.getheader("Cache-Control"), "no-store")
        self.assertIn("test-lugia", json.loads(r.body)["hunts"])
        self.assertIn("test-lugia", json.loads(self.req("GET", "/api/hunts").body)["hunts"])
        self.assertIn("TEST Lugia", self.req("GET", "/api/hunts/summary.txt").body.decode())
        self.assertEqual(self.req("POST", "/api/hunts", {"hunts": {}}, {"Content-Type": "application/json"}).status, 403)
        self.assertEqual(self.req("POST", "/api/hunts", b"nope").status, 400)
        self.assertEqual(self.req("POST", "/api/hunts", {"hunts": [1]}).status, 400)

    def test_sync_code_against_this_server(self):
        if not NODE:
            self.skipTest("node not installed")
        r = subprocess.run([NODE, os.path.join(ROOT, "tests", "em_store_test.mjs")], capture_output=True, text=True, timeout=120,
                           env={**os.environ, "SK_BASE": f"http://127.0.0.1:{self.port}/"})
        self.assertEqual(r.returncode, 0, r.stderr or r.stdout)
        self.assertIn("em-sync: OK", r.stdout)


if __name__ == "__main__":
    unittest.main()
