import pino from "pino";
import { beforeEach, describe, expect, it, vi } from "vitest";

// `connection()` requires a Next.js request scope; in unit tests it is a no-op.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: vi.fn(async () => undefined),
}));
vi.mock("@/server/logger", () => ({ getLogger: () => pino({ level: "silent" }) }));
vi.mock("@/server/db/client", () => ({ pingDatabase: vi.fn(), getDb: vi.fn(() => ({})) }));
vi.mock("@/server/repositories/system.repository", () => ({ readHeartbeats: vi.fn() }));

import { GET } from "@/app/api/v1/health/route";
import { pingDatabase } from "@/server/db/client";
import { readHeartbeats } from "@/server/repositories/system.repository";

import packageJson from "../../package.json";

const REQUEST_ID = "0b9f7c2e-1f4d-4c3a-9a51-2d0c6e8b7a11";

function callHealth(query = "") {
  const request = new Request(`http://localhost/api/v1/health${query}`, {
    headers: { "x-request-id": REQUEST_ID },
  });
  return GET(request, { params: Promise.resolve({}) });
}

describe("GET /api/v1/health", () => {
  beforeEach(() => {
    vi.mocked(pingDatabase).mockReset();
    vi.mocked(readHeartbeats).mockReset();
    vi.mocked(readHeartbeats).mockResolvedValue(new Map());
  });

  it("returns ok with version, timestamp, and database check", async () => {
    vi.mocked(pingDatabase).mockResolvedValue(true);

    const before = Date.now();
    const response = await callHealth();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBe(REQUEST_ID);
    expect(body).toMatchObject({
      success: true,
      data: { status: "ok", version: packageJson.version, checks: { database: "ok" } },
    });
    expect(Date.parse(body.data.timestamp)).toBeGreaterThanOrEqual(before - 1000);
  });

  it("returns 503 without details when the database is unavailable", async () => {
    vi.mocked(pingDatabase).mockResolvedValue(false);

    const response = await callHealth();
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body).toEqual({
      success: false,
      error: { code: "SERVICE_UNAVAILABLE", message: "Database is unavailable", details: [] },
    });
  });

  it("reports background services from their heartbeats", async () => {
    vi.mocked(pingDatabase).mockResolvedValue(true);
    vi.mocked(readHeartbeats).mockResolvedValue(
      new Map([
        ["worker", new Date(Date.now() - 10_000)],
        ["backup", new Date(Date.now() - 30 * 60 * 60_000)],
      ]),
    );

    const body = await (await callHealth()).json();
    expect(body.data.status).toBe("ok");
    expect(body.data.services).toEqual({ worker: "ok", backup: "stale" });
  });

  it("returns 503 in strict mode when a background service is not healthy", async () => {
    vi.mocked(pingDatabase).mockResolvedValue(true);
    vi.mocked(readHeartbeats).mockResolvedValue(new Map([["worker", new Date()]]));

    const response = await callHealth("?strict=1");
    expect(response.status).toBe(503);
    expect((await response.json()).error.details).toEqual([{ worker: "ok", backup: "unknown" }]);

    vi.mocked(readHeartbeats).mockResolvedValue(
      new Map([
        ["worker", new Date()],
        ["backup", new Date()],
      ]),
    );
    expect((await callHealth("?strict=1")).status).toBe(200);
  });
});
