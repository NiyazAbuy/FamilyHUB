// Environment for services that read server configuration during integration tests.
// Code that calls getDb() (route handlers such as the Telegram webhook) must use
// the test database too, never DATABASE_URL from CI or .env.local, which point
// at the development database (unmigrated in CI, real data locally).
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://familyhub_app:familyhub_app_dev@127.0.0.1:5433/familyhub_test";
process.env.AUTH_SECRET ??= "integration-test-secret-at-least-32-chars";
process.env.NEXT_PUBLIC_APP_URL ??= "http://localhost:3000";
process.env.APP_ENV ??= "test";

// Telegram and Web Push are configured with fake credentials; the network is
// replaced below, so integration tests never reach Telegram or push services.
process.env.TELEGRAM_BOT_TOKEN = "123456:test-token-not-real-abcdefghijk";
process.env.TELEGRAM_BOT_USERNAME = "familyhub_test_bot";
process.env.TELEGRAM_WEBHOOK_SECRET = "test-webhook-secret-0123456789";
process.env.TELEGRAM_BOT_MODE = "webhook";
process.env.VAPID_PUBLIC_KEY =
  "BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
process.env.VAPID_PRIVATE_KEY = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
process.env.VAPID_SUBJECT = "mailto:test@example.com";

// Imported after the variables above are set: no test reaches the network.
const { blockChannels } = await import("./fake-channels");
blockChannels();

export {};
