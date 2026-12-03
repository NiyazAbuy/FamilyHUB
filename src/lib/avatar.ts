// Which profile photos the app shows in avatars.
//
// Telegram photos come from the OIDC `picture` claim (users.photo_url). They
// are loaded through the Next.js image optimizer (`/_next/image`), so pages
// stay same-origin (CSP `img-src 'self'`) and browsers never contact Telegram
// directly. `images.remotePatterns` in next.config.ts must list the same
// hosts; a unit test keeps the two lists equal.

export type PhotoHostPattern = {
  protocol: "https";
  hostname: string;
  pathname: string;
};

export const TELEGRAM_PHOTO_PATTERNS: readonly PhotoHostPattern[] = [
  { protocol: "https", hostname: "t.me", pathname: "/i/userpic/**" },
  { protocol: "https", hostname: "**.telesco.pe", pathname: "/**" },
  { protocol: "https", hostname: "**.cdn-telegram.org", pathname: "/**" },
];

// Inline raster or SVG images, used by generated avatars (development seed
// data). An SVG inside <img> cannot run scripts.
const INLINE_IMAGE = /^data:image\/(png|jpeg|webp|svg\+xml)[;,]/;

export type AvatarSource = { kind: "remote" | "inline"; src: string };

// `**.example.com` matches any subdomain (not the bare domain), like Next.js.
function hostMatches(pattern: string, hostname: string): boolean {
  if (pattern.startsWith("**.")) return hostname.endsWith(`.${pattern.slice(3)}`);
  return hostname === pattern;
}

function pathMatches(pattern: string, pathname: string): boolean {
  if (pattern.endsWith("/**")) {
    const base = pattern.slice(0, -3);
    return pathname.startsWith(`${base}/`);
  }
  return pathname === pattern;
}

// Returns how to display a stored photo URL, or null to show initials.
export function avatarSource(photoUrl: string | null | undefined): AvatarSource | null {
  if (!photoUrl) return null;
  if (INLINE_IMAGE.test(photoUrl)) return { kind: "inline", src: photoUrl };

  let url: URL;
  try {
    url = new URL(photoUrl);
  } catch {
    return null;
  }
  if (url.username || url.password || url.port) return null;
  const allowed = TELEGRAM_PHOTO_PATTERNS.some(
    (pattern) =>
      url.protocol === `${pattern.protocol}:` &&
      hostMatches(pattern.hostname, url.hostname) &&
      pathMatches(pattern.pathname, url.pathname),
  );
  return allowed ? { kind: "remote", src: url.href } : null;
}
