import "server-only";

import { z } from "zod";

// Empty values (e.g. `TELEGRAM_OIDC_CLIENT_ID=` in an env file) count as unset.
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

const booleanFlag = z
  .enum(["true", "false", "1", "0", ""])
  .default("false")
  .transform((value) => value === "true" || value === "1");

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
  })
  .superRefine((env, ctx) => {
    if (env.ENABLE_DEV_LOGIN && env.APP_ENV === "production") {
      ctx.addIssue({
        code: "custom",
        path: ["ENABLE_DEV_LOGIN"],
        message: "Development login must not be enabled in production",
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
