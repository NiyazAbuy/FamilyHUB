import { loadEnvConfig } from "@next/env";
import { defineConfig } from "drizzle-kit";

// Load `.env*` files the same way Next.js does.
loadEnvConfig(process.cwd());

// Migrations run with the migration (owner) role, never the application role.
const url = process.env.DATABASE_MIGRATION_URL;

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema/index.ts",
  out: "./drizzle/migrations",
  dbCredentials: { url: url ?? "" },
  strict: true,
  verbose: true,
});
