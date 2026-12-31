#!/bin/sh
# Fetch the Dex's big sprite sheets and cries (about 18 MB) onto blackbird, outside git.
# They are kept out of the repo on purpose (GitHub size rule: big files stay on blackbird).
# Source: the file Thomas puts in the hub (it never goes on GitHub), checked against the SHA-256 below before anything is unpacked.
#   scripts/get-assets.sh /mnt/storage/hub/shinykitt-dex-assets-1.tar.gz   (once; deploy.sh copies them into each copy it deploys)
set -e
NAME=shinykitt-dex-assets-1.tar.gz
SRC="${1:-/mnt/storage/hub/$NAME}"   # Thomas's copy in the hub is named .tar.bin; pass its path
SHA=fcac6ec9711b38e1ff5707742eb6da879d54b52d0fcaebe0357ab1587fc4f580
DEST=/home/claude/projects/shinykitt-assets
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
[ -f "$SRC" ] || { echo "No $SRC. Put $NAME in the hub first."; exit 1; }
cp "$SRC" "$TMP/$NAME"
echo "$SHA  $TMP/$NAME" | sha256sum -c -
mkdir -p "$DEST"
tar -xzf "$TMP/$NAME" -C "$DEST" dex/sprites dex/cries
echo "Dex sprites and cries are in $DEST/dex ($(du -sh "$DEST/dex" | cut -f1))"
