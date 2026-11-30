import { z } from "zod";

import { AppError } from "@/lib/errors/app-error";

export type ValidationIssue = { path: string; code: string };

// Issue details are safe to return: they contain field paths and Zod codes only,
// never the submitted values.
export function toValidationIssues(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    code: issue.code,
  }));
}

export function parseWithSchema<TSchema extends z.ZodType>(
  schema: TSchema,
  input: unknown,
): z.infer<TSchema> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid input", {
      details: toValidationIssues(result.error),
    });
  }
  return result.data;
}

export async function parseJsonBody<TSchema extends z.ZodType>(
  request: Request,
  schema: TSchema,
): Promise<z.infer<TSchema>> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new AppError("VALIDATION_ERROR", "Expected application/json body", {
      details: [{ path: "", code: "invalid_content_type" }],
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch (error) {
    throw new AppError("VALIDATION_ERROR", "Malformed JSON body", {
      details: [{ path: "", code: "invalid_json" }],
      cause: error,
    });
  }

  return parseWithSchema(schema, body);
}

export function parseSearchParams<TSchema extends z.ZodType>(
  request: Request,
  schema: TSchema,
): z.infer<TSchema> {
  const params = new URL(request.url).searchParams;
  return parseWithSchema(schema, Object.fromEntries(params.entries()));
}

export async function parseRouteParams<TSchema extends z.ZodType>(
  params: Promise<unknown>,
  schema: TSchema,
): Promise<z.infer<TSchema>> {
  return parseWithSchema(schema, await params);
}

// Shared primitives.
export const uuidSchema = z.uuid();

export const timezoneSchema = z.string().refine((value) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    // Intl throws RangeError for unknown IANA time zones.
    return false;
  }
}, "Unknown IANA time zone");

export const currencySchema = z.string().regex(/^[A-Z]{3}$/);
