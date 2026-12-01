import "server-only";

import { sql } from "drizzle-orm";

import type { DbExecutor } from "@/server/db/client";
import { serviceHeartbeats } from "@/server/db/schema";

export type ServiceName = "worker" | "backup";

export async function recordHeartbeat(db: DbExecutor, name: ServiceName, at = new Date()) {
  await db
    .insert(serviceHeartbeats)
    .values({ name, beatAt: at })
    .onConflictDoUpdate({ target: serviceHeartbeats.name, set: { beatAt: sql`excluded.beat_at` } });
}

export async function readHeartbeats(db: DbExecutor): Promise<Map<string, Date>> {
  const rows = await db.select().from(serviceHeartbeats);
  return new Map(rows.map((row) => [row.name, row.beatAt]));
}
