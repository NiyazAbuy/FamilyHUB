import "server-only";

// PostgreSQL error codes: https://www.postgresql.org/docs/current/errcodes-appendix.html
const UNIQUE_VIOLATION = "23505";

// Drizzle wraps driver errors; walk the cause chain to find the SQLSTATE.
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth += 1) {
    if (typeof current === "object" && "code" in current && current.code === UNIQUE_VIOLATION) {
      if (!constraint) return true;
      return "constraint_name" in current && current.constraint_name === constraint;
    }
    current = typeof current === "object" && "cause" in current ? current.cause : undefined;
  }
  return false;
}
