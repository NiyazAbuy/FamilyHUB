import postgres from "postgres";

import { createDatabase } from "@/server/db/client";

// Defaults match compose.yaml; override in CI or locally via environment variables.
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://familyhub_app:familyhub_app_dev@127.0.0.1:5433/familyhub_test";

export const TEST_DATABASE_MIGRATION_URL =
  process.env.TEST_DATABASE_MIGRATION_URL ??
  "postgres://familyhub_owner:familyhub_owner_dev@127.0.0.1:5433/familyhub_test";

const SAFE_DATABASE_NAME = "familyhub_test";

// Refuse to run destructive test helpers against anything but the test database.
export function assertTestDatabase(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (name !== SAFE_DATABASE_NAME) {
    throw new Error(
      `Integration tests must use the "${SAFE_DATABASE_NAME}" database, got "${name}"`,
    );
  }
}

// Application-role connection: the same privileges the app has in production.
export function createTestDatabase() {
  assertTestDatabase(TEST_DATABASE_URL);
  return createDatabase(TEST_DATABASE_URL, { max: 5 });
}

// Owner-role connection for test housekeeping (truncation, DDL assertions).
export function createOwnerClient() {
  assertTestDatabase(TEST_DATABASE_MIGRATION_URL);
  return postgres(TEST_DATABASE_MIGRATION_URL, { max: 2, onnotice: () => undefined });
}

export async function truncateAllTables(owner: postgres.Sql): Promise<void> {
  // Every table in the public schema, so new tables are never forgotten.
  const tables = await owner<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  `;
  if (tables.length === 0) return;
  const list = tables.map(({ tablename }) => `"${tablename}"`).join(", ");
  await owner.unsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}
