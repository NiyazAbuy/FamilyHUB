// Theme preference shared by the server (user_settings.theme) and the browser.
// Values match the database check constraint.
export const THEME_PREFERENCES = ["LIGHT", "DARK", "SYSTEM"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "fh-theme";
export const DARK_SCHEME_QUERY = "(prefers-color-scheme: dark)";

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEME_PREFERENCES as readonly string[]).includes(value);
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference === "SYSTEM") return systemPrefersDark ? "dark" : "light";
  return preference === "DARK" ? "dark" : "light";
}

// Runs in <head> before the first paint so the page never flashes the wrong
// theme. Kept dependency-free; mirrors resolveTheme(). When storage is
// unavailable (privacy mode), it falls back to the system preference.
export const THEME_INIT_SCRIPT = `(function(){var r=document.documentElement,p="SYSTEM";try{var s=localStorage.getItem("${THEME_STORAGE_KEY}");if(s==="LIGHT"||s==="DARK")p=s}catch(e){p="SYSTEM"}var d=p==="DARK"||(p==="SYSTEM"&&window.matchMedia("${DARK_SCHEME_QUERY}").matches);r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light"})()`;
