"use client";

import type { ApiErrorCode, ApiFailure, ApiSuccess } from "./response";

export type ClientErrorCode = ApiErrorCode | "NETWORK_ERROR";

export class ApiClientError extends Error {
  constructor(
    readonly code: ClientErrorCode,
    readonly status: number,
    readonly details: unknown[] = [],
  ) {
    super(code);
    this.name = "ApiClientError";
  }
}

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  // A file sent as the raw request body with its own content type (photos).
  file?: Blob;
  // Finish the request even if the page is being left (deletions committed
  // when an «Отменить» toast closes on navigation).
  keepalive?: boolean;
  // Sent as the Idempotency-Key header; reuse the same key when retrying.
  idempotencyKey?: string;
};

// Browser-side calls to our own `/api/v1` endpoints. Same-origin requests carry
// the session cookie and the Origin header required by the CSRF check.
export async function apiRequestWithMeta<T, TMeta = Record<string, unknown>>(
  path: string,
  options: RequestOptions = {},
): Promise<{ data: T; meta: TMeta }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.file) headers["Content-Type"] = options.file.type || "application/octet-stream";
  if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;

  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.file ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
      credentials: "same-origin",
      cache: "no-store",
      keepalive: options.keepalive,
    });
  } catch {
    // fetch rejects only on network failure (offline, DNS, connection reset).
    throw new ApiClientError("NETWORK_ERROR", 0);
  }

  if (response.status === 204) return { data: undefined as T, meta: {} as TMeta };

  const body = (await response.json().catch(() => null)) as
    (Omit<ApiSuccess<T>, "meta"> & { meta: TMeta }) | ApiFailure | null;
  if (!body) throw new ApiClientError("INTERNAL_ERROR", response.status);
  if (!body.success) {
    throw new ApiClientError(body.error.code, response.status, body.error.details);
  }
  return { data: body.data, meta: body.meta };
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return (await apiRequestWithMeta<T>(path, options)).data;
}

export function errorCodeOf(error: unknown): ClientErrorCode {
  return error instanceof ApiClientError ? error.code : "INTERNAL_ERROR";
}

// Business reason from `details: [{ reason }]` (e.g. LIST_ARCHIVED), if any.
export function errorReasonOf(error: unknown): string | null {
  if (!(error instanceof ApiClientError)) return null;
  const [first] = error.details;
  if (first && typeof first === "object" && "reason" in first) {
    const { reason } = first as { reason: unknown };
    return typeof reason === "string" ? reason : null;
  }
  return null;
}

// First `details` entry, for reasons that carry values (e.g. `available`).
export function errorDetailOf(error: unknown): Record<string, unknown> {
  if (!(error instanceof ApiClientError)) return {};
  const [first] = error.details;
  return first && typeof first === "object" ? (first as Record<string, unknown>) : {};
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}
