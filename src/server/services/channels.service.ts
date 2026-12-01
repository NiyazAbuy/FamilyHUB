import "server-only";

import { randomBytes } from "node:crypto";

import { z } from "zod";

import { AppError } from "@/lib/errors/app-error";
import type { DbExecutor } from "@/server/db/client";
import { NOTIFICATION_CHANNELS, type NotificationChannel } from "@/server/db/schema";
import { getServerEnv } from "@/server/env";
import {
  deactivatePushSubscription,
  deleteConnection,
  findConnectionByUser,
  insertLinkToken,
  latestFailures,
  listActivePushSubscriptions,
  listPreferences,
  setPreference,
  upsertPushSubscription,
} from "@/server/repositories/channels.repository";
import { hashLinkToken } from "@/server/telegram/bot";
import { getBotUsername, isTelegramConfigured } from "@/server/telegram/client";

const LINK_TOKEN_TTL_MS = 10 * 60_000;

export const preferenceSchema = z
  .object({ channel: z.enum(NOTIFICATION_CHANNELS), enabled: z.boolean() })
  .strict();

export const pushSubscriptionSchema = z
  .object({
    endpoint: z.url({ protocol: /^https$/ }).max(2000),
    keys: z
      .object({
        p256dh: z.string().regex(/^[A-Za-z0-9_-]{40,200}$/),
        auth: z.string().regex(/^[A-Za-z0-9_-]{10,100}$/),
      })
      .strict(),
  })
  .strict();

export const pushUnsubscribeSchema = z.object({ endpoint: z.url().max(2000) }).strict();

export type ChannelStatusDto = {
  telegram: {
    configured: boolean;
    connected: boolean;
    blocked: boolean;
    enabled: boolean;
  };
  push: {
    configured: boolean;
    publicKey: string | null;
    subscriptions: number;
    enabled: boolean;
  };
  // The latest failed delivery per channel, if any.
  failures: { channel: NotificationChannel; at: string }[];
};

export function isPushConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT);
}

export async function isChannelEnabled(
  db: DbExecutor,
  userId: string,
  channel: NotificationChannel,
): Promise<boolean> {
  const preferences = await listPreferences(db, userId);
  return preferences.find((row) => row.channel === channel)?.enabled ?? true;
}

export async function getChannelStatus(db: DbExecutor, userId: string): Promise<ChannelStatusDto> {
  const [connection, subscriptions, preferences, failures] = await Promise.all([
    findConnectionByUser(db, userId),
    listActivePushSubscriptions(db, userId),
    listPreferences(db, userId),
    latestFailures(db, userId),
  ]);
  const enabled = (channel: NotificationChannel) =>
    preferences.find((row) => row.channel === channel)?.enabled ?? true;
  const latest = NOTIFICATION_CHANNELS.flatMap((channel) => {
    const row = failures.find((failure) => failure.channel === channel);
    return row ? [{ channel, at: row.at.toISOString() }] : [];
  });
  return {
    telegram: {
      configured: isTelegramConfigured(),
      connected: connection !== null,
      blocked: connection?.blockedAt !== null && connection !== null,
      enabled: enabled("TELEGRAM"),
    },
    push: {
      configured: isPushConfigured(),
      publicKey: isPushConfigured() ? (getServerEnv().VAPID_PUBLIC_KEY ?? null) : null,
      subscriptions: subscriptions.length,
      enabled: enabled("WEB_PUSH"),
    },
    failures: latest,
  };
}

// A one-time deep link: https://t.me/<bot>?start=<token>. Only the token hash
// is stored; it expires in 10 minutes and can be used once.
export async function createTelegramLink(db: DbExecutor, userId: string): Promise<{ url: string }> {
  if (!isTelegramConfigured()) {
    throw new AppError("UNPROCESSABLE", "TELEGRAM_NOT_CONFIGURED", {
      details: [{ reason: "TELEGRAM_NOT_CONFIGURED" }],
    });
  }
  const token = randomBytes(24).toString("base64url");
  await insertLinkToken(db, {
    userId,
    tokenHash: hashLinkToken(token),
    expiresAt: new Date(Date.now() + LINK_TOKEN_TTL_MS),
  });
  const username = await getBotUsername();
  return { url: `https://t.me/${username}?start=${token}` };
}

export async function unlinkTelegram(db: DbExecutor, userId: string): Promise<void> {
  await deleteConnection(db, userId);
}

export async function setChannelPreference(
  db: DbExecutor,
  userId: string,
  input: z.infer<typeof preferenceSchema>,
): Promise<void> {
  await setPreference(db, { userId, ...input });
}

export async function savePushSubscription(
  db: DbExecutor,
  userId: string,
  input: z.infer<typeof pushSubscriptionSchema>,
  userAgent: string | null,
): Promise<void> {
  if (!isPushConfigured()) {
    throw new AppError("UNPROCESSABLE", "PUSH_NOT_CONFIGURED", {
      details: [{ reason: "PUSH_NOT_CONFIGURED" }],
    });
  }
  await upsertPushSubscription(db, {
    userId,
    endpoint: input.endpoint,
    p256dh: input.keys.p256dh,
    authSecret: input.keys.auth,
    userAgent: userAgent?.slice(0, 300) ?? null,
  });
}

// Only the owner's own subscription is deactivated.
export async function removePushSubscription(
  db: DbExecutor,
  userId: string,
  input: z.infer<typeof pushUnsubscribeSchema>,
): Promise<void> {
  await deactivatePushSubscription(db, { userId, endpoint: input.endpoint });
}
