import { fileURLToPath } from "node:url";

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const MIGRATION_URL =
  process.env.TEST_DATABASE_MIGRATION_URL ??
  "postgres://familyhub_owner:familyhub_owner_dev@127.0.0.1:5433/familyhub_test";

// Drops every object created by migrations, then applies all migrations to the
// empty database. This verifies on every run that migrations work from scratch.
export default async function setup(): Promise<void> {
  if (new URL(MIGRATION_URL).pathname !== "/familyhub_test") {
    throw new Error("Integration tests must run against the familyhub_test database");
  }

  const client = postgres(MIGRATION_URL, { max: 1, onnotice: () => undefined });
  try {
    await client.unsafe(`
      DO $$
      DECLARE r record;
      BEGIN
        FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
          EXECUTE format('DROP TABLE IF EXISTS public.%I CASCADE', r.tablename);
        END LOOP;
      END $$;
      DROP FUNCTION IF EXISTS public.set_updated_at() CASCADE;
      DROP SCHEMA IF EXISTS drizzle CASCADE;
    `);

    const migrationsFolder = fileURLToPath(new URL("../../drizzle/migrations", import.meta.url));
    await migrate(drizzle({ client }), { migrationsFolder });
  } catch (error) {
    throw new Error(
      "Integration test database setup failed. Is PostgreSQL running? Start it with `npm run db:up`.",
      { cause: error },
    );
  } finally {
    await client.end();
  }
}
