import { describe, expect, it } from "vitest";

import { defaultLocale, locales } from "@/i18n/config";

import ru from "../../messages/ru.json";

function collectStrings(value: unknown, path = ""): Array<[string, string]> {
  if (typeof value === "string") return [[path, value]];
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, child]) =>
      collectStrings(child, path ? `${path}.${key}` : key),
    );
  }
  return [];
}

describe("localization", () => {
  it("uses Russian as the default locale", () => {
    expect(defaultLocale).toBe("ru");
    expect(locales).toContain("ru");
  });

  it("has no empty Russian messages", () => {
    for (const [key, text] of collectStrings(ru)) {
      expect(text.trim(), `message ${key} is empty`).not.toBe("");
    }
  });
});
