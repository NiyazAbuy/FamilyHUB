import { describe, expect, it } from "vitest";

import { EnvValidationError, parseServerEnv } from "@/server/env";

const DATABASE_URL = "postgres://familyhub_app:pw@127.0.0.1:5433/familyhub";

describe("parseServerEnv", () => {
  it("applies defaults when optional variables are missing", () => {
    const env = parseServerEnv({ DATABASE_URL });

    expect(env).toEqual({
      NODE_ENV: "development",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      LOG_LEVEL: "info",
      DATABASE_URL,
    });
  });

  it("accepts valid values", () => {
    const env = parseServerEnv({
      NODE_ENV: "production",
      NEXT_PUBLIC_APP_URL: "https://family.example.com",
      LOG_LEVEL: "warn",
      DATABASE_URL: "postgresql://app:pw@db:5432/familyhub",
    });

    expect(env.NODE_ENV).toBe("production");
    expect(env.NEXT_PUBLIC_APP_URL).toBe("https://family.example.com");
    expect(env.LOG_LEVEL).toBe("warn");
  });

  it("requires DATABASE_URL", () => {
    expect(() => parseServerEnv({})).toThrow(EnvValidationError);
  });

  it("rejects a non-PostgreSQL DATABASE_URL", () => {
    expect(() => parseServerEnv({ DATABASE_URL: "mysql://u:p@host/db" })).toThrow(
      EnvValidationError,
    );
  });

  it("rejects invalid values and reports only variable names", () => {
    const secretLikeValue = "not-a-url-secret-123";

    let caught: unknown;
    try {
      parseServerEnv({
        NEXT_PUBLIC_APP_URL: secretLikeValue,
        LOG_LEVEL: "verbose",
        DATABASE_URL: secretLikeValue,
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(EnvValidationError);
    const envError = caught as EnvValidationError;
    expect(envError.invalidKeys.sort()).toEqual([
      "DATABASE_URL",
      "LOG_LEVEL",
      "NEXT_PUBLIC_APP_URL",
    ]);
    expect(envError.message).not.toContain(secretLikeValue);
  });
});
