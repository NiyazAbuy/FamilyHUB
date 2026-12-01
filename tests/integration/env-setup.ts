// Environment for services that read server configuration during integration tests.
process.env.DATABASE_URL ??=
  process.env.TEST_DATABASE_URL ??
  "postgres://familyhub_app:familyhub_app_dev@127.0.0.1:5433/familyhub_test";
process.env.AUTH_SECRET ??= "integration-test-secret-at-least-32-chars";
process.env.NEXT_PUBLIC_APP_URL ??= "http://localhost:3000";
process.env.APP_ENV ??= "test";
