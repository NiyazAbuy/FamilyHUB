// Only same-origin relative paths are allowed as post-login destinations, to
// prevent open redirects (e.g. "//evil.example" or "https://evil.example").
export function sanitizeReturnPath(value: string | null | undefined, fallback = "/"): string {
  if (!value || value.length > 512) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\\]/.test(value)) return fallback;
  return value;
}
