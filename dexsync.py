"""Shinykitt Dex marks on blackbird: one JSON file, one record per evolution line (same shape as the phone's).

The phone saves every change on itself first (docs/dex-store.js), then sends the changed lines here. Each line
is merged on its own: the newer `updated` wins, so two phones (or two open copies) never undo each other's
other lines. A cleared line is kept as {"gone": true, "updated": ...} so the clear reaches every phone.

A phone's first sync ("first": true), and scripts/dex-import.py, merge more gently: for a line both sides have,
the newer record is kept and anything it's missing (a catch, a note, a game, a ball) is filled in from the other.
That's how catches saved here before a phone joins are never lost, and the phone's own marks are never lost either.

Standard library only. Every change is written to a new file that replaces the old one, under a file lock,
so a reader (the nightly backup, the main chat) always sees a whole file.
"""
import datetime
import fcntl
import json
import os
import re
import tempfile

GAME_KEYS = ("cr", "em", "ru", "di", "pt", "hg", "b2", "y", "as", "us")
GAME_NAME = {"cr": "Crystal", "em": "Emerald (JPN)", "ru": "Ruby", "di": "Diamond", "pt": "Platinum",
             "hg": "HeartGold", "b2": "Black 2", "y": "Y", "as": "Alpha Sapphire", "us": "Ultra Sun"}
MAX_LINES = 2000          # 807 Pokémon make far fewer lines than this
KEY_RE = re.compile(r"^c?(\d{1,4})$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
FILL = ("endForm", "game", "ball", "note", "date")


def parse_time(s):
    """An ISO time from the phone (like 2026-10-12T18:04:14.416Z) as an aware datetime, or None."""
    if not isinstance(s, str) or not s or len(s) > 40:
        return None
    try:
        t = datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None
    return t if t.tzinfo else t.replace(tzinfo=datetime.timezone.utc)


def iso(t):
    return t.astimezone(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + f"{t.microsecond // 1000:03d}Z"


def _str(v, n):
    return v.strip()[:n] if isinstance(v, str) else ""


def _num(v):
    if isinstance(v, bool) or v in ("", None):
        return ""
    try:
        f = float(v)
    except (TypeError, ValueError):
        return ""
    return int(f) if f.is_integer() and 0 < f < 1000 else ""


def clean(s):
    """The same clean record as cleanRec in docs/dex-store.js, a {"gone"} marker, or None to ignore.
    A record must carry a valid `updated` (the phone always sends one)."""
    if not isinstance(s, dict):
        return None
    t = parse_time(s.get("updated"))
    if t is None:
        return None
    if s.get("gone") is True:
        return {"gone": True, "updated": s["updated"]}
    caught = s.get("caught") is True
    rec = {
        "target": s.get("target") is True,
        "caught": caught,
        "endForm": _num(s.get("endForm")),
        "caughtAs": _num(s.get("caughtAs")) if caught else "",
        "now": (_num(s.get("now")) or _num(s.get("caughtAs"))) if caught else "",
        "game": s.get("game") if s.get("game") in GAME_KEYS else "",
        "ball": _str(s.get("ball"), 60),
        "date": s.get("date") if isinstance(s.get("date"), str) and DATE_RE.match(s.get("date")) else "",
        "note": _str(s.get("note"), 400),
        "line": _str(s.get("line"), 40),
        "updated": s["updated"],
    }
    if rec["target"] or rec["caught"] or rec["ball"] or rec["note"] or rec["game"]:
        return rec
    return {"gone": True, "updated": s["updated"]}


def newer(a, b):
    """True when record a is strictly newer than b."""
    return parse_time(a["updated"]) > parse_time(b["updated"])


def combine(a, b, now=None):
    """Both sides had this line and neither was cleared: keep the newer one, fill in what it's missing from the
    other (a catch above all), and stamp it just after both so every phone takes the result."""
    base, other = (a, b) if newer(a, b) or a["updated"] == b["updated"] else (b, a)
    out = dict(base)
    if not out["caught"] and other["caught"]:
        for k in ("caught", "caughtAs", "now"):
            out[k] = other[k]
        out["target"] = True
    for k in FILL:
        if out.get(k) in ("", None) and other.get(k) not in ("", None):
            out[k] = other[k]
    if not out["line"]:
        out["line"] = other["line"]
    if out == base:
        return base
    latest = max(parse_time(a["updated"]), parse_time(b["updated"]), now or datetime.datetime.now(datetime.timezone.utc))
    out["updated"] = iso(latest + datetime.timedelta(milliseconds=1))
    return out


class Store:
    """The marks file (dex.json) in the data folder, read fresh for every request so outside edits show at once."""

    def __init__(self, folder):
        self.folder = os.path.abspath(folder)
        self.path = os.path.join(self.folder, "dex.json")
        os.makedirs(self.folder, mode=0o700, exist_ok=True)
        os.chmod(self.folder, 0o700)

    def _lock(self):
        f = open(os.path.join(self.folder, ".lock"), "a")
        fcntl.flock(f, fcntl.LOCK_EX)
        return f

    def _read(self):
        try:
            with open(self.path, encoding="utf-8") as f:
                d = json.load(f)
        except FileNotFoundError:
            return {"rev": 0, "saved": "", "lines": {}}
        if not isinstance(d, dict) or not isinstance(d.get("lines"), dict):
            raise ValueError("dex.json is not a Shinykitt marks file")
        return d

    def _write(self, d):
        fd, tmp = tempfile.mkstemp(prefix=".dex-", suffix=".json", dir=self.folder)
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

    def merge(self, incoming, gentle=False):
        """Bring in {line: record} from a phone. Returns the whole file after the merge."""
        if not isinstance(incoming, dict):
            raise ValueError("lines must be an object")
        lk = self._lock()
        try:
            d = self._read()
            lines = d["lines"]
            changed = False
            for k, v in incoming.items():
                m = KEY_RE.match(str(k))
                rec = clean(v)
                if not m or rec is None:
                    continue
                ch = str(int(m.group(1)))
                have = lines.get(ch)
                if have is None:
                    if rec.get("gone") or len(lines) < MAX_LINES:
                        lines[ch] = rec
                        changed = True
                    continue
                if gentle and not have.get("gone") and not rec.get("gone"):
                    out = combine(have, rec)
                else:
                    out = rec if newer(rec, have) else have
                if out != have:
                    lines[ch] = out
                    changed = True
            if changed:
                d["rev"] = int(d.get("rev", 0)) + 1
                d["saved"] = iso(datetime.datetime.now(datetime.timezone.utc))
                self._write(d)
            return d
        finally:
            lk.close()


def summary(d):
    """The Dex part of Copy for Claude, from the copy on blackbird (lines in evolution-chain order)."""
    live = {int(k): v for k, v in d["lines"].items() if not v.get("gone")}
    todo, done = [], []
    for ch in sorted(live):
        r = live[ch]
        name = r.get("line") or f"line {ch}"
        if r["caught"]:
            done.append(name + (f" ({GAME_NAME[r['game']]})" if r.get("game") in GAME_NAME else ""))
        elif r["target"]:
            todo.append(name)
    t = sum(1 for r in live.values() if r["target"])
    c = sum(1 for r in live.values() if r["caught"])
    return "\n".join([
        f"Shinykitt Dex on blackbird (last change {d.get('saved') or 'never'}, rev {d.get('rev', 0)})",
        f"Dex: {c} of {t} target lines caught",
        f"Caught: {', '.join(done) or 'none yet'}",
        f"Still to catch: {', '.join(todo) or 'none'}",
    ]) + "\n"
