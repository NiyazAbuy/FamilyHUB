import "server-only";

import { z } from "zod";

// Empty values (e.g. `TELEGRAM_OIDC_CLIENT_ID=` in an env file) count as unset.
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

const booleanFlag = z
  .enum(["true", "false", "1", "0", ""])
  .default("false")
  .transform((value) => value === "true" || value === "1");

// On unless explicitly turned off.
const booleanFlagOn = z
  .enum(["true", "false", "1", "0", ""])
  .default("true")
  .transform((value) => value !== "false" && value !== "0");

// Server-side environment schema. Add variables here as phases introduce them
// and document each one in `.env.example`. Never expose secrets through
// NEXT_PUBLIC_* variables.
const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    // Deployment environment. Unlike NODE_ENV (which `next start` always sets to
    // "production"), this identifies the real production deployment.
    APP_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
    NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
    // Application role (DML only). Migrations use DATABASE_MIGRATION_URL via drizzle-kit.
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    // Encrypts the short-lived login flow cookie. At least 32 random characters.
    AUTH_SECRET: z.string().min(32),
    // Telegram Login (OIDC). Optional: without them Telegram sign-in is disabled.
    TELEGRAM_OIDC_CLIENT_ID: optional(z.string().regex(/^\d+$/)),
    TELEGRAM_OIDC_CLIENT_SECRET: optional(z.string().min(1)),
    // Development/test-only sign-in without Telegram. Forbidden in production.
    ENABLE_DEV_LOGIN: booleanFlag,
    // Barcode names from Open Food Facts (only the digits are sent). E2E and CI turn it off.
    OPEN_FOOD_FACTS_ENABLED: booleanFlagOn,
    // Telegram bot (Phase 8). Without a token the bot and its channel are off.
    TELEGRAM_BOT_TOKEN: optional(z.string().regex(/^\d+:[A-Za-z0-9_-]{20,}$/)),
    TELEGRAM_BOT_USERNAME: optional(z.string().regex(/^[A-Za-z0-9_]{5,32}$/)),
    // Sent by Telegram in X-Telegram-Bot-Api-Secret-Token with every webhook call.
    TELEGRAM_WEBHOOK_SECRET: optional(z.string().regex(/^[A-Za-z0-9_-]{16,256}$/)),
    // webhook: Telegram calls /api/v1/webhooks/telegram (needs public HTTPS).
    // polling: the worker fetches updates (local development).
    TELEGRAM_BOT_MODE: optional(z.enum(["webhook", "polling"])),
    // Web Push (VAPID). Generate with `npm run vapid:generate`.
    VAPID_PUBLIC_KEY: optional(z.string().regex(/^[A-Za-z0-9_-]{40,}$/)),
    VAPID_PRIVATE_KEY: optional(z.string().regex(/^[A-Za-z0-9_-]{20,}$/)),
    VAPID_SUBJECT: optional(z.string().regex(/^(mailto:|https:\/\/).+/)),
  })
  .superRefine((env, ctx) => {
    if (env.ENABLE_DEV_LOGIN && env.APP_ENV === "production") {
      ctx.addIssue({
        code: "custom",
        path: ["ENABLE_DEV_LOGIN"],
        message: "Development login must not be enabled in production",
      });
    }
    const vapid = [env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY, env.VAPID_SUBJECT];
    if (vapid.some(Boolean) && !vapid.every(Boolean)) {
      ctx.addIssue({
        code: "custom",
        path: ["VAPID_PRIVATE_KEY"],
        message: "VAPID public key, private key and subject must be set together",
      });
    }
    if (env.TELEGRAM_BOT_TOKEN && botMode(env) === "webhook" && !env.TELEGRAM_WEBHOOK_SECRET) {
      ctx.addIssue({
        code: "custom",
        path: ["TELEGRAM_WEBHOOK_SECRET"],
        message: "The Telegram webhook requires a secret",
      });
    }
    if (Boolean(env.TELEGRAM_OIDC_CLIENT_ID) !== Boolean(env.TELEGRAM_OIDC_CLIENT_SECRET)) {
      ctx.addIssue({
        code: "custom",
        path: ["TELEGRAM_OIDC_CLIENT_SECRET"],
        message: "Telegram OIDC client ID and secret must be set together",
      });
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

// Webhook on deployed servers; polling for local development by default.
export function botMode(env: {
  TELEGRAM_BOT_MODE?: "webhook" | "polling";
  APP_ENV: string;
}): "webhook" | "polling" {
  return env.TELEGRAM_BOT_MODE ?? (env.APP_ENV === "development" ? "polling" : "webhook");
}

export class EnvValidationError extends Error {
  constructor(public readonly invalidKeys: string[]) {
    // Only variable names are reported, never their values.
    super(`Invalid environment variables: ${invalidKeys.join(", ")}`);
    this.name = "EnvValidationError";
  }
}

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);

  if (!result.success) {
    const keys = [...new Set(result.error.issues.map((issue) => issue.path.join(".")))];
    throw new EnvValidationError(keys);
  }

  return result.data;
}

let cachedEnv: ServerEnv | undefined;

export function getServerEnv(): ServerEnv {
  cachedEnv ??= parseServerEnv(process.env);
  return cachedEnv;
}

// Cookies get the `Secure` flag and `__Host-` prefix only over HTTPS, so local
// http://localhost development and E2E tests keep working.
export function isSecureOrigin(env: ServerEnv = getServerEnv()): boolean {
  return new URL(env.NEXT_PUBLIC_APP_URL).protocol === "https:";
}
