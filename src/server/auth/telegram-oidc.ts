import "server-only";

import { createRemoteJWKSet, errors as joseErrors, jwtVerify, type JWTVerifyGetKey } from "jose";
import { z } from "zod";

import { generateToken, pkceChallenge } from "./tokens";

// Telegram Login (OIDC). Values from https://oauth.telegram.org/.well-known/openid-configuration
// and https://core.telegram.org/bots/telegram-login.
export const TELEGRAM_ISSUER = "https://oauth.telegram.org";
const AUTHORIZATION_ENDPOINT = `${TELEGRAM_ISSUER}/auth`;
const TOKEN_ENDPOINT = `${TELEGRAM_ISSUER}/token`;
const JWKS_URI = `${TELEGRAM_ISSUER}/.well-known/jwks.json`;
// `profile` provides the Telegram user ID (`id`), name, username, and photo.
const SCOPES = "openid profile";
const ALLOWED_ALGORITHMS = ["RS256"];
const CLOCK_TOLERANCE_SECONDS = 60;

export type TelegramOidcConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

export type TelegramOidcDeps = {
  fetch: typeof fetch;
  jwks: JWTVerifyGetKey;
};

let remoteJwks: JWTVerifyGetKey | undefined;

export function defaultTelegramOidcDeps(): TelegramOidcDeps {
  // Cached JWKS with automatic refresh on unknown `kid` (key rotation).
  remoteJwks ??= createRemoteJWKSet(new URL(JWKS_URI));
  return { fetch: globalThis.fetch, jwks: remoteJwks };
}

export type TelegramAuthorizationRequest = {
  url: string;
  state: string;
  nonce: string;
  codeVerifier: string;
};

export function buildAuthorizationRequest(
  config: TelegramOidcConfig,
): TelegramAuthorizationRequest {
  const state = generateToken();
  const nonce = generateToken();
  const codeVerifier = generateToken(48); // 64 base64url chars (RFC 7636: 43–128)

  const url = new URL(AUTHORIZATION_ENDPOINT);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: SCOPES,
    state,
    nonce,
    code_challenge: pkceChallenge(codeVerifier),
    code_challenge_method: "S256",
  }).toString();

  return { url: url.toString(), state, nonce, codeVerifier };
}

export class TelegramAuthError extends Error {
  constructor(
    readonly reason:
      | "TOKEN_REQUEST_FAILED"
      | "INVALID_TOKEN_RESPONSE"
      | "INVALID_ID_TOKEN"
      | "NONCE_MISMATCH"
      | "INVALID_CLAIMS",
    options?: { cause?: unknown },
  ) {
    super(`Telegram authentication failed: ${reason}`, options);
    this.name = "TelegramAuthError";
  }
}

const tokenResponseSchema = z.object({
  id_token: z.string().min(1),
  token_type: z.string().optional(),
});

// Profile claims are optional and Telegram may send them as null (no last
// name, no username, no photo) or send numbers as strings, so they are read
// leniently; only `sub` is required. A malformed photo URL is dropped, not
// fatal (src/lib/avatar.ts validates photo URLs again before display).
const optionalText = z
  .string()
  .nullish()
  .transform((value) => value || undefined);

const idTokenClaimsSchema = z.object({
  sub: z.union([z.string().min(1), z.number().int().nonnegative().transform(String)]),
  id: z
    .union([z.number(), z.string().regex(/^\d+$/).transform(Number)])
    .pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER))
    .nullish()
    .transform((value) => value ?? undefined),
  name: optionalText,
  given_name: optionalText,
  family_name: optionalText,
  preferred_username: optionalText,
  picture: optionalText.transform((value) => (value && URL.canParse(value) ? value : undefined)),
  nonce: optionalText,
});

export type TelegramIdentity = {
  sub: string;
  telegramUserId: number | null;
  firstName: string | null;
  lastName: string | null;
  username: string | null;
  photoUrl: string | null;
  nonceVerified: boolean;
};

// Exchanges the authorization code (with the PKCE verifier) and validates the
// ID token: signature (JWKS), algorithm, `iss`, `aud`, `exp`, `iat`, and
// `nonce` when Telegram includes it. The caller must already have verified
// `state` against the value stored in the login flow cookie.
export async function exchangeCodeForIdentity(
  config: TelegramOidcConfig,
  input: { code: string; codeVerifier: string; expectedNonce: string },
  deps: TelegramOidcDeps = defaultTelegramOidcDeps(),
): Promise<TelegramIdentity> {
  const basic = Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64");

  let response: Response;
  try {
    response = await deps.fetch(TOKEN_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: input.code,
        redirect_uri: config.redirectUri,
        client_id: config.clientId,
        code_verifier: input.codeVerifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new TelegramAuthError("TOKEN_REQUEST_FAILED", { cause: error });
  }

  if (!response.ok) {
    throw new TelegramAuthError("TOKEN_REQUEST_FAILED", {
      cause: new Error(`Token endpoint responded with HTTP ${response.status}`),
    });
  }

  const tokenResponse = tokenResponseSchema.safeParse(await response.json().catch(() => null));
  if (!tokenResponse.success) throw new TelegramAuthError("INVALID_TOKEN_RESPONSE");

  let payload: unknown;
  try {
    ({ payload } = await jwtVerify(tokenResponse.data.id_token, deps.jwks, {
      issuer: TELEGRAM_ISSUER,
      audience: config.clientId,
      algorithms: ALLOWED_ALGORITHMS,
      requiredClaims: ["sub", "iat", "exp"],
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
    }));
  } catch (error) {
    if (error instanceof joseErrors.JOSEError) {
      throw new TelegramAuthError("INVALID_ID_TOKEN", { cause: error });
    }
    throw error;
  }

  const claims = idTokenClaimsSchema.safeParse(payload);
  if (!claims.success) {
    // Claim names and issue codes only: claim values are personal data.
    const issues = claims.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}:${issue.code}`)
      .join(", ");
    throw new TelegramAuthError("INVALID_CLAIMS", {
      cause: new Error(`ID token claims rejected: ${issues}`),
    });
  }

  // Telegram does not document nonce handling; verify strictly when present.
  const { nonce } = claims.data;
  if (nonce !== undefined && nonce !== input.expectedNonce) {
    throw new TelegramAuthError("NONCE_MISMATCH");
  }

  const { given_name, family_name, name } = claims.data;
  return {
    sub: claims.data.sub,
    telegramUserId: claims.data.id ?? null,
    firstName: given_name ?? name ?? null,
    lastName: family_name ?? null,
    username: claims.data.preferred_username ?? null,
    photoUrl: claims.data.picture ?? null,
    nonceVerified: nonce !== undefined,
  };
}
