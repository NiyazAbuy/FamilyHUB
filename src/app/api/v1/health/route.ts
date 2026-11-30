import { connection } from "next/server";

import { apiSuccess } from "@/lib/api/response";
import { AppError } from "@/lib/errors/app-error";
import { withApiHandler } from "@/server/api/handler";
import { pingDatabase } from "@/server/db/client";

import packageJson from "../../../../../package.json";

export type HealthData = {
  status: "ok";
  version: string;
  timestamp: string;
  checks: { database: "ok" };
};

// Readiness check: the application is up and can reach the database.
export const GET = withApiHandler(async () => {
  // Opt out of prerendering: health must reflect the running instance.
  await connection();

  if (!(await pingDatabase())) {
    // No connection details are exposed to the caller.
    throw new AppError("SERVICE_UNAVAILABLE", "Database is unavailable");
  }

  const data: HealthData = {
    status: "ok",
    version: packageJson.version,
    timestamp: new Date().toISOString(),
    checks: { database: "ok" },
  };

  return apiSuccess(data);
});
