"use client";

import { Compass } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isTelegramInAppBrowser } from "@/lib/in-app-browser";

type TelegramWindow = Window & { TelegramWebviewProxy?: unknown };

// The browser never changes while the page is open: nothing to subscribe to.
const subscribe = () => () => {};

function detect(): boolean {
  return isTelegramInAppBrowser({
    hasWebviewProxy: (window as TelegramWindow).TelegramWebviewProxy !== undefined,
    userAgent: navigator.userAgent,
  });
}

// Shown on sign-in screens opened inside Telegram, where Telegram's own
// sign-in page does not complete on iOS. Renders nothing elsewhere (and on
// the server, so hydration matches).
export function InAppBrowserHint() {
  const t = useTranslations("InAppBrowser");
  const inTelegram = useSyncExternalStore(subscribe, detect, () => false);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");

  if (!inTelegram) return null;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopy("copied");
    } catch {
      // Clipboard can be blocked in in-app browsers: show the link instead.
      setCopy("failed");
    }
  }

  return (
    <section
      aria-labelledby="in-app-browser-title"
      className="flex flex-col gap-3 rounded-xl border border-primary/40 bg-accent/40 p-4 text-sm"
    >
      <div className="flex items-start gap-3">
        <Compass aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="flex flex-col gap-1">
          <h2 id="in-app-browser-title" className="font-semibold">
            {t("title")}
          </h2>
          <p className="text-muted-foreground">{t("description")}</p>
        </div>
      </div>
      {copy === "failed" ? (
        <Input
          aria-label={t("linkLabel")}
          className="h-11"
          value={window.location.href}
          readOnly
          onFocus={(event) => event.currentTarget.select()}
        />
      ) : (
        <Button variant="outline" className="h-11" onClick={copyLink}>
          {copy === "copied" ? t("copied") : t("copy")}
        </Button>
      )}
      <p aria-live="polite" className="sr-only">
        {copy === "copied" ? t("copied") : ""}
      </p>
    </section>
  );
}
