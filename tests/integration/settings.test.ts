import { describe, expect, it } from "vitest";

import {
  changeSettings,
  getSettings,
  updateSettingsSchema,
} from "@/server/services/settings.service";

import { createTestUser, setupTestDatabase } from "./setup-db";

const { db } = setupTestDatabase();

describe("settings service", () => {
  it("defaults to the system theme and persists a change", async () => {
    const user = await createTestUser(db);
    expect((await getSettings(db, user.id)).theme).toBe("SYSTEM");

    expect((await changeSettings(db, user.id, { theme: "DARK" })).theme).toBe("DARK");
    expect((await getSettings(db, user.id)).theme).toBe("DARK");
  });

  it("changes only the given user's settings", async () => {
    const alice = await createTestUser(db, "alice");
    const bob = await createTestUser(db, "bob");
    await changeSettings(db, alice.id, { theme: "LIGHT" });
    expect((await getSettings(db, bob.id)).theme).toBe("SYSTEM");
  });

  it("rejects unknown themes and fields", () => {
    expect(updateSettingsSchema.safeParse({ theme: "BLUE" }).success).toBe(false);
    expect(updateSettingsSchema.safeParse({}).success).toBe(false);
    expect(updateSettingsSchema.safeParse({ theme: "DARK", userId: "x" }).success).toBe(false);
  });
});
