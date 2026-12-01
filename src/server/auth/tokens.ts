import "server-only";

import { createHash, randomBytes } from "node:crypto";

// Cryptographically random URL-safe token (default 32 bytes = 256 bits).
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

// Tokens are high-entropy random values, so an unsalted SHA-256 is sufficient
// for storage; only the hash is ever written to the database.
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

// PKCE S256 code challenge for a code verifier.
export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}
