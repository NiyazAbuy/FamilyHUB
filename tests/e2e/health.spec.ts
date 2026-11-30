import { expect, test } from "@playwright/test";

test("GET /api/v1/health returns the success envelope", async ({ request }) => {
  const response = await request.get("/api/v1/health");

  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");

  const body = await response.json();
  expect(body).toMatchObject({ success: true, data: { status: "ok" }, meta: {} });
  expect(Number.isNaN(Date.parse(body.data.timestamp))).toBe(false);
});

test("health is not prerendered: timestamp changes between requests", async ({ request }) => {
  const first = await (await request.get("/api/v1/health")).json();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const second = await (await request.get("/api/v1/health")).json();

  expect(second.data.timestamp).not.toBe(first.data.timestamp);
});
