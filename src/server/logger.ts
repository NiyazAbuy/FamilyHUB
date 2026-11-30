import "server-only";

import pino, { type Logger } from "pino";

import { getServerEnv } from "@/server/env";

// Never log secrets: these paths are replaced with "[REDACTED]" wherever they appear.
export const REDACTED_PATHS = [
  "password",
  "token",
  "accessToken",
  "idToken",
  "refreshToken",
  "secret",
  "clientSecret",
  "authorization",
  "cookie",
  "*.password",
  "*.token",
  "*.accessToken",
  "*.idToken",
  "*.refreshToken",
  "*.secret",
  "*.clientSecret",
  "*.authorization",
  "*.cookie",
  "headers.authorization",
  "headers.cookie",
  'headers["set-cookie"]',
  "req.headers.authorization",
  "req.headers.cookie",
];

export function createLogger(level: string, destination?: pino.DestinationStream): Logger {
  return pino(
    {
      level,
      base: { service: "familyhub" },
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: REDACTED_PATHS, censor: "[REDACTED]" },
      formatters: { level: (label) => ({ level: label }) },
    },
    destination,
  );
}

let rootLogger: Logger | undefined;

export function getLogger(): Logger {
  rootLogger ??= createLogger(getServerEnv().LOG_LEVEL);
  return rootLogger;
}
