const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isStateChangingMethod(method: string): boolean {
  return !SAFE_METHODS.has(method.toUpperCase());
}

// CSRF defense in addition to SameSite=Lax cookies: a state-changing request
// must carry an Origin header equal to the application's own origin. Browsers
// always send Origin on cross-origin and same-origin POST/PATCH/DELETE fetches.
export function hasTrustedOrigin(request: Request, appUrl: string): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(appUrl).origin;
  } catch {
    // Malformed Origin header: treat as untrusted.
    return false;
  }
}
