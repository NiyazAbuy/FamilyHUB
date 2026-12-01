import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${PORT}`;

// E2E tests run against a production build (`next build` + `next start`) with
// the development login enabled (APP_ENV=test), since real Telegram sign-in
// cannot be automated. DATABASE_URL comes from the environment or `.env.local`.
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    locale: "ru-RU",
    timezoneId: "Europe/Moscow",
    trace: "on-first-retry",
  },
  projects: [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] } },
    {
      name: "mobile-320",
      use: { ...devices["Desktop Chrome"], viewport: { width: 320, height: 640 }, hasTouch: true },
    },
  ],
  webServer: {
    command: `npm run build && npm run start -- --port ${PORT}`,
    url: `${baseURL}/api/v1/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    env: {
      APP_ENV: "test",
      ENABLE_DEV_LOGIN: "true",
      NEXT_PUBLIC_APP_URL: baseURL,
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
    },
  },
});
