import { describe, expect, it } from "vitest";

import { isTelegramInAppBrowser } from "@/lib/in-app-browser";

const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const ANDROID_TELEGRAM =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Telegram-Android/11.5.3 (Google Pixel 8; Android 14; SDK 34; HIGH)";

describe("isTelegramInAppBrowser", () => {
  it("detects Telegram's in-app browser by its webview proxy", () => {
    expect(isTelegramInAppBrowser({ hasWebviewProxy: true, userAgent: IPHONE_SAFARI })).toBe(true);
  });

  it("detects Telegram's Android browser by its user agent", () => {
    expect(isTelegramInAppBrowser({ hasWebviewProxy: false, userAgent: ANDROID_TELEGRAM })).toBe(
      true,
    );
  });

  it("leaves regular browsers alone", () => {
    expect(isTelegramInAppBrowser({ hasWebviewProxy: false, userAgent: IPHONE_SAFARI })).toBe(
      false,
    );
    expect(isTelegramInAppBrowser({ hasWebviewProxy: false, userAgent: ANDROID_CHROME })).toBe(
      false,
    );
  });
});
