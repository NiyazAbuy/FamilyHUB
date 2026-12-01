import "server-only";

import { createHash } from "node:crypto";

import { EncryptJWT, jwtDecrypt } from "jose";
import { z } from "zod";

export const LOGIN_FLOW_TTL_SECONDS = 10 * 60;

const flowStateSchema = z.object({
  state: z.string().min(32),
  nonce: z.string().min(32),
  codeVerifier: z.string().min(43).max(128),
  returnTo: z.string(),
});

export type LoginFlowState = z.infer<typeof flowStateSchema>;

const PURPOSE = "familyhub:login-flow";

function encryptionKey(secret: string): Uint8Array {
  // Derive a dedicated 256-bit key so AUTH_SECRET can serve other purposes later.
  return createHash("sha256").update(`${PURPOSE}:${secret}`).digest();
}

// Encrypted (A256GCM) and integrity-protected: the browser can neither read the
// PKCE verifier nor tamper with state/nonce.
export async function sealLoginFlow(state: LoginFlowState, secret: string): Promise<string> {
  return new EncryptJWT({ ...state })
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuedAt()
    .setExpirationTime(`${LOGIN_FLOW_TTL_SECONDS}s`)
    .setAudience(PURPOSE)
    .encrypt(encryptionKey(secret));
}

// Returns null for missing, expired, tampered, or malformed values.
export async function openLoginFlow(
  sealed: string | undefined,
  secret: string,
): Promise<LoginFlowState | null> {
  if (!sealed) return null;
  try {
    const { payload } = await jwtDecrypt(sealed, encryptionKey(secret), { audience: PURPOSE });
    const parsed = flowStateSchema.safeParse(payload);
    return parsed.success ? parsed.data : null;
  } catch {
    // Any decryption or claim failure means the flow cannot be trusted.
    return null;
  }
}
