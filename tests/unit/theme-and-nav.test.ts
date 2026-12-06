import { describe, expect, it } from "vitest";

import {
  isActivePath,
  isItemActive,
  isMoreSectionActive,
  MORE_NAV,
  PRIMARY_NAV,
} from "@/components/app-shell/nav-items";
import { kindForPath } from "@/components/quick-add/quick-add-kind";
import { isThemePreference, resolveTheme, THEME_INIT_SCRIPT } from "@/lib/theme";

import ru from "../../messages/ru.json";

describe("theme", () => {
  it("resolves explicit and system preferences", () => {
    expect(resolveTheme("LIGHT", true)).toBe("light");
    expect(resolveTheme("DARK", false)).toBe("dark");
    expect(resolveTheme("SYSTEM", true)).toBe("dark");
    expect(resolveTheme("SYSTEM", false)).toBe("light");
  });

  it("accepts only known preferences", () => {
    expect(isThemePreference("DARK")).toBe(true);
    expect(isThemePreference("dark")).toBe(false);
    expect(isThemePreference(null)).toBe(false);
  });

  it("applies the stored theme before paint and tolerates blocked storage", () => {
    function run(stored: string | null, systemDark: boolean, storageThrows = false) {
      const classes = new Set<string>();
      const root = {
        classList: {
          toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
        },
        style: { colorScheme: "" },
      };
      const localStorage = {
        getItem: () => {
          if (storageThrows) throw new Error("blocked");
          return stored;
        },
      };
      const window = { matchMedia: () => ({ matches: systemDark }) };
      new Function("document", "localStorage", "window", THEME_INIT_SCRIPT)(
        { documentElement: root },
        localStorage,
        window,
      );
      return { dark: classes.has("dark"), scheme: root.style.colorScheme };
    }

    expect(run("DARK", false)).toEqual({ dark: true, scheme: "dark" });
    expect(run("LIGHT", true)).toEqual({ dark: false, scheme: "light" });
    expect(run(null, true)).toEqual({ dark: true, scheme: "dark" });
    expect(run("garbage", false)).toEqual({ dark: false, scheme: "light" });
    expect(run("DARK", true, true)).toEqual({ dark: true, scheme: "dark" });
  });
});

describe("navigation", () => {
  it("matches the mobile layout from the design spec", () => {
    // Главная · Покупки · ＋ · План · Ещё
    expect(PRIMARY_NAV.map((item) => item.key)).toEqual(["home", "shopping", "plan"]);
    expect(MORE_NAV.map((item) => item.key)).toEqual([
      "wishlist",
      "inventory",
      "finance",
      "notes",
      "activity",
      "family",
      "settings",
    ]);
  });

  it("has a Russian label for every item", () => {
    for (const item of [...PRIMARY_NAV, ...MORE_NAV]) {
      expect(ru.Nav[item.key]).toBeTruthy();
    }
  });

  it("detects the active section", () => {
    expect(isActivePath("/", "/")).toBe(true);
    expect(isActivePath("/tasks", "/")).toBe(false);
    expect(isActivePath("/inventory/expiring", "/inventory")).toBe(true);
    expect(isActivePath("/inventory-old", "/inventory")).toBe(false);
    expect(isMoreSectionActive("/family")).toBe(true);
    expect(isMoreSectionActive("/profile")).toBe(true);
    expect(isMoreSectionActive("/tasks")).toBe(false);
  });

  it("keeps «План» highlighted on tasks, events and the old addresses", () => {
    const plan = PRIMARY_NAV.find((item) => item.key === "plan")!;
    for (const path of ["/plan", "/tasks/1", "/calendar/events/1", "/reminders"]) {
      expect(isItemActive(path, plan)).toBe(true);
    }
    expect(isItemActive("/shopping", plan)).toBe(false);
  });

  it("preselects what to add from the current screen", () => {
    expect(kindForPath("/shopping/1")).toBe("item");
    expect(kindForPath("/")).toBe("item");
    expect(kindForPath("/plan")).toBe("task");
    expect(kindForPath("/tasks/1")).toBe("task");
    expect(kindForPath("/calendar/events/1")).toBe("event");
    expect(kindForPath("/planner")).toBe("item");
  });
});
