#!/bin/sh
# Put Shinykitt on one copy on blackbird and run the workflow tests against it.
#   scripts/deploy.sh staging    (any time)
#   scripts/deploy.sh prod       (only after Thomas says "ship it")
# Prod: if a workflow test fails, the previous prod copy is put back.
# Shinykitt keeps no data on blackbird (everything lives on the phone), so there's no nightly backup.
set -e
ENV="${1:?usage: scripts/deploy.sh staging|prod}"
case "$ENV" in staging|prod) ;; *) echo "staging or prod"; exit 2;; esac
ROOT=/home/claude/projects/shinykitt
cd "$ROOT"
. ./ports.env
if [ "$ENV" = prod ]; then LOCAL=$PROD_LOCAL; else LOCAL=$STAGING_LOCAL; fi
VERSION=$(tr -d ' \n' < VERSION)
BUILD="$VERSION-$ENV-$(date +%Y%m%d%H%M%S)"
python3 -m unittest discover -s tests -q
mkdir -p deploy
NEW="$ROOT/deploy/.$ENV-new"; DEST="$ROOT/deploy/$ENV"; PREV="$ROOT/deploy/.$ENV-prev"
rm -rf "$NEW"; mkdir -p "$NEW"
cp -r docs/. "$NEW"/
# The Dex's sprite sheets and cries live on blackbird only (scripts/get-assets.sh puts them there).
ASSETS=/home/claude/projects/shinykitt-assets/dex
if [ -d "$ASSETS/sprites" ] && [ -d "$ASSETS/cries" ]; then
  cp -r "$ASSETS/sprites" "$ASSETS/cries" "$NEW/dex/"
else
  echo "Note: no Dex sprites or cries in $ASSETS yet (run scripts/get-assets.sh). The Dex works without them."
fi
printf "// Written by scripts/deploy.sh from VERSION.\nself.SHINYKITT = { version: '%s', env: '%s' };\n" "$VERSION" "$ENV" > "$NEW/version.js"
sed -i "s/__BUILD__/$BUILD/" "$NEW/sw.js"
grep -q "'$BUILD'" "$NEW/sw.js" || { echo "Couldn't stamp the build into sw.js"; exit 1; }
# Swap in the new copy and keep the last one beside it. The service reads the folder by name, so no restart.
rm -rf "$PREV"
if [ -d "$DEST" ]; then mv "$DEST" "$PREV"; fi
mv "$NEW" "$DEST"
if NODE_PATH="${PW_NODE_PATH:?set PW_NODE_PATH to the folder holding playwright}" node tests/workflows.cjs "http://127.0.0.1:$LOCAL/" "$ENV"; then
  echo "Shinykitt $VERSION on $ENV at $(date '+%Y-%m-%d %H:%M') (build $BUILD)"
else
  if [ "$ENV" = prod ] && [ -d "$PREV" ]; then
    rm -rf "$DEST"; mv "$PREV" "$DEST"; echo "Workflow tests failed; previous prod copy restored"
  else
    echo "Workflow tests failed on $ENV"
  fi
  exit 1
fi
