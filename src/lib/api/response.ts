// Response envelope shared by all `/api/v1` route handlers (see docs/API.md).
import { NextResponse } from "next/server";

export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "UNPROCESSABLE"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR"
  | "SERVICE_UNAVAILABLE";

export type ApiSuccess<TData, TMeta extends Record<string, unknown> = Record<string, unknown>> = {
  success: true;
  data: TData;
  meta: TMeta;
};

export type ApiFailure = {
  success: false;
  error: {
    code: ApiErrorCode;
    message: string;
    details: unknown[];
  };
};

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export function apiSuccess<TData, TMeta extends Record<string, unknown> = Record<string, unknown>>(
  data: TData,
  options: { status?: number; meta?: TMeta } = {},
): NextResponse {
  const body: ApiSuccess<TData, TMeta> = {
    success: true,
    data,
    meta: options.meta ?? ({} as TMeta),
  };

  return NextResponse.json(body, { status: options.status ?? 200, headers: NO_STORE_HEADERS });
}

// `message` is a developer-facing description. User-facing text is resolved
// on the client from `code` through the localization layer.
export function apiError(
  code: ApiErrorCode,
  message: string,
  status: number,
  details: unknown[] = [],
): NextResponse {
  const body: ApiFailure = { success: false, error: { code, message, details } };

  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}
