// Cookie names and lifetimes shared by the proxy (Node runtime) and server code.
// Values here are not secrets.

export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
// The database expiry is pushed forward at most once per this interval.
export const SESSION_EXTEND_INTERVAL_SECONDS = 24 * 60 * 60;

export const ACTIVE_FAMILY_COOKIE = "fh_family";
export const LOGIN_FLOW_COOKIE = "fh_login_flow";

// `__Host-` requires Secure, path=/ and no Domain: it cannot be set or
// overwritten by subdomains. Used whenever the app is served over HTTPS.
export function sessionCookieName(secure: boolean): string {
  return secure ? "__Host-fh_session" : "fh_session";
}

export function baseCookieOptions(secure: boolean) {
  return { httpOnly: true, secure, sameSite: "lax" as const, path: "/" };
}
