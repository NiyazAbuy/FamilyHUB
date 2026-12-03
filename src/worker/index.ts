// Background worker process (docs/ARCHITECTURE.md §9): runs scheduled jobs
// outside HTTP requests. Start with `npm run worker`. Several instances may
// run at once; jobs claim rows with SKIP LOCKED.
import { getDb } from "@/server/db/client";
import { runNotificationJobs } from "@/server/jobs/notifications.job";
import { botMode, getServerEnv } from "@/server/env";
import { getLogger } from "@/server/logger";
import { recordHeartbeat } from "@/server/repositories/system.repository";
import { pollTelegramUpdates } from "@/server/telegram/polling";

const TICK_MS = 15_000;

let stopping = false;
let timer: NodeJS.Timeout | null = null;

async function tick() {
  const log = getLogger();
  try {
    await recordHeartbeat(getDb(), "worker");
    const result = await runNotificationJobs(getDb());
    if (result.reminders > 0 || result.scheduled > 0 || result.outbox > 0) {
      log.info(result, "worker tick");
    }
  } catch (error) {
    log.error({ err: error }, "worker tick failed");
  }
  if (!stopping) timer = setTimeout(() => void tick(), TICK_MS);
}

function shutdown(signal: string) {
  stopping = true;
  if (timer) clearTimeout(timer);
  getLogger().info({ signal }, "worker stopping");
  // Let an in-flight transaction finish; postgres.js closes on exit.
  setTimeout(() => process.exit(0), 2_000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

// `--once` runs a single pass and exits (used by E2E tests and for manual runs).
if (process.argv.includes("--once")) {
  runNotificationJobs(getDb())
    .then((result) => {
      getLogger().info(result, "worker pass finished");
      process.exit(0);
    })
    .catch((error: unknown) => {
      getLogger().error({ err: error }, "worker pass failed");
      process.exit(1);
    });
} else {
  getLogger().info({ tickMs: TICK_MS }, "worker started");
  void tick();
  // Local development: the worker also receives the bot's updates.
  const env = getServerEnv();
  if (env.TELEGRAM_BOT_TOKEN && botMode(env) === "polling") {
    void pollTelegramUpdates(getDb(), () => stopping);
  }
}
