import "server-only";

import type { NextResponse } from "next/server";
import type { Logger } from "pino";

import { apiError } from "@/lib/api/response";
import { hasTrustedOrigin, isStateChangingMethod } from "@/lib/csrf";
import { isAppError } from "@/lib/errors/app-error";
import { REQUEST_ID_HEADER, readRequestId } from "@/lib/request-id";
import { getServerEnv } from "@/server/env";
import { getLogger } from "@/server/logger";

export type ApiHandlerContext<TParams> = {
  params: Promise<TParams>;
  requestId: string;
  log: Logger;
};

type RouteContext<TParams> = { params: Promise<TParams> };

// Wraps a route handler: rejects cross-origin state-changing requests (CSRF),
// attaches a request-scoped logger, converts expected errors into the API
// envelope, and hides details of unexpected errors.
export function withApiHandler<TParams = Record<string, never>>(
  handler: (
    request: Request,
    context: ApiHandlerContext<TParams>,
  ) => Promise<Response | NextResponse>,
  options: {
    // Only for endpoints that authenticate the caller another way (the
    // Telegram webhook secret) and are never called by the browser.
    skipOriginCheck?: boolean;
  } = {},
) {
  return async (request: Request, routeContext: RouteContext<TParams>): Promise<Response> => {
    const requestId = readRequestId(request.headers) ?? crypto.randomUUID();
    const log = getLogger().child({
      requestId,
      method: request.method,
      path: new URL(request.url).pathname,
    });

    let response: Response;
    try {
      if (
        !options.skipOriginCheck &&
        isStateChangingMethod(request.method) &&
        !hasTrustedOrigin(request, getServerEnv().NEXT_PUBLIC_APP_URL)
      ) {
        log.warn("rejected request with untrusted origin");
        response = apiError("FORBIDDEN", "Untrusted request origin", 403);
      } else {
        response = await handler(request, { params: routeContext.params, requestId, log });
      }
    } catch (error) {
      if (isAppError(error)) {
        log.info({ code: error.code, status: error.status }, "request failed with app error");
        response = apiError(error.code, error.message, error.status, error.details);
        const retry = error.details.find(
          (detail): detail is { retryAfterSeconds: number } =>
            typeof detail === "object" && detail !== null && "retryAfterSeconds" in detail,
        );
        if (retry) response.headers.set("Retry-After", String(retry.retryAfterSeconds));
      } else {
        log.error({ err: error }, "unhandled error");
        response = apiError("INTERNAL_ERROR", "Internal server error", 500);
      }
    }

    response.headers.set(REQUEST_ID_HEADER, requestId);
    return response;
  };
}
