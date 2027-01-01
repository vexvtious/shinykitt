#!/bin/sh
# Nightly copy of the Dex marks to the storage drive (crontab of user claude, 11:55 PM). Keeps 60 nights.
#   55 23 * * * /home/claude/projects/shinykitt/scripts/nightly-backup.sh >> /home/claude/projects/shinykitt-data/backup.log 2>&1
# Restore: stop shinykitt-prod, copy a dex-YYYY-MM-DD.json back as /home/claude/projects/shinykitt-data/dex.json, start it.
set -e
SRC="${SHINYKITT_DATA:-/home/claude/projects/shinykitt-data}/dex.json"
DEST="${SHINYKITT_BACKUPS:-/mnt/storage/backups/claude/shinykitt}"
[ -f "$SRC" ] || { echo "$(date '+%F %T') no marks yet, nothing to back up"; exit 0; }
mkdir -p "$DEST"
# Only a file that reads back whole is kept (the server always replaces it whole, so this should never fail).
python3 -c 'import json, sys; d = json.load(open(sys.argv[1])); assert isinstance(d["lines"], dict)' "$SRC"
TODAY="$DEST/dex-$(date +%F).json"
cp "$SRC" "$DEST/.dex-new.json"
mv "$DEST/.dex-new.json" "$TODAY"
chmod 600 "$TODAY"
find "$DEST" -maxdepth 1 -name 'dex-*.json' -mtime +60 -delete
echo "$(date '+%F %T') backed up $(python3 -c 'import json, sys; print(len(json.load(open(sys.argv[1]))["lines"]))' "$TODAY") lines to $TODAY"
