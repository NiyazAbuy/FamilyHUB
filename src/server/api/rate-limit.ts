import "server-only";

import { AppError } from "@/lib/errors/app-error";

// Fixed-window rate limiter kept in process memory. The deployment runs one
// `web` instance (docs/DEPLOYMENT.md); with several instances each would
// count separately and a shared store (PostgreSQL) would be needed.
type Window = { count: number; resetAt: number };

const windows = new Map<string, Window>();
let lastSweep = 0;

export type RateLimitRule = {
  // Bucket name, e.g. "auth"; combined with the caller key.
  bucket: string;
  limit: number;
  windowMs: number;
};

function sweep(now: number) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [key, window] of windows) {
    if (window.resetAt <= now) windows.delete(key);
  }
}

// Counts one attempt; throws RATE_LIMITED (429) when the limit is exceeded.
export function enforceRateLimit(rule: RateLimitRule, callerKey: string, now = Date.now()) {
  sweep(now);
  const key = `${rule.bucket}:${callerKey}`;
  const current = windows.get(key);
  if (!current || current.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + rule.windowMs });
    return;
  }
  current.count += 1;
  if (current.count > rule.limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    throw new AppError("RATE_LIMITED", "Too many requests", {
      details: [{ retryAfterSeconds }],
    });
  }
}

// The client address as seen by the reverse proxy. Caddy replaces any
// X-Forwarded-For sent by the client with the real address, so the last
// entry is trustworthy behind it; without a proxy all callers share a key.
export function clientAddress(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const last = forwarded?.split(",").at(-1)?.trim();
  return last || request.headers.get("x-real-ip") || "unknown";
}

export const RATE_LIMITS = {
  // Telegram sign-in start and callback, per client address.
  signIn: { bucket: "sign-in", limit: 30, windowMs: 10 * 60_000 },
  // Accepting invitation tokens, per user (guessing protection).
  invitationAccept: { bucket: "invitation-accept", limit: 20, windowMs: 10 * 60_000 },
  // Creating Telegram link tokens, per user.
  telegramLink: { bucket: "telegram-link", limit: 10, windowMs: 10 * 60_000 },
  // Barcode lookups, per user (each unknown code may reach Open Food Facts).
  barcodeLookup: { bucket: "barcode", limit: 30, windowMs: 60_000 },
  // Wish photo uploads, per user (each one is decoded and re-encoded).
  wishImageUpload: { bucket: "wish-image", limit: 60, windowMs: 10 * 60_000 },
} satisfies Record<string, RateLimitRule>;

// Test helper: forget all counters.
export function resetRateLimits() {
  windows.clear();
}
