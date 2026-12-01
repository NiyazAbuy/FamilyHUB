// `npm run telegram:setup` — registers the bot's command menu and, in webhook
// mode, points Telegram at <NEXT_PUBLIC_APP_URL>/api/v1/webhooks/telegram with
// the secret header. `-- --polling` removes the webhook for local polling.
// Never prints the bot token or the webhook secret.
import { createTranslator } from "use-intl/core";

import { botMode, getServerEnv } from "@/server/env";

import messages from "../../../messages/ru.json";

import { callTelegram } from "./client";

const t = createTranslator({ locale: "ru", messages, namespace: "Bot.commands" });
const COMMANDS = ["shopping", "tasks", "today", "add", "reminders", "family", "help"] as const;

async function main() {
  const env = getServerEnv();
  if (!env.TELEGRAM_BOT_TOKEN) throw new Error("TELEGRAM_BOT_TOKEN is not set");
  const me = await callTelegram<{ username: string }>("getMe", {});
  console.log(`bot: @${me.username}`);

  await callTelegram("setMyCommands", {
    commands: COMMANDS.map((command) => ({ command, description: t(command) })),
  });
  console.log("commands registered");

  const polling = process.argv.includes("--polling") || botMode(env) === "polling";
  if (polling) {
    await callTelegram("deleteWebhook", { drop_pending_updates: false });
    console.log("webhook removed: the worker receives updates by polling");
    return;
  }
  const url = new URL("/api/v1/webhooks/telegram", env.NEXT_PUBLIC_APP_URL);
  if (url.protocol !== "https:") throw new Error("The webhook needs an https NEXT_PUBLIC_APP_URL");
  await callTelegram("setWebhook", {
    url: url.toString(),
    secret_token: env.TELEGRAM_WEBHOOK_SECRET,
    allowed_updates: ["message", "callback_query", "my_chat_member"],
  });
  const info = await callTelegram<{
    url: string;
    pending_update_count: number;
    last_error_message?: string;
  }>("getWebhookInfo", {});
  console.log(`webhook: ${info.url} (pending ${info.pending_update_count})`);
  if (info.last_error_message) console.log(`last error: ${info.last_error_message}`);
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : "telegram setup failed");
    process.exit(1);
  },
);
