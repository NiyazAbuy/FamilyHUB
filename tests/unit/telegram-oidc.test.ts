import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  buildAuthorizationRequest,
  exchangeCodeForIdentity,
  TELEGRAM_ISSUER,
  TelegramAuthError,
  type TelegramOidcDeps,
} from "@/server/auth/telegram-oidc";
import { pkceChallenge } from "@/server/auth/tokens";

const config = {
  clientId: "123456789",
  clientSecret: "test-client-secret",
  redirectUri: "http://localhost:3000/api/v1/auth/telegram/callback",
};

type KeyPair = Awaited<ReturnType<typeof generateKeyPair>>;
let trustedKey: KeyPair;
let untrustedKey: KeyPair;
let jwks: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  trustedKey = await generateKeyPair("RS256");
  untrustedKey = await generateKeyPair("RS256");
  const publicJwk: JWK = { ...(await exportJWK(trustedKey.publicKey)), kid: "k1", alg: "RS256" };
  jwks = createLocalJWKSet({ keys: [publicJwk] });
});

async function signIdToken(
  claims: Record<string, unknown>,
  options: { key?: KeyPair; issuer?: string; audience?: string; expiresIn?: string } = {},
) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(options.issuer ?? TELEGRAM_ISSUER)
    .setAudience(options.audience ?? config.clientId)
    .setSubject("1234123412341234123")
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? "1h")
    .sign((options.key ?? trustedKey).privateKey);
}

function depsReturning(body: unknown, status = 200) {
  const fetchMock = vi.fn(async () => Response.json(body, { status }));
  const deps: TelegramOidcDeps = { fetch: fetchMock as unknown as typeof fetch, jwks };
  return { deps, fetchMock };
}

const input = { code: "auth-code", codeVerifier: "v".repeat(64), expectedNonce: "n".repeat(43) };

describe("buildAuthorizationRequest", () => {
  it("builds a code flow URL with state, nonce, and an S256 PKCE challenge", () => {
    const request = buildAuthorizationRequest(config);
    const url = new URL(request.url);

    expect(url.origin + url.pathname).toBe("https://oauth.telegram.org/auth");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: "code",
      scope: "openid profile",
      state: request.state,
      nonce: request.nonce,
      code_challenge: pkceChallenge(request.codeVerifier),
      code_challenge_method: "S256",
    });
    expect(request.codeVerifier.length).toBeGreaterThanOrEqual(43);
  });

  it("generates unique values per request", () => {
    const a = buildAuthorizationRequest(config);
    const b = buildAuthorizationRequest(config);
    expect(a.state).not.toBe(b.state);
    expect(a.nonce).not.toBe(b.nonce);
    expect(a.codeVerifier).not.toBe(b.codeVerifier);
  });
});

describe("exchangeCodeForIdentity", () => {
  it("returns the identity for a valid token and sends a correct token request", async () => {
    const idToken = await signIdToken({
      id: 987654321,
      name: "Anna Petrova",
      given_name: "Anna",
      family_name: "Petrova",
      preferred_username: "anna",
      picture: "https://t.me/i/userpic/anna.jpg",
      nonce: input.expectedNonce,
    });
    const { deps, fetchMock } = depsReturning({ id_token: idToken, token_type: "Bearer" });

    const identity = await exchangeCodeForIdentity(config, input, deps);

    expect(identity).toEqual({
      sub: "1234123412341234123",
      telegramUserId: 987654321,
      firstName: "Anna",
      lastName: "Petrova",
      username: "anna",
      photoUrl: "https://t.me/i/userpic/anna.jpg",
      nonceVerified: true,
    });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://oauth.telegram.org/token");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from("123456789:test-client-secret").toString("base64")}`,
    );
    const body = new URLSearchParams(init.body as URLSearchParams);
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code")).toBe("auth-code");
    expect(body.get("code_verifier")).toBe(input.codeVerifier);
    expect(body.get("redirect_uri")).toBe(config.redirectUri);
  });

  it("accepts a token without a nonce claim (relies on state + PKCE)", async () => {
    const { deps } = depsReturning({ id_token: await signIdToken({ id: 1 }) });
    const identity = await exchangeCodeForIdentity(config, input, deps);
    expect(identity.nonceVerified).toBe(false);
  });

  it("accepts null or missing profile claims and a numeric string id", async () => {
    const idToken = await signIdToken({
      id: "987654321",
      name: "Anna",
      given_name: "Anna",
      family_name: null,
      preferred_username: null,
      picture: null,
      phone_number: "71234567890",
      phone_number_verified: true,
    });
    const { deps } = depsReturning({ id_token: idToken });

    const identity = await exchangeCodeForIdentity(config, input, deps);

    expect(identity).toEqual({
      sub: "1234123412341234123",
      telegramUserId: 987654321,
      firstName: "Anna",
      lastName: null,
      username: null,
      photoUrl: null,
      nonceVerified: false,
    });
  });

  it("drops a malformed photo URL instead of failing the sign-in", async () => {
    const { deps } = depsReturning({ id_token: await signIdToken({ id: 5, picture: "" }) });
    const identity = await exchangeCodeForIdentity(config, input, deps);
    expect(identity.photoUrl).toBeNull();
  });

  it("names the rejected claims (not their values) in the error cause", async () => {
    const { deps } = depsReturning({ id_token: await signIdToken({ id: "not-a-number" }) });
    const error = await exchangeCodeForIdentity(config, input, deps).catch((e: unknown) => e);
    expect(error).toMatchObject({ reason: "INVALID_CLAIMS" });
    const cause = (error as TelegramAuthError).cause as Error;
    expect(cause.message).toContain("id:");
    expect(cause.message).not.toContain("not-a-number");
  });

  const rejectCases: Array<[string, () => Promise<string>, TelegramAuthError["reason"]]> = [
    ["a nonce mismatch", () => signIdToken({ nonce: "other-nonce" }), "NONCE_MISMATCH"],
    [
      "a wrong issuer",
      () => signIdToken({}, { issuer: "https://evil.example" }),
      "INVALID_ID_TOKEN",
    ],
    ["a wrong audience", () => signIdToken({}, { audience: "999" }), "INVALID_ID_TOKEN"],
    ["an expired token", () => signIdToken({}, { expiresIn: "-5m" }), "INVALID_ID_TOKEN"],
    [
      "a signature from an unknown key",
      () => signIdToken({}, { key: untrustedKey }),
      "INVALID_ID_TOKEN",
    ],
    ["a malformed id claim", () => signIdToken({ id: "not-a-number" }), "INVALID_CLAIMS"],
  ];

  it.each(rejectCases)("rejects %s", async (_name, makeToken, reason) => {
    const { deps } = depsReturning({ id_token: await makeToken() });
    await expect(exchangeCodeForIdentity(config, input, deps)).rejects.toMatchObject({ reason });
  });

  it("rejects an unsigned (alg: none) token", async () => {
    const header = Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(
      JSON.stringify({
        iss: TELEGRAM_ISSUER,
        aud: config.clientId,
        sub: "x",
        iat: now,
        exp: now + 60,
      }),
    ).toString("base64url");
    const { deps } = depsReturning({ id_token: `${header}.${payload}.` });

    await expect(exchangeCodeForIdentity(config, input, deps)).rejects.toMatchObject({
      reason: "INVALID_ID_TOKEN",
    });
  });

  it("fails when the token endpoint returns an error", async () => {
    const { deps } = depsReturning({ error: "invalid_grant" }, 400);
    await expect(exchangeCodeForIdentity(config, input, deps)).rejects.toMatchObject({
      reason: "TOKEN_REQUEST_FAILED",
    });
  });

  it("fails when the response has no id_token", async () => {
    const { deps } = depsReturning({ access_token: "x" });
    await expect(exchangeCodeForIdentity(config, input, deps)).rejects.toMatchObject({
      reason: "INVALID_TOKEN_RESPONSE",
    });
  });

  it("fails on network errors", async () => {
    const deps: TelegramOidcDeps = {
      fetch: vi.fn(async () => {
        throw new TypeError("fetch failed");
      }) as unknown as typeof fetch,
      jwks,
    };
    await expect(exchangeCodeForIdentity(config, input, deps)).rejects.toBeInstanceOf(
      TelegramAuthError,
    );
  });
});
