import "server-only";

import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";

import type { DbExecutor } from "@/server/db/client";
import { notificationOutbox, type NotificationOutboxRow } from "@/server/db/schema";

// Claims the next due outbox event. Runs inside the delivery transaction:
// the row stays locked until it commits, and SKIP LOCKED lets other worker
// instances take other rows instead of waiting or processing the same one.
export async function claimDueOutbox(
  db: DbExecutor,
  now: Date,
): Promise<NotificationOutboxRow | null> {
  const [row] = await db
    .select()
    .from(notificationOutbox)
    .where(
      and(
        inArray(notificationOutbox.status, ["PENDING", "RETRY"]),
        lte(notificationOutbox.nextAttemptAt, now),
      ),
    )
    .orderBy(asc(notificationOutbox.nextAttemptAt))
    .for("update", { skipLocked: true })
    .limit(1);
  return row ?? null;
}

export async function finishOutbox(
  db: DbExecutor,
  id: string,
  status: "SENT" | "CANCELLED",
  now: Date,
) {
  await db
    .update(notificationOutbox)
    .set({
      status,
      attempts: sql`${notificationOutbox.attempts} + 1`,
      sentAt: status === "SENT" ? now : null,
      lockedAt: null,
    })
    .where(eq(notificationOutbox.id, id));
}

export const OUTBOX_MAX_ATTEMPTS = 5;

// Exponential backoff: 1, 2, 4, 8 minutes, then FAILED.
export async function failOutboxAttempt(db: DbExecutor, id: string, errorCode: string, now: Date) {
  await db
    .update(notificationOutbox)
    .set({
      attempts: sql`${notificationOutbox.attempts} + 1`,
      status: sql`CASE WHEN ${notificationOutbox.attempts} + 1 >= ${OUTBOX_MAX_ATTEMPTS} THEN 'FAILED' ELSE 'RETRY' END`,
      nextAttemptAt: sql`${now}::timestamptz + (interval '1 minute' * power(2, ${notificationOutbox.attempts}))`,
      lastErrorCode: errorCode.slice(0, 100),
      lockedAt: null,
    })
    .where(eq(notificationOutbox.id, id));
}
