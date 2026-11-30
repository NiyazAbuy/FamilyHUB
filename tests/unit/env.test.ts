import { describe, expect, it } from "vitest";

import { EnvValidationError, parseServerEnv } from "@/server/env";

describe("parseServerEnv", () => {
  it("applies defaults when optional variables are missing", () => {
    const env = parseServerEnv({});

    expect(env).toEqual({
      NODE_ENV: "development",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      LOG_LEVEL: "info",
    });
  });

  it("accepts valid values", () => {
    const env = parseServerEnv({
      NODE_ENV: "production",
      NEXT_PUBLIC_APP_URL: "https://family.example.com",
      LOG_LEVEL: "warn",
    });

    expect(env.NODE_ENV).toBe("production");
    expect(env.NEXT_PUBLIC_APP_URL).toBe("https://family.example.com");
    expect(env.LOG_LEVEL).toBe("warn");
  });

  it("rejects invalid values and reports only variable names", () => {
    const secretLikeValue = "not-a-url-secret-123";

    let caught: unknown;
    try {
      parseServerEnv({ NEXT_PUBLIC_APP_URL: secretLikeValue, LOG_LEVEL: "verbose" });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(EnvValidationError);
    const envError = caught as EnvValidationError;
    expect(envError.invalidKeys.sort()).toEqual(["LOG_LEVEL", "NEXT_PUBLIC_APP_URL"]);
    expect(envError.message).not.toContain(secretLikeValue);
  });
});
