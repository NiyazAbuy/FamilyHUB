import { getTranslations } from "next-intl/server";

import { defaultLocale } from "@/i18n/config";

// Self-contained "no connection" page. The service worker (public/sw.js)
// caches it on install and shows it when a navigation fails offline; it has
// no external CSS or JS because those would not be cached. Colors are the
// sRGB values of the background, foreground and muted-foreground tokens.
export async function GET() {
  const t = await getTranslations({ locale: defaultLocale, namespace: "Offline" });
  const html = `<!doctype html>
<html lang="${defaultLocale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(t("title"))}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    font-family: system-ui, sans-serif; background: #f9f6f2; color: #1f2226; }
  main { max-width: 22rem; padding: 1.5rem; text-align: center; }
  h1 { font-size: 1.25rem; font-weight: 600; margin: 0 0 .5rem; }
  p { margin: 0 0 1.25rem; line-height: 1.5; color: #585b61; }
  button { min-height: 44px; padding: 0 1.25rem; border: 0; border-radius: .6rem;
    background: #3f6b4e; color: #fff; font: inherit; font-weight: 500; cursor: pointer; }
  @media (prefers-color-scheme: dark) {
    body { background: #161614; color: #eae8e3; } p { color: #a7a49f; }
  }
</style>
</head>
<body>
<main>
<h1>${escapeHtml(t("title"))}</h1>
<p>${escapeHtml(t("description"))}</p>
<button type="button" onclick="location.reload()">${escapeHtml(t("retry"))}</button>
</main>
</body>
</html>`;
  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" },
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
