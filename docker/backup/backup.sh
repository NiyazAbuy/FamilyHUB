#!/bin/sh
# Creates one compressed backup of the Family Hub database and removes old ones.
# Runs inside the `backup` service (compose.prod.yaml) or by hand:
#   docker compose -f compose.prod.yaml --env-file .env.production run --rm backup sh /scripts/backup.sh
#
# Environment: PGHOST, PGUSER, PGPASSWORD (superuser), BACKUP_DIR (default
# /backups), BACKUP_KEEP_DAYS (default 14), DB_NAME (default familyhub).
set -eu

BACKUP_DIR="${BACKUP_DIR:-/backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
DB_NAME="${DB_NAME:-familyhub}"

mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%d-%H%M%S)"
target="$BACKUP_DIR/$DB_NAME-$stamp.dump"
partial="$target.partial"

# Custom format: compressed, restorable table by table, includes privileges.
pg_dump --format=custom --compress=6 --dbname="$DB_NAME" --file="$partial"
# A dump that cannot be listed is broken: fail before replacing anything.
pg_restore --list "$partial" >/dev/null
mv "$partial" "$target"
echo "backup written: $target ($(du -h "$target" | cut -f1))"

# Retention: delete backups older than KEEP_DAYS days.
find "$BACKUP_DIR" -name "$DB_NAME-*.dump" -type f -mtime +"$KEEP_DAYS" -print -delete
find "$BACKUP_DIR" -name "*.partial" -type f -mmin +120 -delete
date -u +%Y-%m-%dT%H:%M:%SZ >"$BACKUP_DIR/last-success"
# Reported by /api/v1/health (services.backup). Not fatal: the backup itself succeeded.
psql --quiet --dbname="$DB_NAME" -c "INSERT INTO service_heartbeats (name, beat_at) VALUES ('backup', now())
  ON CONFLICT (name) DO UPDATE SET beat_at = excluded.beat_at" >/dev/null 2>&1 ||
  echo "could not record the backup heartbeat"
