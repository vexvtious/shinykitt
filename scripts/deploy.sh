#!/bin/sh
# Put a new Shinykitt live on blackbird. One copy only (Thomas, Dec 31 2026: internal apps keep one environment).
#   PW_NODE_PATH=<folder holding playwright> scripts/deploy.sh check   (build and test only; the live copy is untouched)
#   PW_NODE_PATH=<folder holding playwright> scripts/deploy.sh         (only after Thomas says "ship it")
# 1. Unit tests.  2. Build the new copy.  3. Workflow tests against the NEW copy, each on a throwaway server with
#    its own empty marks folder (test data only, never Thomas's marks).  4. Swap it in, put the unit in place and
#    restart the service when the server code or unit changed, and check the live copy answers.
#    If that last check fails, the previous copy goes back.
set -e
MODE="${1:-ship}"
case "$MODE" in ship|check) ;; *) echo "usage: scripts/deploy.sh [check]"; exit 2;; esac
ROOT=/home/claude/projects/shinykitt
DATA=/home/claude/projects/shinykitt-data
cd "$ROOT"
. ./ports.env
VERSION=$(tr -d ' \n' < VERSION)
BUILD="$VERSION-prod-$(date +%Y%m%d%H%M%S)"
python3 -m unittest discover -s tests -q
mkdir -p deploy
NEW="$ROOT/deploy/.prod-new"; DEST="$ROOT/deploy/prod"; PREV="$ROOT/deploy/.prod-prev"
rm -rf "$NEW"; mkdir -p "$NEW"
cp -r docs/. "$NEW"/
# The Dex's sprite sheets and cries live on blackbird only (scripts/get-assets.sh puts them there).
ASSETS=/home/claude/projects/shinykitt-assets/dex
if [ -d "$ASSETS/sprites" ] && [ -d "$ASSETS/cries" ]; then
  cp -r "$ASSETS/sprites" "$ASSETS/cries" "$NEW/dex/"
else
  echo "Note: no Dex sprites or cries in $ASSETS yet (run scripts/get-assets.sh). The Dex works without them."
fi
printf "// Written by scripts/deploy.sh from VERSION.\nself.SHINYKITT = { version: '%s', env: 'prod' };\n" "$VERSION" > "$NEW/version.js"
sed -i "s/__BUILD__/$BUILD/" "$NEW/sw.js"
grep -q "'$BUILD'" "$NEW/sw.js" || { echo "Couldn't stamp the build into sw.js"; exit 1; }
if ! NODE_PATH="${PW_NODE_PATH:?set PW_NODE_PATH to the folder holding playwright}" node tests/workflows.cjs "$NEW" prod; then
  rm -rf "$NEW"; echo "Workflow tests failed; nothing changed on the live copy"; exit 1
fi
if [ "$MODE" = check ]; then rm -rf "$NEW"; echo "Shinykitt $VERSION passed every test; the live copy is untouched (ship with scripts/deploy.sh)"; exit 0; fi
# The marks folder (Thomas's Dex marks). Never touched by tests.
mkdir -p "$DATA"; chmod 700 "$DATA"
RESTART=""
UNIT="$HOME/.config/systemd/user/shinykitt-prod.service"
mkdir -p "$(dirname "$UNIT")"
if ! cmp -s systemd/user/shinykitt-prod.service "$UNIT"; then
  cp systemd/user/shinykitt-prod.service "$UNIT"; systemctl --user daemon-reload; RESTART=1
fi
CODE=$(cat serve.py dexsync.py huntsync.py | sha256sum | cut -c1-64)
[ "$(cat deploy/.server-code 2>/dev/null)" = "$CODE" ] || RESTART=1
# Swap in the new copy and keep the last one beside it.
rm -rf "$PREV"
if [ -d "$DEST" ]; then mv "$DEST" "$PREV"; fi
mv "$NEW" "$DEST"
if [ -n "$RESTART" ]; then systemctl --user restart shinykitt-prod; echo "$CODE" > deploy/.server-code; sleep 1; fi
if python3 - "$PROD_LOCAL" "$VERSION" <<'PY'
import json, sys, time, urllib.request
port, version = sys.argv[1], sys.argv[2]
for _ in range(20):
    try:
        v = urllib.request.urlopen(f"http://127.0.0.1:{port}/version.js", timeout=3).read().decode()
        d = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{port}/api/dex", timeout=3).read())
        h = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{port}/api/hunts", timeout=3).read())
        assert f"'{version}'" in v and isinstance(d["lines"], dict) and isinstance(h["hunts"], dict)
        sys.exit(0)
    except Exception:
        time.sleep(0.5)
sys.exit(1)
PY
then
  echo "Shinykitt $VERSION live at $(date '+%Y-%m-%d %H:%M') (build $BUILD)"
else
  if [ -d "$PREV" ]; then rm -rf "$DEST"; mv "$PREV" "$DEST"; fi
  echo "The live copy didn't answer with $VERSION, the Dex marks and the hunts; previous copy restored (check serve.py: git log, then systemctl --user restart shinykitt-prod)"
  exit 1
fi
