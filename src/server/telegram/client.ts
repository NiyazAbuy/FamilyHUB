import "server-only";

import { getServerEnv } from "@/server/env";

// Minimal Telegram Bot API client. The bot token is part of the request URL,
// so URLs are never logged and errors carry only Telegram's error code and a
// short description.

export class TelegramApiError extends Error {
  constructor(
    readonly errorCode: number,
    description: string,
    readonly retryAfter: number | null,
  ) {
    super(`Telegram API error ${errorCode}: ${description.slice(0, 120)}`);
    this.name = "TelegramApiError";
  }

  // The chat is gone for good: the user blocked the bot or deleted the chat.
  get chatUnavailable(): boolean {
    return this.errorCode === 403 || /chat not found|user is deactivated/i.test(this.message);
  }
}

type Fetch = typeof fetch;
let transport: Fetch = (...args) => fetch(...args);

// Tests replace the transport to avoid calling Telegram.
export function setTelegramTransport(next: Fetch | null) {
  transport = next ?? ((...args) => fetch(...args));
}

export function isTelegramConfigured(): boolean {
  return Boolean(getServerEnv().TELEGRAM_BOT_TOKEN);
}

export async function callTelegram<T>(
  method: string,
  body: Record<string, unknown>,
  options: { timeoutMs?: number } = {},
): Promise<T> {
  const token = getServerEnv().TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("Telegram bot token is not configured");
  const response = await transport(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
  });
  const data = (await response.json().catch(() => null)) as {
    ok?: boolean;
    result?: T;
    error_code?: number;
    description?: string;
    parameters?: { retry_after?: number };
  } | null;
  if (!data?.ok) {
    throw new TelegramApiError(
      data?.error_code ?? response.status,
      data?.description ?? "unexpected response",
      data?.parameters?.retry_after ?? null,
    );
  }
  return data.result as T;
}

export type InlineButton = { text: string; callback_data?: string; url?: string };
export type InlineKeyboard = InlineButton[][];

export async function sendMessage(
  chatId: number,
  text: string,
  keyboard?: InlineKeyboard,
): Promise<{ message_id: number }> {
  return callTelegram("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}),
  });
}

export async function answerCallback(callbackQueryId: string, text?: string) {
  await callTelegram("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    ...(text ? { text } : {}),
  });
}

let cachedUsername: string | null = null;

export async function getBotUsername(): Promise<string> {
  const configured = getServerEnv().TELEGRAM_BOT_USERNAME;
  if (configured) return configured;
  cachedUsername ??= (await callTelegram<{ username: string }>("getMe", {})).username;
  return cachedUsername;
}

// Escapes user content for parse_mode=HTML.
export function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
