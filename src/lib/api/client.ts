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

// Browser-side calls to our own `/api/v1` endpoints. Same-origin requests carry
// the session cookie and the Origin header required by the CSRF check.
export async function apiRequest<T>(
  path: string,
  options: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method: options.method ?? "GET",
      headers: options.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    // fetch rejects only on network failure (offline, DNS, connection reset).
    throw new ApiClientError("NETWORK_ERROR", 0);
  }

  if (response.status === 204) return undefined as T;

  const body = (await response.json().catch(() => null)) as ApiSuccess<T> | ApiFailure | null;
  if (!body) throw new ApiClientError("INTERNAL_ERROR", response.status);
  if (!body.success) {
    throw new ApiClientError(body.error.code, response.status, body.error.details);
  }
  return body.data;
}

export function errorCodeOf(error: unknown): ClientErrorCode {
  return error instanceof ApiClientError ? error.code : "INTERNAL_ERROR";
}
