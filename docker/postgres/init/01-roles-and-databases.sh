#!/bin/sh
# Creates Family Hub roles and databases on the first start of an empty data volume.
#
# Roles:
#   familyhub_owner — owns the databases and schema; used only for migrations (DDL).
#   familyhub_app   — used by the application (web and worker); DML only.
#
# Required environment: FAMILYHUB_OWNER_PASSWORD, FAMILYHUB_APP_PASSWORD, FAMILYHUB_DATABASES.
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v owner_password="$FAMILYHUB_OWNER_PASSWORD" \
  -v app_password="$FAMILYHUB_APP_PASSWORD" <<'SQL'
CREATE ROLE familyhub_owner LOGIN PASSWORD :'owner_password';
CREATE ROLE familyhub_app LOGIN PASSWORD :'app_password';
SQL

for db in $FAMILYHUB_DATABASES; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
    -c "CREATE DATABASE \"$db\" OWNER familyhub_owner;"

  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$db" <<SQL
REVOKE ALL ON DATABASE "$db" FROM PUBLIC;
GRANT CONNECT ON DATABASE "$db" TO familyhub_owner, familyhub_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO familyhub_app;
SQL

  # Tables and sequences created later by the migration role are automatically
  # readable and writable by the application role, but never alterable.
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$db" <<SQL
ALTER DEFAULT PRIVILEGES FOR ROLE familyhub_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO familyhub_app;
ALTER DEFAULT PRIVILEGES FOR ROLE familyhub_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO familyhub_app;
ALTER DEFAULT PRIVILEGES FOR ROLE familyhub_owner IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO familyhub_app;
SQL
done
