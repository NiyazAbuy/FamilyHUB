import { describe, expect, it } from "vitest";

import { EnvValidationError, parseServerEnv } from "@/server/env";

const DATABASE_URL = "postgres://familyhub_app:pw@127.0.0.1:5433/familyhub";
const AUTH_SECRET = "a".repeat(32);
const base = { DATABASE_URL, AUTH_SECRET };

function invalidKeys(source: Record<string, string>): string[] {
  try {
    parseServerEnv(source);
  } catch (error) {
    if (error instanceof EnvValidationError) return error.invalidKeys.sort();
    throw error;
  }
  return [];
}

describe("parseServerEnv", () => {
  it("applies defaults when optional variables are missing", () => {
    expect(parseServerEnv(base)).toEqual({
      NODE_ENV: "development",
      APP_ENV: "development",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      LOG_LEVEL: "info",
      DATABASE_URL,
      AUTH_SECRET,
      ENABLE_DEV_LOGIN: false,
      OPEN_FOOD_FACTS_ENABLED: true,
    });
  });

  it("accepts a full production configuration", () => {
    const env = parseServerEnv({
      ...base,
      NODE_ENV: "production",
      APP_ENV: "production",
      NEXT_PUBLIC_APP_URL: "https://family.example.com",
      LOG_LEVEL: "warn",
      TELEGRAM_OIDC_CLIENT_ID: "123456789",
      TELEGRAM_OIDC_CLIENT_SECRET: "secret",
    });

    expect(env.APP_ENV).toBe("production");
    expect(env.TELEGRAM_OIDC_CLIENT_ID).toBe("123456789");
    expect(env.ENABLE_DEV_LOGIN).toBe(false);
  });

  it("requires DATABASE_URL and AUTH_SECRET", () => {
    expect(invalidKeys({})).toEqual(["AUTH_SECRET", "DATABASE_URL"]);
  });

  it("rejects a short AUTH_SECRET", () => {
    expect(invalidKeys({ ...base, AUTH_SECRET: "short" })).toEqual(["AUTH_SECRET"]);
  });

  it("rejects a non-PostgreSQL DATABASE_URL", () => {
    expect(invalidKeys({ ...base, DATABASE_URL: "mysql://u:p@host/db" })).toEqual(["DATABASE_URL"]);
  });

  it("refuses development login in production", () => {
    expect(invalidKeys({ ...base, APP_ENV: "production", ENABLE_DEV_LOGIN: "true" })).toEqual([
      "ENABLE_DEV_LOGIN",
    ]);
    expect(
      parseServerEnv({ ...base, APP_ENV: "test", ENABLE_DEV_LOGIN: "true" }).ENABLE_DEV_LOGIN,
    ).toBe(true);
  });

  it("treats empty optional values as unset", () => {
    const env = parseServerEnv({
      ...base,
      TELEGRAM_OIDC_CLIENT_ID: "",
      TELEGRAM_OIDC_CLIENT_SECRET: "",
      ENABLE_DEV_LOGIN: "",
    });
    expect(env.TELEGRAM_OIDC_CLIENT_ID).toBeUndefined();
    expect(env.ENABLE_DEV_LOGIN).toBe(false);
  });

  it("requires the Telegram client ID and secret together", () => {
    expect(invalidKeys({ ...base, TELEGRAM_OIDC_CLIENT_ID: "123" })).toEqual([
      "TELEGRAM_OIDC_CLIENT_SECRET",
    ]);
  });

  it("reports only variable names, never values", () => {
    const secretLikeValue = "not-a-url-secret-123";
    let caught: unknown;
    try {
      parseServerEnv({ ...base, DATABASE_URL: secretLikeValue, LOG_LEVEL: "verbose" });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(EnvValidationError);
    expect((caught as Error).message).not.toContain(secretLikeValue);
  });
});
