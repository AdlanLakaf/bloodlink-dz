#!/usr/bin/env bash
# =====================================================================
# BloodLink DZ · backup.sh
# Logical backup with pg_dump into ./backups/ (git-ignored).
# Why pg_dump: it works on every Railway plan, and the same file can be
# restored anywhere, which we show during the demo.
#
#   DATABASE_URL='postgresql://postgres:...@<proxy-host>:<port>/railway' db/backup.sh
#
# Restore test into a scratch database:
#   createdb -h ... restore_test
#   pg_restore --no-owner --no-acl -d "<url of restore_test>" backups/<file>.dump
#
# pg_dump must be the same major version as the server or newer
# (check with: psql "$DATABASE_URL" -c 'show server_version').
# =====================================================================
set -euo pipefail

: "${DATABASE_URL:?set DATABASE_URL (use the public proxy URL from your laptop)}"

dir="$(dirname "$0")/../backups"
mkdir -p "$dir"
file="$dir/bloodlink_$(date +%Y%m%d_%H%M%S).dump"

# -Fc: custom format, compressed, lets pg_restore pick objects and run in parallel.
pg_dump --format=custom --no-owner --file="$file" "$DATABASE_URL"

echo "Backup written: $file ($(du -h "$file" | cut -f1))"
pg_restore --list "$file" | grep -c 'TABLE DATA' | xargs echo "Tables with data in the dump:"
