import { expect, test } from "@playwright/test";

test("GET /api/v1/health reports the database as reachable", async ({ request }) => {
  const response = await request.get("/api/v1/health");

  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");

  const body = await response.json();
  expect(body).toMatchObject({
    success: true,
    data: { status: "ok", checks: { database: "ok" } },
    meta: {},
  });
  expect(Number.isNaN(Date.parse(body.data.timestamp))).toBe(false);
});

test("health is not prerendered: timestamp changes between requests", async ({ request }) => {
  const first = await (await request.get("/api/v1/health")).json();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const second = await (await request.get("/api/v1/health")).json();

  expect(second.data.timestamp).not.toBe(first.data.timestamp);
});

test("API responses carry a server-generated request ID", async ({ request }) => {
  const forged = "11111111-1111-4111-8111-111111111111";
  const response = await request.get("/api/v1/health", { headers: { "x-request-id": forged } });

  const requestId = response.headers()["x-request-id"];
  expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
  expect(requestId).not.toBe(forged);
});
