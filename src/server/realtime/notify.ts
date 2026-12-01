import "server-only";

import { sql } from "drizzle-orm";

import type { FamilyEvent } from "@/lib/realtime";
import type { DbExecutor } from "@/server/db/client";

export const FAMILY_EVENTS_CHANNEL = "family_events";

// Call inside the transaction that makes the change: PostgreSQL delivers the
// notification only if the transaction commits.
export async function notifyFamily(db: DbExecutor, event: FamilyEvent): Promise<void> {
  await db.execute(sql`SELECT pg_notify(${FAMILY_EVENTS_CHANNEL}, ${JSON.stringify(event)})`);
}
