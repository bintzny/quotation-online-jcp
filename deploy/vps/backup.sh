#!/bin/sh
# Back up the database and the uploaded/sent files (docs/deploy.md, "สำรองข้อมูล").
# Runs nightly from /etc/cron.d/quotation-backup and before every update.
#   BACKUP_DIR (default /var/backups/quotation), BACKUP_KEEP_DAYS (default 14)
set -eu
cd "$(dirname "$0")"
DEST=${BACKUP_DIR:-/var/backups/quotation}
KEEP=${BACKUP_KEEP_DAYS:-14}
mkdir -p "$DEST"
chmod 700 "$DEST"
umask 077
stamp=$(date -u +%Y%m%d-%H%M)

# database: custom format, restore with pg_restore (restore-drill.sh shows how)
docker compose exec -T db pg_dump -U quotation -d quotation -Fc > "$DEST/db-$stamp.dump.part"
mv "$DEST/db-$stamp.dump.part" "$DEST/db-$stamp.dump"

# files: logos, signatures, PDFs sent to customers, PO files
docker compose exec -T web tar -C /var/data -czf - storage > "$DEST/files-$stamp.tar.gz.part"
mv "$DEST/files-$stamp.tar.gz.part" "$DEST/files-$stamp.tar.gz"

find "$DEST" -maxdepth 1 \( -name 'db-*.dump' -o -name 'files-*.tar.gz' \) -mtime +"$KEEP" -delete
find "$DEST" -maxdepth 1 -name '*.part' -mmin +120 -delete
echo "$(date -u +%FT%TZ) backup ok: $(du -h "$DEST/db-$stamp.dump" | cut -f1) database, $(du -h "$DEST/files-$stamp.tar.gz" | cut -f1) files"
