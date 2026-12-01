import { connection } from "next/server";

import { apiError, apiSuccess } from "@/lib/api/response";
import { AppError } from "@/lib/errors/app-error";
import { withApiHandler } from "@/server/api/handler";
import { getDb, pingDatabase } from "@/server/db/client";
import { getLogger } from "@/server/logger";
import { readHeartbeats } from "@/server/repositories/system.repository";

import packageJson from "../../../../../package.json";

export type ServiceState = "ok" | "stale" | "unknown";

export type HealthData = {
  status: "ok";
  version: string;
  timestamp: string;
  checks: { database: "ok" };
  // Background services, from their heartbeats (informational).
  services: { worker: ServiceState; backup: ServiceState };
};

// The worker beats every 15 seconds; backups run once a day.
const STALE_AFTER_MS = { worker: 2 * 60_000, backup: 26 * 60 * 60_000 } as const;

async function serviceStates(now: number): Promise<HealthData["services"]> {
  try {
    const beats = await readHeartbeats(getDb());
    const state = (name: keyof typeof STALE_AFTER_MS): ServiceState => {
      const at = beats.get(name);
      if (!at) return "unknown";
      return now - at.getTime() <= STALE_AFTER_MS[name] ? "ok" : "stale";
    };
    return { worker: state("worker"), backup: state("backup") };
  } catch (error) {
    getLogger().warn({ err: error }, "reading service heartbeats failed");
    return { worker: "unknown", backup: "unknown" };
  }
}

// Readiness check: the application is up and can reach the database. The
// container health check uses it, so background services never fail it.
// External uptime monitoring uses `?strict=1`: 503 unless every background
// service is healthy too.
export const GET = withApiHandler(async (request) => {
  // Opt out of prerendering: health must reflect the running instance.
  await connection();

  if (!(await pingDatabase())) {
    // No connection details are exposed to the caller.
    throw new AppError("SERVICE_UNAVAILABLE", "Database is unavailable");
  }

  const now = Date.now();
  const services = await serviceStates(now);
  const data: HealthData = {
    status: "ok",
    version: packageJson.version,
    timestamp: new Date(now).toISOString(),
    checks: { database: "ok" },
    services,
  };

  const strict = new URL(request.url).searchParams.get("strict") === "1";
  if (strict && Object.values(services).some((state) => state !== "ok")) {
    return apiError("SERVICE_UNAVAILABLE", "A background service is not healthy", 503, [services]);
  }
  return apiSuccess(data);
});
