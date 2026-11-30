import { describe, expect, it, vi } from "vitest";

// `connection()` requires a Next.js request scope; in unit tests it is a no-op.
vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));

import { GET } from "@/app/api/v1/health/route";

import packageJson from "../../package.json";

describe("GET /api/v1/health", () => {
  it("returns ok status, app version, and an ISO timestamp", async () => {
    const before = Date.now();
    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.success).toBe(true);
    expect(body.data.status).toBe("ok");
    expect(body.data.version).toBe(packageJson.version);
    expect(Date.parse(body.data.timestamp)).toBeGreaterThanOrEqual(before - 1000);
  });
});
