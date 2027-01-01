"""Unit tests for the Dex marks on blackbird (dexsync.py, scripts/dex-import.py, scripts/nightly-backup.sh).

Test marks only, in throwaway folders; never /home/claude/projects/shinykitt-data.
Run: python3 -m unittest discover -s tests -q
"""
import base64
import json
import multiprocessing
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import dexsync  # noqa: E402

T1, T2, T3 = "2026-10-12T18:00:00.000Z", "2026-12-31T20:00:00.000Z", "2027-01-01T01:00:00.000Z"


def rec(**kw):
    r = {"target": True, "caught": False, "updated": T2}
    r.update(kw)
    return r


def _hammer(folder, start):
    s = dexsync.Store(folder)
    for i in range(start, start + 25):
        s.merge({str(i): rec(line=f"TEST {i}", updated=T2)})


class Rules(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.s = dexsync.Store(self.dir)

    def tearDown(self):
        shutil.rmtree(self.dir)

    def lines(self):
        return self.s.read()["lines"]

    def test_empty_folder_reads_as_no_marks(self):
        self.assertEqual(self.s.read(), {"rev": 0, "saved": "", "lines": {}})

    def test_newer_wins_line_by_line(self):
        self.s.merge({"248": rec(updated=T2), "165": rec(updated=T2)})
        self.s.merge({"248": rec(updated=T1, note="older"), "165": rec(updated=T3, note="newer")})
        self.assertEqual(self.lines()["248"]["note"], "")
        self.assertEqual(self.lines()["165"]["note"], "newer")

    def test_same_time_keeps_what_is_there_and_nothing_is_written(self):
        self.s.merge({"248": rec(note="first")})
        rev = self.s.read()["rev"]
        self.s.merge({"248": rec(note="second")})
        self.assertEqual(self.lines()["248"]["note"], "first")
        self.assertEqual(self.s.read()["rev"], rev)

    def test_a_clear_is_kept_and_a_newer_mark_brings_the_line_back(self):
        self.s.merge({"248": rec(updated=T1)})
        self.s.merge({"248": {"gone": True, "updated": T2}})
        self.assertEqual(self.lines()["248"], {"gone": True, "updated": T2})
        self.s.merge({"248": rec(updated=T3)})
        self.assertTrue(self.lines()["248"]["target"])
        # An empty record counts as a clear.
        self.s.merge({"248": {"target": False, "caught": False, "updated": "2027-01-02T00:00:00.000Z"}})
        self.assertTrue(self.lines()["248"]["gone"])

    def test_junk_is_ignored(self):
        self.s.merge({"abc": rec(), "248": "x", "12345": rec(), "c200": rec(updated="soon"), "c201": rec(game="zz", evil="<b>")})
        self.assertEqual(list(self.lines()), ["201"])
        self.assertEqual(self.lines()["201"]["game"], "")
        self.assertNotIn("evil", self.lines()["201"])
        with self.assertRaises(ValueError):
            self.s.merge([1])

    def test_same_clean_record_as_the_phone(self):
        r = dexsync.clean({"target": True, "caught": True, "caughtAs": "487", "ball": " Dusk Ball ", "note": "x" * 500,
                           "date": "2026-12-31", "game": "pt", "endForm": 0, "updated": T2})
        self.assertEqual((r["caughtAs"], r["now"], r["ball"], len(r["note"]), r["endForm"]), (487, 487, "Dusk Ball", 400, ""))
        self.assertEqual(set(r), {"target", "caught", "endForm", "caughtAs", "now", "game", "ball", "date", "note", "line", "updated"})
        self.assertEqual(dexsync.clean({"target": True, "caught": False, "caughtAs": 5, "updated": T2})["caughtAs"], "")

    def test_first_sync_fills_in_catches_and_keeps_the_phones_marks(self):
        # The old tracker's catch is here; the phone targeted the same line later and added a note.
        self.s.merge({"248": rec(caught=True, caughtAs=487, now=487, date="2026-10-12", game="pt", line="Giratina", updated=T1),
                      "78": rec(caught=True, caughtAs=151, now=151, game="em", line="Mew", updated=T1)})
        self.s.merge({"248": rec(note="TEST phone note", line="Giratina", updated=T2),
                      "165": rec(line="Spinda", updated=T2)}, gentle=True)
        g = self.lines()["248"]
        self.assertTrue(g["caught"] and g["target"])
        self.assertEqual((g["caughtAs"], g["game"], g["date"], g["note"]), (487, "pt", "2026-10-12", "TEST phone note"))
        self.assertGreater(g["updated"], T2, "stamped after both so every phone takes it")
        self.assertTrue(self.lines()["78"]["caught"])
        self.assertTrue(self.lines()["165"]["target"])

    def test_after_the_first_sync_an_uncatch_sticks(self):
        self.s.merge({"248": rec(caught=True, caughtAs=487, updated=T1)})
        self.s.merge({"248": rec(caught=False, updated=T2)})
        self.assertFalse(self.lines()["248"]["caught"])

    def test_gentle_merge_is_idempotent(self):
        self.s.merge({"248": rec(caught=True, caughtAs=487, updated=T1)})
        self.s.merge({"248": rec(note="n", updated=T2)}, gentle=True)
        once = self.s.read()
        self.s.merge({"248": rec(note="n", updated=T2)}, gentle=True)
        self.assertEqual(self.s.read(), once)

    def test_gentle_merge_never_brings_back_a_newer_clear(self):
        self.s.merge({"248": {"gone": True, "updated": T3}})
        self.s.merge({"248": rec(caught=True, caughtAs=487, updated=T1)}, gentle=True)
        self.assertTrue(self.lines()["248"]["gone"])

    def test_overlapping_writers_lose_nothing(self):
        # Four processes at once, as if four phones synced at the same moment.
        ps = [multiprocessing.Process(target=_hammer, args=(self.dir, i * 100)) for i in range(4)]
        for p in ps:
            p.start()
        for p in ps:
            p.join()
        self.assertEqual(len(self.lines()), 100)
        self.assertEqual(self.s.read()["rev"], 100)
        self.assertEqual([f for f in os.listdir(self.dir) if f.startswith(".dex-")], [], "no half-written files left")

    def test_a_broken_file_is_never_overwritten(self):
        with open(os.path.join(self.dir, "dex.json"), "w") as f:
            f.write("{oops")
        with self.assertRaises(ValueError):
            self.s.merge({"248": rec()})
        with open(os.path.join(self.dir, "dex.json")) as f:
            self.assertEqual(f.read(), "{oops")

    def test_summary_for_claude(self):
        self.s.merge({"248": rec(caught=True, caughtAs=487, game="pt", line="Giratina"), "165": rec(line="Spinda"),
                      "78": {"gone": True, "updated": T2}})
        t = dexsync.summary(self.s.read())
        self.assertIn("Dex: 1 of 2 target lines caught", t)
        self.assertIn("Caught: Giratina (Platinum)", t)
        self.assertIn("Still to catch: Spinda", t)


class Scripts(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.data = os.path.join(self.dir, "marks")

    def tearDown(self):
        shutil.rmtree(self.dir)

    def test_import_brings_only_the_catches_and_fills_them_in(self):
        dexsync.Store(self.data).merge({"248": rec(note="TEST phone note", line="Giratina", updated=T2)}, gentle=True)
        link = {"app": "shinydex", "v": 1, "lines": {
            "c248": rec(caught=True, caughtAs=487, now=487, date="2026-10-12", line="Giratina", updated=T1),
            "c78": rec(caught=True, caughtAs=151, now=151, game="em", line="Mew", updated=T1),
            "c200": rec(line="Rayquaza", updated=T1)}}
        path = os.path.join(self.dir, "link.txt")
        with open(path, "w") as f:
            f.write("#dex=" + base64.urlsafe_b64encode(json.dumps(link).encode()).decode().rstrip("="))
        r = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "dex-import.py"), "--data", self.data, "--only-caught", path],
                           capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode, 0, r.stderr)
        lines = dexsync.Store(self.data).read()["lines"]
        self.assertEqual(sorted(lines), ["248", "78"], "only the caught lines came in")
        self.assertTrue(lines["248"]["caught"])
        self.assertEqual(lines["248"]["note"], "TEST phone note")
        self.assertIn("Dex: 2 of 2 target lines caught", r.stdout)
        # Twice changes nothing.
        before = dexsync.Store(self.data).read()
        subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "dex-import.py"), "--data", self.data, "--only-caught", path],
                       capture_output=True, text=True, timeout=30, check=True)
        self.assertEqual(dexsync.Store(self.data).read(), before)

    def test_nightly_backup(self):
        backups = os.path.join(self.dir, "backups")
        env = {**os.environ, "SHINYKITT_DATA": self.data, "SHINYKITT_BACKUPS": backups}
        sh = os.path.join(ROOT, "scripts", "nightly-backup.sh")
        r = subprocess.run(["sh", sh], capture_output=True, text=True, env=env, timeout=30)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("nothing to back up", r.stdout)
        dexsync.Store(self.data).merge({"248": rec()})
        r = subprocess.run(["sh", sh], capture_output=True, text=True, env=env, timeout=30)
        self.assertEqual(r.returncode, 0, r.stderr)
        files = [f for f in os.listdir(backups) if f.startswith("dex-")]
        self.assertEqual(len(files), 1)
        with open(os.path.join(backups, files[0])) as f:
            self.assertIn("248", json.load(f)["lines"])
        self.assertEqual(oct(os.stat(os.path.join(backups, files[0])).st_mode & 0o777), "0o600")
        # A broken marks file is never copied over a good backup.
        with open(os.path.join(self.data, "dex.json"), "w") as f:
            f.write("{oops")
        r = subprocess.run(["sh", sh], capture_output=True, text=True, env=env, timeout=30)
        self.assertNotEqual(r.returncode, 0)
        with open(os.path.join(backups, files[0])) as f:
            self.assertIn("248", json.load(f)["lines"])


if __name__ == "__main__":
    unittest.main()
