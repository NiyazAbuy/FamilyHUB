#!/bin/sh
# Restores a backup made by backup.sh into a database (re-created empty).
#   restore.sh <dump-file> [database-name]
#
# The database name defaults to familyhub. Stop `web` and `worker` first when
# restoring the live database (docs/DEPLOYMENT.md, "Restore from a backup").
# Requires a superuser connection (PGHOST, PGUSER, PGPASSWORD).
set -eu

DUMP="${1:?usage: restore.sh <dump-file> [database-name]}"
DB_NAME="${2:-familyhub}"

pg_restore --list "$DUMP" >/dev/null

psql -v ON_ERROR_STOP=1 --dbname postgres <<SQL
SELECT pg_terminate_backend(pid) FROM pg_stat_activity
  WHERE datname = '$DB_NAME' AND pid <> pg_backend_pid();
DROP DATABASE IF EXISTS "$DB_NAME";
CREATE DATABASE "$DB_NAME" OWNER familyhub_owner;
SQL

# Same database-level privileges as docker/postgres/init/01-roles-and-databases.sh.
psql -v ON_ERROR_STOP=1 --dbname "$DB_NAME" <<SQL
REVOKE ALL ON DATABASE "$DB_NAME" FROM PUBLIC;
GRANT CONNECT ON DATABASE "$DB_NAME" TO familyhub_owner, familyhub_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO familyhub_app;
SQL

# Objects keep their owners (familyhub_owner) and privileges from the dump,
# including the append-only revokes on activity_logs and the default
# privileges for tables created by later migrations.
pg_restore --exit-on-error --single-transaction --dbname="$DB_NAME" "$DUMP"
echo "restored $DUMP into $DB_NAME"
