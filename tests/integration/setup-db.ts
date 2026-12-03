import { afterAll, beforeEach } from "vitest";

import type { Database } from "@/server/db/client";
import { updateUserSettings, upsertUserFromTelegram } from "@/server/repositories/users.repository";

import { createOwnerClient, createTestDatabase, truncateAllTables } from "./db";

// Registers per-file database lifecycle hooks and returns accessors.
export function setupTestDatabase() {
  const app = createTestDatabase();
  const owner = createOwnerClient();

  beforeEach(async () => {
    await truncateAllTables(owner);
  });

  afterAll(async () => {
    await app.client.end();
    await owner.end();
  });

  return { db: app.db as Database, appClient: app.client, owner };
}

let counter = 0;

// Quiet hours and the morning summary depend on the clock, so test users start
// without them; tests of those features turn them on.
export async function createTestUser(db: Database, name = "user") {
  counter += 1;
  const user = await upsertUserFromTelegram(db, {
    telegramSub: `test-sub-${name}-${counter}-${Date.now()}`,
    firstName: name,
  });
  await updateUserSettings(db, user.id, { quietHoursEnabled: false, digestEnabled: false });
  return user;
}
