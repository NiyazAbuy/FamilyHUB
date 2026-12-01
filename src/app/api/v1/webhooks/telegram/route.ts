import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { withApiHandler } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { botMode, getServerEnv } from "@/server/env";
import { handleTelegramUpdate } from "@/server/telegram/bot";

const SECRET_HEADER = "x-telegram-bot-api-secret-token";

function secretMatches(received: string | null, expected: string): boolean {
  if (!received) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Telegram Bot API webhook (docs/ARCHITECTURE.md §5.3). Authenticated by the
// secret header set with setWebhook, not by cookies or Origin. Duplicate
// update IDs are ignored. Always answers quickly; Telegram retries non-2xx.
export const POST = withApiHandler(
  async (request, { log }) => {
    const env = getServerEnv();
    const secret = env.TELEGRAM_WEBHOOK_SECRET;
    if (!env.TELEGRAM_BOT_TOKEN || !secret || botMode(env) !== "webhook") {
      return new NextResponse(null, { status: 404 });
    }
    if (!secretMatches(request.headers.get(SECRET_HEADER), secret)) {
      log.warn("telegram webhook rejected: bad secret");
      return new NextResponse(null, { status: 401 });
    }
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return new NextResponse(null, { status: 400 });
    }
    await handleTelegramUpdate(getDb(), body);
    return new NextResponse(null, { status: 200 });
  },
  { skipOriginCheck: true },
);
