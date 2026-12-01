// Renders the app icons (PWA manifest, Apple touch icon, favicon) from one
// SVG source with the Playwright browser: `node scripts/generate-icons.mjs`.
// Output is committed; re-run only when the icon design changes.
import { mkdir, writeFile } from "node:fs/promises";

import { chromium } from "@playwright/test";

// Brand green (--primary in globals.css) with the lucide "house" glyph (ISC).
const GREEN = "#3f6b4e";
const GLYPH = `
  <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/>
  <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>`;

// `radius` rounds the tile (transparent corners); `scale` is the glyph size
// as a share of the tile (maskable icons keep it inside the 80% safe zone).
function svg({ size, radius, scale }) {
  const glyph = size * scale;
  const offset = (size - glyph) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${radius}" fill="${GREEN}"/>
  <svg x="${offset}" y="${offset}" width="${glyph}" height="${glyph}" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${GLYPH}
  </svg>
</svg>`;
}

const outputs = [
  { file: "public/icons/icon-192.png", size: 192, radius: 40, scale: 0.56 },
  { file: "public/icons/icon-512.png", size: 512, radius: 108, scale: 0.56 },
  { file: "public/icons/icon-maskable-512.png", size: 512, radius: 0, scale: 0.46 },
  { file: "src/app/apple-icon.png", size: 180, radius: 0, scale: 0.52 },
];

await mkdir("public/icons", { recursive: true });
await writeFile("src/app/icon.svg", svg({ size: 64, radius: 14, scale: 0.62 }) + "\n");

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const { file, size, radius, scale } of outputs) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${svg({ size, radius, scale })}</body></html>`,
  );
  await page.locator("svg").first().screenshot({ path: file, omitBackground: true });
  console.log(`wrote ${file}`);
}
await browser.close();
