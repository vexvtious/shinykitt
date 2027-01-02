"""Shinykitt Emerald hunts on blackbird: one JSON file (hunts.json), one record per hunt (same shape as the phone's).

Newest `updated` wins, hunt by hunt, so two phones never undo each other's other hunts. A deleted hunt is kept as
{"gone": true, "updated": ...} so the delete reaches every phone. Written the same way as the Dex marks (dexsync.py):
a new file replaces the old one under the same lock, so the nightly backup always reads a whole file.
"""
import datetime
import json
import os
import re
import tempfile

from dexsync import iso, parse_time

ID_RE = re.compile(r"^[a-z0-9-]{1,40}$")
MAX_HUNTS = 300
MAX_HUNT = 20_000        # bytes of JSON per hunt; a full attempts log is well under this
STEPS = ("target", "painting", "check", "record", "position", "approach", "finish")
NATURES = ["Hardy", "Lonely", "Brave", "Adamant", "Naughty", "Bold", "Docile", "Relaxed", "Impish", "Lax", "Timid", "Hasty",
           "Serious", "Jolly", "Naive", "Modest", "Mild", "Quiet", "Bashful", "Rash", "Calm", "Gentle", "Sassy", "Careful", "Quirky"]


def clean(hid, s):
    """A hunt as sent by the phone (already cleaned there by cleanHunt in docs/em-store.js), a {"gone"} marker, or None."""
    if not isinstance(s, dict) or not ID_RE.match(str(hid)) or parse_time(s.get("updated")) is None:
        return None
    if s.get("gone") is True:
        return {"gone": True, "updated": s["updated"]}
    if s.get("id") != hid or s.get("step") not in STEPS:
        return None
    try:
        if len(json.dumps(s, ensure_ascii=False)) > MAX_HUNT:
            return None
    except (TypeError, ValueError):
        return None
    return s


class Store:
    def __init__(self, folder):
        self.folder = os.path.abspath(folder)
        self.path = os.path.join(self.folder, "hunts.json")
        os.makedirs(self.folder, mode=0o700, exist_ok=True)

    def _lock(self):
        import fcntl
        f = open(os.path.join(self.folder, ".lock"), "a")
        fcntl.flock(f, fcntl.LOCK_EX)
        return f

    def _read(self):
        try:
            with open(self.path, encoding="utf-8") as f:
                d = json.load(f)
        except FileNotFoundError:
            return {"rev": 0, "saved": "", "hunts": {}}
        if not isinstance(d, dict) or not isinstance(d.get("hunts"), dict):
            raise ValueError("hunts.json is not a Shinykitt hunts file")
        return d

    def _write(self, d):
        fd, tmp = tempfile.mkstemp(prefix=".hunts-", suffix=".json", dir=self.folder)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(d, f, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
                f.flush()
                os.fsync(f.fileno())
            os.chmod(tmp, 0o600)
            os.replace(tmp, self.path)
        except BaseException:
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise

    def read(self):
        lk = self._lock()
        try:
            return self._read()
        finally:
            lk.close()

    def merge(self, incoming):
        if not isinstance(incoming, dict):
            raise ValueError("hunts must be an object")
        lk = self._lock()
        try:
            d = self._read()
            hunts = d["hunts"]
            changed = False
            for hid, v in incoming.items():
                rec = clean(hid, v)
                if rec is None:
                    continue
                have = hunts.get(hid)
                if have is None:
                    if rec.get("gone") or len(hunts) < MAX_HUNTS:
                        hunts[hid] = rec
                        changed = True
                    continue
                if parse_time(rec["updated"]) > parse_time(have["updated"]):
                    hunts[hid] = rec
                    changed = True
            if changed:
                d["rev"] = int(d.get("rev", 0)) + 1
                d["saved"] = iso(datetime.datetime.now(datetime.timezone.utc))
                self._write(d)
            return d
        finally:
            lk.close()


def summary(d):
    """The hunts part of Copy for Claude, from the copy on blackbird."""
    rows = []
    live = [h for h in d["hunts"].values() if not h.get("gone")]
    for h in sorted(live, key=lambda h: (h.get("done", False), h.get("name", ""))):
        spread = ""
        if isinstance(h.get("nature"), int) and 0 <= h["nature"] < 25 and h.get("ivs"):
            spread = f" {NATURES[h['nature']]} {'/'.join(str(v) for v in h['ivs'])}"
        where = f" seed {h['seed']:04X} advance {h['advance']:,}" if isinstance(h.get("seed"), int) and isinstance(h.get("advance"), int) else ""
        state = "caught" if h.get("done") else f"at {h.get('step')}"
        last = next((e for e in h.get("log", []) if isinstance(e.get("hit"), int)), None)
        hit = f", last hit {last['hit']:,}" if last else ""
        rows.append(f"- {h.get('name')}{' (shiny)' if h.get('shiny') else ''}:{spread}{where}, {state}{hit}")
    return "\n".join([f"Shinykitt hunts on blackbird (last change {d.get('saved') or 'never'}, rev {d.get('rev', 0)})"] + (rows or ["- none yet"])) + "\n"
