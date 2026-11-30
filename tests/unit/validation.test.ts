import { describe, expect, it } from "vitest";
import { z } from "zod";

import { AppError } from "@/lib/errors/app-error";
import {
  currencySchema,
  parseJsonBody,
  parseRouteParams,
  parseSearchParams,
  timezoneSchema,
  uuidSchema,
} from "@/lib/validation/http";

const schema = z.object({ name: z.string().min(1) });

function jsonRequest(body: string, contentType = "application/json") {
  return new Request("http://localhost/api", {
    method: "POST",
    headers: { "content-type": contentType },
    body,
  });
}

async function captureError(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error("Expected an AppError");
}

describe("parseJsonBody", () => {
  it("returns parsed data for a valid body", async () => {
    expect(await parseJsonBody(jsonRequest('{"name":"Семья"}'), schema)).toEqual({ name: "Семья" });
  });

  it("rejects malformed JSON", async () => {
    const error = await captureError(parseJsonBody(jsonRequest("{oops"), schema));
    expect(error.code).toBe("VALIDATION_ERROR");
    expect(error.details).toEqual([{ path: "", code: "invalid_json" }]);
  });

  it("rejects a non-JSON content type", async () => {
    const error = await captureError(parseJsonBody(jsonRequest("name=x", "text/plain"), schema));
    expect(error.details).toEqual([{ path: "", code: "invalid_content_type" }]);
  });

  it("rejects data that does not match the schema", async () => {
    const error = await captureError(parseJsonBody(jsonRequest('{"name":""}'), schema));
    expect(error.status).toBe(400);
    expect(error.details).toEqual([{ path: "name", code: "too_small" }]);
  });
});

describe("parseSearchParams and parseRouteParams", () => {
  it("parses query strings", () => {
    const request = new Request(
      "http://localhost/api?familyId=0b9f7c2e-1f4d-4c3a-9a51-2d0c6e8b7a11",
    );
    expect(parseSearchParams(request, z.object({ familyId: uuidSchema }))).toEqual({
      familyId: "0b9f7c2e-1f4d-4c3a-9a51-2d0c6e8b7a11",
    });
  });

  it("rejects an invalid UUID route param", async () => {
    const error = await captureError(
      parseRouteParams(
        Promise.resolve({ familyId: "1 OR 1=1" }),
        z.object({ familyId: uuidSchema }),
      ),
    );
    expect(error.details).toEqual([{ path: "familyId", code: "invalid_format" }]);
  });
});

describe("shared schemas", () => {
  it("validates IANA time zones", () => {
    expect(timezoneSchema.safeParse("Europe/Moscow").success).toBe(true);
    expect(timezoneSchema.safeParse("Mars/Olympus").success).toBe(false);
  });

  it("validates ISO currency codes", () => {
    expect(currencySchema.safeParse("RUB").success).toBe(true);
    expect(currencySchema.safeParse("rub").success).toBe(false);
  });
});
