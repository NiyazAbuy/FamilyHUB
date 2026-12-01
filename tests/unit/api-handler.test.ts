import pino from "pino";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("@/server/logger", () => ({ getLogger: () => pino({ level: "silent" }) }));
vi.mock("@/server/env", () => ({
  getServerEnv: () => ({ NEXT_PUBLIC_APP_URL: "https://family.example.com" }),
}));

import { apiSuccess } from "@/lib/api/response";
import { AppError } from "@/lib/errors/app-error";
import { parseWithSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";

const VALID_REQUEST_ID = "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f";
const context = { params: Promise.resolve({}) };

function request(headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/v1/test", { headers });
}

describe("withApiHandler", () => {
  it("passes successful responses through and sets the request ID header", async () => {
    const handler = withApiHandler(async () => apiSuccess({ ok: true }));

    const response = await handler(request({ "x-request-id": VALID_REQUEST_ID }), context);

    expect(response.status).toBe(200);
    expect(response.headers.get("x-request-id")).toBe(VALID_REQUEST_ID);
    expect(await response.json()).toEqual({ success: true, data: { ok: true }, meta: {} });
  });

  it("converts AppError into the error envelope with its status", async () => {
    const handler = withApiHandler(async () => {
      throw new AppError("FORBIDDEN", "Not a family member");
    });

    const response = await handler(request(), context);

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      success: false,
      error: { code: "FORBIDDEN", message: "Not a family member", details: [] },
    });
  });

  it("returns validation details without echoing submitted values", async () => {
    const schema = z.object({ name: z.string().min(1), age: z.number() });
    const handler = withApiHandler(async () => {
      parseWithSchema(schema, { name: "", age: "secret-value" });
      return apiSuccess(null);
    });

    const response = await handler(request(), context);
    const text = await response.text();

    expect(response.status).toBe(400);
    expect(text).not.toContain("secret-value");
    expect(JSON.parse(text).error.details).toEqual([
      { path: "name", code: "too_small" },
      { path: "age", code: "invalid_type" },
    ]);
  });

  it("hides unexpected errors behind a generic 500", async () => {
    const handler = withApiHandler(async () => {
      throw new Error("connection string postgres://user:secret@db leaked");
    });

    const response = await handler(request(), context);
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(text).not.toContain("secret");
    expect(JSON.parse(text).error).toEqual({
      code: "INTERNAL_ERROR",
      message: "Internal server error",
      details: [],
    });
  });

  it("rejects state-changing requests without a trusted Origin (CSRF)", async () => {
    const inner = vi.fn(async () => apiSuccess({ changed: true }));
    const handler = withApiHandler(inner);

    for (const origin of [undefined, "https://evil.example"]) {
      const response = await handler(
        new Request("https://family.example.com/api/v1/families", {
          method: "POST",
          headers: origin ? { origin } : {},
        }),
        context,
      );
      expect(response.status).toBe(403);
      expect((await response.json()).error.code).toBe("FORBIDDEN");
    }
    expect(inner).not.toHaveBeenCalled();
  });

  it("allows state-changing requests from the application origin", async () => {
    const handler = withApiHandler(async () => apiSuccess({ changed: true }));
    const response = await handler(
      new Request("https://family.example.com/api/v1/families", {
        method: "POST",
        headers: { origin: "https://family.example.com" },
      }),
      context,
    );
    expect(response.status).toBe(200);
  });

  it("ignores malformed client request IDs and generates a new one", async () => {
    const handler = withApiHandler(async () => apiSuccess(null));

    const response = await handler(request({ "x-request-id": "<script>" }), context);
    const id = response.headers.get("x-request-id");

    expect(id).not.toBe("<script>");
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });
});
