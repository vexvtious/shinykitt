#!/usr/bin/env python3
"""Bring Dex lines into the marks on blackbird, the gentle way: a line already there keeps its newest record and
only fills in what it's missing (a catch above all); a line not there is added. Phones pick the result up on
their next sync. Used once (Jan 2027) to bring Thomas's 9 catches from the old Bank Run Shinydex.

    python3 scripts/dex-import.py --data /home/claude/projects/shinykitt-data [--only-caught] FILE
FILE holds a #dex= link (as copied from the old Shinydex) or its JSON ({"app": "shinydex", "lines": {...}}).
"""
import argparse, base64, json, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import dexsync  # noqa: E402


def read_lines(text):
    text = text.strip()
    m = re.search(r"#dex=([A-Za-z0-9_-]+)\s*$", text)
    if m:
        raw = m.group(1)
        text = base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)).decode("utf-8")
    d = json.loads(text)
    if not isinstance(d, dict) or d.get("app") != "shinydex" or not isinstance(d.get("lines"), dict):
        raise SystemExit("That isn't a Shinydex #dex= link or its JSON.")
    return d["lines"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--only-caught", action="store_true", help="bring only the caught lines")
    ap.add_argument("file")
    a = ap.parse_args()
    with open(a.file, encoding="utf-8") as f:
        lines = read_lines(f.read())
    if a.only_caught:
        lines = {k: v for k, v in lines.items() if isinstance(v, dict) and v.get("caught") is True}
    store = dexsync.Store(a.data)
    before = store.read()
    after = store.merge(lines, gentle=True)
    print(f"Lines in the file: {len(lines)}. Changed on blackbird: rev {before.get('rev', 0)} -> {after.get('rev', 0)}.")
    print(dexsync.summary(after), end="")


if __name__ == "__main__":
    main()
