import { describe, expect, it } from "vitest";

import { apiError, apiSuccess } from "@/lib/api/response";

describe("apiSuccess", () => {
  it("wraps data in the success envelope with empty meta by default", async () => {
    const response = apiSuccess({ id: "1" });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ success: true, data: { id: "1" }, meta: {} });
  });

  it("supports a custom status and meta", async () => {
    const response = apiSuccess([1, 2], { status: 201, meta: { total: 2 } });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ success: true, data: [1, 2], meta: { total: 2 } });
  });
});

describe("apiError", () => {
  it("returns the error envelope with code, message, and details", async () => {
    const response = apiError("VALIDATION_ERROR", "Invalid input", 400, [{ path: "name" }]);

    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      success: false,
      error: { code: "VALIDATION_ERROR", message: "Invalid input", details: [{ path: "name" }] },
    });
  });
});
