import pino from "pino";
import { beforeEach, describe, expect, it, vi } from "vitest";

// `connection()` requires a Next.js request scope; in unit tests it is a no-op.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: vi.fn(async () => undefined),
}));
vi.mock("@/server/logger", () => ({ getLogger: () => pino({ level: "silent" }) }));
vi.mock("@/server/db/client", () => ({ pingDatabase: vi.fn() }));

import { GET } from "@/app/api/v1/health/route";
import { pingDatabase } from "@/server/db/client";

import packageJson from "../../package.json";

const REQUEST_ID = "0b9f7c2e-1f4d-4c3a-9a51-2d0c6e8b7a11";

function callHealth() {
  const request = new Request("http://localhost/api/v1/health", {
    headers: { "x-request-id": REQUEST_ID },
  });
  return GET(request, { params: Promise.resolve({}) });
}

describe("GET /api/v1/health", () => {
  beforeEach(() => {
    vi.mocked(pingDatabase).mockReset();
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
});
