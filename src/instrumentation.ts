// Runs once when a server instance starts. Fails fast on invalid configuration
// instead of surfacing errors on the first user request.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getServerEnv } = await import("@/server/env");
    getServerEnv();
  }
}
