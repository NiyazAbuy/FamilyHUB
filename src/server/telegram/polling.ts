import "server-only";

import type { Database } from "@/server/db/client";
import { getLogger } from "@/server/logger";

import { handleTelegramUpdate } from "./bot";
import { callTelegram, TelegramApiError } from "./client";

const POLL_TIMEOUT_SECONDS = 25;

// Long polling for local development (TELEGRAM_BOT_MODE=polling). Telegram
// refuses getUpdates while a webhook is set; the webhook is never removed
// automatically, because the same bot may be serving a deployed server.
export async function pollTelegramUpdates(db: Database, isStopping: () => boolean) {
  const log = getLogger();
  let offset = 0;
  log.info("telegram polling started");
  while (!isStopping()) {
    try {
      const updates = await callTelegram<{ update_id: number }[]>(
        "getUpdates",
        {
          offset,
          timeout: POLL_TIMEOUT_SECONDS,
          allowed_updates: ["message", "callback_query", "my_chat_member"],
        },
        { timeoutMs: (POLL_TIMEOUT_SECONDS + 10) * 1000 },
      );
      for (const update of updates) {
        offset = update.update_id + 1;
        try {
          await handleTelegramUpdate(db, update);
        } catch (error) {
          log.error({ err: error, updateId: update.update_id }, "telegram update failed");
        }
      }
    } catch (error) {
      if (error instanceof TelegramApiError && error.errorCode === 409) {
        log.warn(
          "telegram polling blocked: a webhook is set for this bot (run `npm run telegram:setup -- --polling` to remove it)",
        );
        await sleep(60_000, isStopping);
      } else {
        log.warn({ err: error }, "telegram polling failed; retrying");
        await sleep(5_000, isStopping);
      }
    }
  }
}

async function sleep(ms: number, isStopping: () => boolean) {
  const until = Date.now() + ms;
  while (!isStopping() && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
