import { beforeEach, describe, expect, it } from "vitest";

import { isAppError } from "@/lib/errors/app-error";
import { clientAddress, enforceRateLimit, resetRateLimits } from "@/server/api/rate-limit";

const rule = { bucket: "test", limit: 3, windowMs: 60_000 };

describe("rate limiting", () => {
  beforeEach(() => resetRateLimits());

  it("allows the limit and rejects the next attempt with a retry delay", () => {
    for (let i = 0; i < 3; i++) enforceRateLimit(rule, "a", 1_000);
    try {
      enforceRateLimit(rule, "a", 31_000);
      expect.unreachable();
    } catch (error) {
      expect(isAppError(error) && error.code).toBe("RATE_LIMITED");
      expect(isAppError(error) && error.details).toEqual([{ retryAfterSeconds: 30 }]);
    }
  });

  it("counts callers separately and resets after the window", () => {
    for (let i = 0; i < 3; i++) enforceRateLimit(rule, "a", 0);
    expect(() => enforceRateLimit(rule, "b", 0)).not.toThrow();
    expect(() => enforceRateLimit(rule, "a", 60_000)).not.toThrow();
  });

  it("uses the address appended by the reverse proxy", () => {
    const request = new Request("http://x/", {
      headers: { "x-forwarded-for": "6.6.6.6, 10.0.0.5" },
    });
    expect(clientAddress(request)).toBe("10.0.0.5");
    expect(clientAddress(new Request("http://x/"))).toBe("unknown");
  });
});
