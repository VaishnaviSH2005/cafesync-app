#!/bin/sh
# Database + uploaded files. Run nightly from the server's crontab:
#   30 2 * * * /opt/cafeos/docker/backup.sh
# Copy the results off this server too — a backup on the same disk is not a backup.
set -eu
cd "$(dirname "$0")"
DIR="${BACKUP_DIR:-/var/backups/cafeos}"
STAMP="$(date +%F-%H%M)"
umask 077
mkdir -p "$DIR"
compose() { docker compose -f compose.prod.yml --env-file .env "$@"; }

compose exec -T postgres pg_dump -U postgres -Fc cafeos > "$DIR/db-$STAMP.dump"
compose exec -T app tar -C /data -czf - uploads > "$DIR/uploads-$STAMP.tar.gz"
find "$DIR" -type f -mtime +14 -delete
echo "Backup written to $DIR ($STAMP)"
