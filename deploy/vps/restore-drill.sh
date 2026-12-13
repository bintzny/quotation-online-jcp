#!/bin/sh
# Monthly restore drill (docs/deploy.md): restore a database backup into a scratch database next to
# the live one, compare row counts, then drop it. The live database is not touched.
#   sh restore-drill.sh                       → newest backup
#   sh restore-drill.sh /var/backups/quotation/db-20261211-1930.dump
set -eu
cd "$(dirname "$0")"
DEST=${BACKUP_DIR:-/var/backups/quotation}
dump=${1:-$(ls -1t "$DEST"/db-*.dump 2>/dev/null | head -1)}
[ -n "$dump" ] && [ -f "$dump" ] || { echo "no backup found in $DEST"; exit 1; }
echo "== restoring $dump into quotation_drill"
start=$(date +%s)
docker compose exec -T db dropdb -U quotation --if-exists quotation_drill
docker compose exec -T db createdb -U quotation quotation_drill
docker compose exec -T db pg_restore -U quotation -d quotation_drill --no-owner < "$dump"
echo "restored in $(( $(date +%s) - start )) s"
echo "== restored copy"
docker compose exec -T web sh -c 'cd /opt/tools && node db-check.mjs "${DATABASE_URL%/*}/quotation_drill"'
echo "== live database (newer rows are expected)"
docker compose exec -T web sh -c 'cd /opt/tools && node db-check.mjs'
docker compose exec -T db dropdb -U quotation quotation_drill
echo "== files backup contents"
files=$(ls -1t "$DEST"/files-*.tar.gz 2>/dev/null | head -1)
[ -n "$files" ] && echo "$(tar -tzf "$files" | wc -l) entries in $files"
echo "drill done: scratch database dropped"
