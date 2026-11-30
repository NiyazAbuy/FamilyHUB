import type { ApiErrorCode } from "@/lib/api/response";

const DEFAULT_STATUS: Record<ApiErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNPROCESSABLE: 422,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
};

// Expected, client-safe error. `message` is developer-facing English text;
// user-facing Russian text is resolved from `code` on the client.
export class AppError extends Error {
  readonly status: number;
  readonly details: unknown[];

  constructor(
    readonly code: ApiErrorCode,
    message: string,
    options: { status?: number; details?: unknown[]; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "AppError";
    this.status = options.status ?? DEFAULT_STATUS[code];
    this.details = options.details ?? [];
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
