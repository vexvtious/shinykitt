#!/bin/sh
# Fetch the Dex's big sprite sheets and cries (about 18 MB) onto blackbird, outside git.
# They are kept out of the repo on purpose (GitHub size rule: big files stay on blackbird).
# Source: the release download on GitHub, checked against the SHA-256 below before anything is unpacked.
#   scripts/get-assets.sh        (once; deploy.sh copies them into each copy it deploys)
set -e
NAME=shinykitt-dex-assets-1.tar.gz
URL="https://github.com/vexvtious/shinykitt/releases/download/dex-assets-1/$NAME"
SHA=fcac6ec9711b38e1ff5707742eb6da879d54b52d0fcaebe0357ab1587fc4f580
DEST=/home/claude/projects/shinykitt-assets
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
curl -fsSL -o "$TMP/$NAME" "$URL"
echo "$SHA  $TMP/$NAME" | sha256sum -c -
mkdir -p "$DEST"
tar -xzf "$TMP/$NAME" -C "$DEST" dex/sprites dex/cries
echo "Dex sprites and cries are in $DEST/dex ($(du -sh "$DEST/dex" | cut -f1))"
