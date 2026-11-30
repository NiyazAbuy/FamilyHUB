import { connection } from "next/server";

import { apiSuccess } from "@/lib/api/response";

import packageJson from "../../../../../package.json";

export type HealthData = {
  status: "ok";
  version: string;
  timestamp: string;
};

// Liveness check. A database connectivity check is added in Phase 1.
export async function GET(): Promise<Response> {
  // Opt out of prerendering: health must reflect the running instance.
  await connection();

  const data: HealthData = {
    status: "ok",
    version: packageJson.version,
    timestamp: new Date().toISOString(),
  };

  return apiSuccess(data);
}
