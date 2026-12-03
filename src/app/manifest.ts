import type { MetadataRoute } from "next";
import { getTranslations } from "next-intl/server";

import { defaultLocale } from "@/i18n/config";

// Web app manifest: lets the PWA be installed to the home screen.
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const t = await getTranslations({ locale: defaultLocale, namespace: "Metadata" });
  const tShortcuts = await getTranslations({
    locale: defaultLocale,
    namespace: "QuickAdd.shortcuts",
  });
  const shortcutIcon = [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }];

  return {
    id: "/",
    name: t("title"),
    short_name: t("title"),
    description: t("description"),
    lang: defaultLocale,
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    // Light `--background` token; the theme color is the green of the icons.
    background_color: "#f9f6f2",
    theme_color: "#3f6b4e",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    // Long press on the installed icon: straight into the «＋» sheet.
    shortcuts: [
      {
        name: tShortcuts("item"),
        short_name: tShortcuts("itemShort"),
        url: "/shopping?add=item",
        icons: shortcutIcon,
      },
      {
        name: tShortcuts("task"),
        short_name: tShortcuts("taskShort"),
        url: "/plan?add=task",
        icons: shortcutIcon,
      },
    ],
  };
}
