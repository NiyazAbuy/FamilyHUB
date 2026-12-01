#!/bin/sh
# Verifies backup and restore end to end against the local development
# database container (compose.yaml), without touching its data:
#   1. backup.sh dumps `familyhub` into a temporary directory;
#   2. restore.sh restores the dump into a scratch database;
#   3. row counts of every table must match the source, and the application
#      role must keep its privileges (read/write, append-only activity log);
#   4. the scratch database and the dump are removed.
#
#   sh scripts/backup-restore-check.sh [container]   (default familyhub-db-1)
set -eu
# Git Bash on Windows must not rewrite container paths such as /tmp/...
export MSYS_NO_PATHCONV=1

CONTAINER="${1:-familyhub-db-1}"
SCRATCH="familyhub_restore_check"
run() { docker exec -i -e PGUSER=postgres "$CONTAINER" "$@"; }

docker exec "$CONTAINER" mkdir -p /tmp/backup-check/scripts
for script in backup.sh restore.sh; do
  docker cp "docker/backup/$script" "$CONTAINER:/tmp/backup-check/scripts/$script"
done

echo "== backup"
run env BACKUP_DIR=/tmp/backup-check/out DB_NAME=familyhub sh /tmp/backup-check/scripts/backup.sh
dump="$(run sh -c 'ls /tmp/backup-check/out/familyhub-*.dump | tail -1')"

echo "== restore into $SCRATCH"
run sh /tmp/backup-check/scripts/restore.sh "$dump" "$SCRATCH"

echo "== compare row counts"
count_rows() {
  run psql -At --dbname "$1" -c "
    SELECT string_agg(format('%s=%s', table_name,
      (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text), ',' ORDER BY table_name)
    FROM information_schema.tables
    WHERE table_schema IN ('public', 'drizzle') AND table_type = 'BASE TABLE'
      AND table_name <> 'service_heartbeats'"
}
source_counts="$(count_rows familyhub)"
restored_counts="$(count_rows "$SCRATCH")"
if [ "$source_counts" != "$restored_counts" ]; then
  echo "row counts differ"
  echo "source:   $source_counts"
  echo "restored: $restored_counts"
  exit 1
fi
echo "tables match: $(echo "$source_counts" | tr ',' '\n' | wc -l)"

echo "== application role privileges after restore"
run psql -At -v ON_ERROR_STOP=1 --dbname "$SCRATCH" <<'SQL'
SET ROLE familyhub_app;
SELECT 'select users: ' || count(*) FROM users;
SQL
if run psql -At --dbname "$SCRATCH" -c "SET ROLE familyhub_app; DELETE FROM activity_logs" 2>/dev/null; then
  echo "activity_logs is not append-only after restore"
  exit 1
fi
echo "activity_logs stays append-only"
if run psql -At --dbname "$SCRATCH" -c "SET ROLE familyhub_app; CREATE TABLE intruder (id int)" 2>/dev/null; then
  echo "application role can create tables after restore"
  exit 1
fi
echo "application role still cannot create tables"

echo "== clean up"
run psql -v ON_ERROR_STOP=1 --dbname postgres -c "DROP DATABASE \"$SCRATCH\""
docker exec "$CONTAINER" rm -rf /tmp/backup-check
echo "backup and restore check passed"
