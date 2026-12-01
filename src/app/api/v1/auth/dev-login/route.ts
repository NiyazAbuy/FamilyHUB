import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { AppError } from "@/lib/errors/app-error";
import { parseJsonBody } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { setSessionCookie } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { isDevLoginEnabled, signIn, toPublicUser } from "@/server/services/auth.service";

const bodySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[\p{L}\p{N} _-]+$/u),
});

// Development/test-only sign-in. The same name always maps to the same user.
// Returns 404 unless ENABLE_DEV_LOGIN is on and APP_ENV is not production.
export const POST = withApiHandler(async (request, { log }) => {
  if (!isDevLoginEnabled()) throw new AppError("NOT_FOUND", "Not found");

  const { name } = await parseJsonBody(request, bodySchema);
  const { user, token } = await signIn(getDb(), {
    telegramSub: `dev:${name.toLowerCase()}`,
    firstName: name,
  });
  log.info({ userId: user.id }, "user signed in with development login");

  const response = apiSuccess({ user: toPublicUser(user) });
  setSessionCookie(response, token);
  return response;
});
