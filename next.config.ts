import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const isDev = process.env.NODE_ENV === "development";

// Content Security Policy. Everything is same-origin: no third-party scripts,
// images, or frames. Inline scripts are needed by Next.js (hydration data)
// and the theme script; React's dev tooling also needs eval in development.
// 'wasm-unsafe-eval' lets the barcode scanner compile its WebAssembly, served
// from /vendor/zxing/ (JavaScript eval stays forbidden).
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    // The camera only for this site (barcode scanner).
    value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()",
  },
];

const nextConfig: NextConfig = {
  // The Docker image runs the self-contained server from .next/standalone
  // (docs/DEPLOYMENT.md); local `next start` and E2E keep the default output.
  output: process.env.NEXT_OUTPUT_STANDALONE === "1" ? "standalone" : undefined,
  // Telegram profile photos are served through the image optimizer
  // (`/_next/image`), so the CSP above stays same-origin. Keep this list equal
  // to TELEGRAM_PHOTO_PATTERNS in src/lib/avatar.ts (checked by a unit test).
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "t.me", pathname: "/i/userpic/**" },
      { protocol: "https", hostname: "**.telesco.pe", pathname: "/**" },
      { protocol: "https", hostname: "**.cdn-telegram.org", pathname: "/**" },
    ],
  },
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        // The service worker must be revalidated on every load so updates
        // reach users quickly.
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
