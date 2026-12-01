import { afterEach, describe, expect, it, vi } from "vitest";

import { hasTrustedOrigin, isStateChangingMethod } from "@/lib/csrf";
import { sanitizeReturnPath } from "@/lib/return-path";
import { openLoginFlow, sealLoginFlow, type LoginFlowState } from "@/server/auth/login-flow";
import { generateToken, hashToken, pkceChallenge } from "@/server/auth/tokens";

const SECRET = "s".repeat(32);
const flow: LoginFlowState = {
  state: "a".repeat(43),
  nonce: "b".repeat(43),
  codeVerifier: "c".repeat(64),
  returnTo: "/family",
};

describe("tokens", () => {
  it("generates 256-bit URL-safe random tokens", () => {
    const token = generateToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateToken()).not.toBe(token);
  });

  it("hashes deterministically with SHA-256", () => {
    expect(hashToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("computes the RFC 7636 S256 challenge", () => {
    // Test vector from RFC 7636, Appendix B.
    expect(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });
});

describe("login flow cookie", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("round-trips the flow state", async () => {
    const sealed = await sealLoginFlow(flow, SECRET);
    expect(sealed).not.toContain(flow.codeVerifier);
    expect(await openLoginFlow(sealed, SECRET)).toEqual(flow);
  });

  it("rejects a tampered value", async () => {
    const sealed = await sealLoginFlow(flow, SECRET);
    const tampered = `${sealed.slice(0, -4)}AAAA`;
    expect(await openLoginFlow(tampered, SECRET)).toBeNull();
  });

  it("rejects a value sealed with another secret", async () => {
    const sealed = await sealLoginFlow(flow, "x".repeat(32));
    expect(await openLoginFlow(sealed, SECRET)).toBeNull();
  });

  it("expires after 10 minutes", async () => {
    vi.useFakeTimers();
    const sealed = await sealLoginFlow(flow, SECRET);
    vi.advanceTimersByTime(11 * 60 * 1000);
    expect(await openLoginFlow(sealed, SECRET)).toBeNull();
  });

  it("returns null for a missing cookie", async () => {
    expect(await openLoginFlow(undefined, SECRET)).toBeNull();
  });
});

describe("CSRF origin check", () => {
  const appUrl = "https://family.example.com";
  const post = (origin?: string) =>
    new Request("https://family.example.com/api/v1/families", {
      method: "POST",
      headers: origin ? { origin } : {},
    });

  it("treats only GET, HEAD, and OPTIONS as safe", () => {
    expect(isStateChangingMethod("GET")).toBe(false);
    expect(isStateChangingMethod("head")).toBe(false);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect(isStateChangingMethod(method)).toBe(true);
    }
  });

  it("accepts the application's own origin", () => {
    expect(hasTrustedOrigin(post("https://family.example.com"), appUrl)).toBe(true);
  });

  it("rejects missing, foreign, and look-alike origins", () => {
    expect(hasTrustedOrigin(post(), appUrl)).toBe(false);
    expect(hasTrustedOrigin(post("https://evil.example"), appUrl)).toBe(false);
    expect(hasTrustedOrigin(post("https://family.example.com.evil.example"), appUrl)).toBe(false);
    expect(hasTrustedOrigin(post("http://family.example.com"), appUrl)).toBe(false);
    expect(hasTrustedOrigin(post("null"), appUrl)).toBe(false);
  });
});

describe("sanitizeReturnPath", () => {
  it("keeps same-origin relative paths", () => {
    expect(sanitizeReturnPath("/family")).toBe("/family");
    expect(sanitizeReturnPath("/invite/abc?x=1")).toBe("/invite/abc?x=1");
  });

  it("rejects open-redirect attempts", () => {
    for (const value of [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "javascript:alert(1)",
      "family",
      "/ok\nSet-Cookie: x",
      "",
      null,
    ]) {
      expect(sanitizeReturnPath(value)).toBe("/");
    }
  });
});
