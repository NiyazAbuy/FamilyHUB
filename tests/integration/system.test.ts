import { describe, expect, it } from "vitest";

import { readHeartbeats, recordHeartbeat } from "@/server/repositories/system.repository";

import { setupTestDatabase } from "./setup-db";

const { db } = setupTestDatabase();

describe("service heartbeats", () => {
  it("keeps one row per service with the latest beat", async () => {
    await recordHeartbeat(db, "worker", new Date("2030-01-01T10:00:00Z"));
    await recordHeartbeat(db, "worker", new Date("2030-01-01T10:00:15Z"));

    const beats = await readHeartbeats(db);
    expect(beats.get("worker")?.toISOString()).toBe("2030-01-01T10:00:15.000Z");
  });
});
