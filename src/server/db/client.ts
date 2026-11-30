import "server-only";

import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { getServerEnv } from "@/server/env";
import { getLogger } from "@/server/logger";

import * as schema from "./schema";

export type Database = PostgresJsDatabase<typeof schema>;
// Either the root database handle or an open transaction.
export type DbExecutor = Database | Parameters<Parameters<Database["transaction"]>[0]>[0];

export function createDatabase(url: string, options: { max?: number } = {}) {
  const client = postgres(url, {
    max: options.max ?? 10,
    idle_timeout: 30,
    connect_timeout: 5,
    // Store and compare all timestamps in UTC.
    connection: { TimeZone: "UTC", application_name: "familyhub" },
    onnotice: () => undefined,
  });

  return { db: drizzle({ client, schema }), client };
}

// One pool per server process, preserved across dev hot reloads.
const globalForDb = globalThis as unknown as {
  familyhubDb?: ReturnType<typeof createDatabase>;
};

function getConnection() {
  globalForDb.familyhubDb ??= createDatabase(getServerEnv().DATABASE_URL);
  return globalForDb.familyhubDb;
}

export function getDb(): Database {
  return getConnection().db;
}

// Lightweight connectivity check used by the health endpoint.
export async function pingDatabase(timeoutMs = 2000): Promise<boolean> {
  const { client } = getConnection();
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Database ping timed out")), timeoutMs);
    });
    await Promise.race([client`SELECT 1`, timeout]);
    return true;
  } catch (error) {
    getLogger().warn({ err: error }, "database ping failed");
    return false;
  } finally {
    clearTimeout(timer);
  }
}
