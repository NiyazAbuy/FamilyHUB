// Environment of the E2E server (playwright.config.ts) and of the worker pass
// the tests start (helpers.ts). Both must agree; in CI there is no .env.local,
// so nothing may rely on it except DATABASE_URL.
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100);
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;

export const E2E_SERVER_ENV: Record<string, string> = {
  APP_ENV: "test",
  ENABLE_DEV_LOGIN: "true",
  NEXT_PUBLIC_APP_URL: E2E_BASE_URL,
  AUTH_SECRET: process.env.AUTH_SECRET ?? "e2e-test-auth-secret-at-least-32-characters",
  // Telegram sign-in is not exercised end-to-end.
  TELEGRAM_OIDC_CLIENT_ID: "",
  TELEGRAM_OIDC_CLIENT_SECRET: "",
  // The bot and Web Push stay off: a real token in .env.local is never used.
  TELEGRAM_BOT_TOKEN: "",
  TELEGRAM_WEBHOOK_SECRET: "",
  VAPID_PUBLIC_KEY: "",
  VAPID_PRIVATE_KEY: "",
  VAPID_SUBJECT: "",
  // No requests to Open Food Facts from tests.
  OPEN_FOOD_FACTS_ENABLED: "false",
};
