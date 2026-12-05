// Applies pending SQL migrations from drizzle/migrations with the migration
// (owner) role. Used by the production image, which has no drizzle-kit; the
// journal table is the same one `drizzle-kit migrate` writes, so both tools
// can be used on one database. Run: node dist/migrate.mjs [migrations-dir]
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

async function main() {
  const url = process.env.DATABASE_MIGRATION_URL;
  if (!url) throw new Error("DATABASE_MIGRATION_URL is not set");
  const migrationsFolder = process.argv[2] ?? "drizzle/migrations";

  const client = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    await migrate(drizzle(client), { migrationsFolder });
    console.log(JSON.stringify({ level: "info", msg: "migrations applied", migrationsFolder }));
  } finally {
    await client.end({ timeout: 5 });
  }
}

main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      level: "error",
      msg: "migrations failed",
      err: error instanceof Error ? error.message : String(error),
    }),
  );
  process.exit(1);
});
