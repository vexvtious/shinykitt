#!/bin/sh
# Nightly copy of the Dex marks and the Emerald hunts to the storage drive (crontab of user claude, 11:55 PM).
# Keeps 60 nights of each.
#   55 23 * * * /home/claude/projects/shinykitt/scripts/nightly-backup.sh >> /home/claude/projects/shinykitt-data/backup.log 2>&1
# Restore: stop shinykitt-prod, copy a dex-YYYY-MM-DD.json back as /home/claude/projects/shinykitt-data/dex.json
# (or a hunts-YYYY-MM-DD.json as hunts.json), start it.
set -e
DATA="${SHINYKITT_DATA:-/home/claude/projects/shinykitt-data}"
DEST="${SHINYKITT_BACKUPS:-/mnt/storage/backups/claude/shinykitt}"
# name of the file, the key that holds its records, what to call them
backup() {
  SRC="$DATA/$1.json"
  [ -f "$SRC" ] || { echo "$(date '+%F %T') no $1.json yet, nothing to back up"; return 0; }
  mkdir -p "$DEST"
  # Only a file that reads back whole is kept (the server always replaces it whole, so this should never fail).
  python3 -c 'import json, sys; d = json.load(open(sys.argv[1])); assert isinstance(d[sys.argv[2]], dict)' "$SRC" "$2"
  TODAY="$DEST/$1-$(date +%F).json"
  cp "$SRC" "$DEST/.$1-new.json"
  mv "$DEST/.$1-new.json" "$TODAY"
  chmod 600 "$TODAY"
  find "$DEST" -maxdepth 1 -name "$1-*.json" -mtime +60 -delete
  echo "$(date '+%F %T') backed up $(python3 -c 'import json, sys; print(len(json.load(open(sys.argv[1]))[sys.argv[2]]))' "$TODAY" "$2") $3 to $TODAY"
}
backup dex lines lines
backup hunts hunts hunts
