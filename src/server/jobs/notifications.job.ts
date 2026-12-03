import "server-only";

import { createTranslator } from "use-intl/core";

import { localParts } from "@/lib/calendar";
import {
  DEFAULT_QUIET_END,
  DEFAULT_QUIET_START,
  isQuietAt,
  quietHoursEnd,
  type QuietHours,
} from "@/lib/notifications";
import type { Database, DbExecutor } from "@/server/db/client";
import type { NotificationChannel, NotificationOutboxRow } from "@/server/db/schema";
import { getLogger } from "@/server/logger";
import { notifyFamily } from "@/server/realtime/notify";
import {
  claimDueEventReminder,
  findEventById,
  insertNotification,
  listExceptions,
  setReminderSchedule,
} from "@/server/repositories/calendar.repository";
import {
  deferOutbox,
  findNotificationSettings,
} from "@/server/repositories/notification-jobs.repository";
import {
  claimDueOutbox,
  failOutboxAttempt,
  finishOutbox,
  markOutboxProcessing,
} from "@/server/repositories/outbox.repository";
import {
  deactivatePushSubscription,
  findConnectionByUser,
  findSentDelivery,
  listActivePushSubscriptions,
  recordDelivery,
  setPushError,
  updateConnection,
} from "@/server/repositories/channels.repository";
import { isChannelEnabled, isPushConfigured } from "@/server/services/channels.service";
import { getServerEnv } from "@/server/env";
import { sendPush } from "@/server/push/web-push";
import {
  escapeHtml,
  isTelegramConfigured,
  sendMessage,
  TelegramApiError,
  type InlineKeyboard,
} from "@/server/telegram/client";
import { enqueueNotifications } from "@/server/repositories/tasks.repository";
import { eventRecipients, nextReminder, resolveOccurrence } from "@/server/services/events.service";

import messages from "../../../messages/ru.json";

import { buildContent, type Content } from "./notification-content";
import { processScheduledNotifications, scheduleBirthdayReminders } from "./schedules.job";

// Background jobs run by the worker process (docs/ARCHITECTURE.md §9). Each
// unit of work is one transaction; rows are claimed with SKIP LOCKED, so any
// number of worker instances can run at once without processing a row twice.

export type JobResult = { processed: number };

// ---------------------------------------------------------------- event reminders

// Turns due event reminders into outbox events and schedules the next one.
export async function processEventReminders(
  db: Database,
  now: Date = new Date(),
  limit = 100,
): Promise<JobResult> {
  let processed = 0;
  for (; processed < limit; processed += 1) {
    const done = await db.transaction(async (tx) => {
      const reminder = await claimDueEventReminder(tx, now);
      if (!reminder?.nextOccurrenceDate || !reminder.nextFireAt) return false;
      const event = await findEventById(tx, reminder.eventId);
      if (!event) {
        await setReminderSchedule(tx, reminder.id, null);
        return true;
      }
      const exceptions = await listExceptions(tx, [event.id]);
      const date = reminder.nextOccurrenceDate;
      const occurrence = resolveOccurrence(
        event,
        date,
        exceptions.find((row) => row.occurrenceDate === date),
      );
      // A reminder for an occurrence that has already started is stale (e.g.
      // the worker was down); skip it rather than notify late.
      const started = occurrence.timing.allDay
        ? localParts(now, event.timezone).date > occurrence.timing.startDate
        : now.getTime() > occurrence.timing.startAt.getTime();
      if (!occurrence.cancelled && !started) {
        const recipients = await eventRecipients(tx, event);
        await enqueueNotifications(
          tx,
          recipients.map((userId) => ({
            familyId: event.familyId,
            recipientUserId: userId,
            eventType: "EVENT_REMINDER" as const,
            subjectType: "event" as const,
            subjectId: event.id,
            payload: { eventId: event.id, occurrenceDate: date },
            idempotencyKey: `event_reminder:${reminder.id}:${userId}:${reminder.nextFireAt?.toISOString()}`,
            nextAttemptAt: now,
          })),
        );
      }
      await setReminderSchedule(
        tx,
        reminder.id,
        nextReminder(event, exceptions, reminder.offsetMinutes, reminder.nextFireAt ?? now),
      );
      return true;
    });
    if (!done) break;
  }
  return { processed };
}

// ---------------------------------------------------------------- outbox delivery

// Delivers due outbox events in three steps:
// 1. claim the row, write the in-app notification and mark it PROCESSING (one
//    transaction; the unique outbox_id makes the in-app copy exactly-once);
// 2. send to Telegram and Web Push outside the transaction, recording every
//    target in notification_deliveries (targets already SENT are skipped on
//    retries);
// 3. mark the event SENT, or RETRY with backoff when a channel failed
//    temporarily (FAILED after the last attempt).
export async function processOutbox(
  db: Database,
  now: Date = new Date(),
  limit = 100,
): Promise<JobResult> {
  let processed = 0;
  for (; processed < limit; processed += 1) {
    let claimedId: string | null = null;
    try {
      const claimed = await db.transaction(async (tx) => {
        const row = await claimDueOutbox(tx, now);
        if (!row) return null;
        claimedId = row.id;
        const content = await buildContent(tx, row, now);
        const quiet = content ? await quietHoursOf(tx, row.recipientUserId) : null;
        const isQuiet = content ? isQuietAt(now, content.timeZone, quiet) : false;
        if (!content || (isQuiet && content.quiet === "skip")) {
          await finishOutbox(tx, row.id, "CANCELLED", now);
          return { row, content: null };
        }
        const notification = content.inApp
          ? await insertNotification(tx, {
              userId: row.recipientUserId,
              familyId: row.familyId,
              outboxId: row.id,
              type: row.eventType,
              title: content.title,
              occursAt: content.occursAt,
              link: content.link,
            })
          : null;
        const deferred = isQuiet && quiet !== null && content.quiet === "defer";
        if (deferred) {
          // The in-app copy is there now; Telegram and Web Push wait.
          await deferOutbox(
            tx,
            row.id,
            quietHoursEnd(now, content.timeZone, quiet),
            row.eventType === "SHOPPING_ADDED" ? { until: now.toISOString() } : undefined,
          );
        } else {
          await markOutboxProcessing(tx, row.id, now);
        }
        if (notification && row.familyId) {
          await notifyFamily(tx, {
            familyId: row.familyId,
            entity: "notification",
            id: notification.id,
            op: "created",
            userId: row.recipientUserId,
          });
        }
        return { row, content: deferred ? null : content };
      });
      if (!claimed) break;
      if (!claimed.content) continue;

      const { transientFailures } = await deliverToChannels(db, claimed.row, claimed.content, now);
      if (transientFailures > 0) {
        await failOutboxAttempt(db, claimed.row.id, "CHANNEL_DELIVERY_FAILED", now);
      } else {
        await finishOutbox(db, claimed.row.id, "SENT", now);
      }
    } catch (error) {
      if (!claimedId) throw error;
      getLogger().warn({ err: error, outboxId: claimedId }, "notification delivery failed");
      await failOutboxAttempt(
        db,
        claimedId,
        error instanceof Error ? error.name : "UNKNOWN_ERROR",
        now,
      );
    }
  }
  return { processed };
}

const t = createTranslator({ locale: "ru", messages });

function formatWhen(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(date);
}

async function deliverToChannels(
  db: Database,
  row: NotificationOutboxRow,
  content: Content,
  now: Date,
): Promise<{ transientFailures: number }> {
  let transientFailures = 0;
  const userId = row.recipientUserId;
  const typeLabel = t(`Notifications.types.${row.eventType}`);
  const when = content.occursAt ? formatWhen(content.occursAt, content.timeZone) : null;
  const appUrl = getServerEnv().NEXT_PUBLIC_APP_URL;
  const absoluteLink = new URL(content.link, appUrl).toString();

  const record = (
    channel: NotificationChannel,
    target: string,
    status: "SENT" | "FAILED",
    errorCode: string | null,
    providerMessageId: string | null = null,
  ) =>
    recordDelivery(db, {
      outboxId: row.id,
      recipientUserId: userId,
      channel,
      target,
      status,
      errorCode,
      providerMessageId,
      now,
    });

  // Telegram: only users who linked the bot and have not blocked it.
  if (isTelegramConfigured() && (await isChannelEnabled(db, userId, "TELEGRAM"))) {
    const connection = await findConnectionByUser(db, userId);
    if (connection && !connection.blockedAt) {
      const target = String(connection.chatId);
      if (!(await findSentDelivery(db, { outboxId: row.id, channel: "TELEGRAM", target }))) {
        const text =
          content.text ??
          (when
            ? t("Bot.notificationAt", {
                type: `<b>${typeLabel}</b>`,
                title: escapeHtml(content.title),
                when,
              })
            : t("Bot.notification", {
                type: `<b>${typeLabel}</b>`,
                title: escapeHtml(content.title),
              }));
        // Telegram accepts only public URLs in buttons.
        const keyboard: InlineKeyboard = [
          ...(content.keyboard ?? []),
          ...(appUrl.startsWith("https://") ? [[{ text: t("Bot.open"), url: absoluteLink }]] : []),
        ];
        try {
          const sent = await sendMessage(
            connection.chatId,
            text,
            keyboard.length > 0 ? keyboard : undefined,
          );
          await record("TELEGRAM", target, "SENT", null, String(sent.message_id));
        } catch (error) {
          if (error instanceof TelegramApiError) {
            if (error.chatUnavailable) {
              await updateConnection(db, connection.id, { blockedAt: now });
            } else if (error.retryAfter !== null || error.errorCode >= 500) {
              transientFailures += 1;
            }
            await record("TELEGRAM", target, "FAILED", `TELEGRAM_${error.errorCode}`);
          } else {
            transientFailures += 1;
            await record("TELEGRAM", target, "FAILED", "TELEGRAM_NETWORK");
          }
        }
      }
    }
  }

  // Web Push: every active subscription of the user.
  if (isPushConfigured() && (await isChannelEnabled(db, userId, "WEB_PUSH"))) {
    for (const subscription of await listActivePushSubscriptions(db, userId)) {
      const target = subscription.id;
      if (await findSentDelivery(db, { outboxId: row.id, channel: "WEB_PUSH", target })) continue;
      const result = await sendPush(subscription, {
        title: content.push?.title ?? typeLabel,
        body: content.push?.body ?? (when ? [content.title, when].join("\n") : content.title),
        url: content.link,
        tag: row.id,
      });
      if (result.ok) {
        await record("WEB_PUSH", target, "SENT", null);
        continue;
      }
      if (result.gone) {
        await deactivatePushSubscription(db, { id: subscription.id, errorCode: result.errorCode });
      } else {
        await setPushError(db, subscription.id, result.errorCode);
      }
      if (result.transient) transientFailures += 1;
      await record("WEB_PUSH", target, "FAILED", result.errorCode);
    }
  }

  if (transientFailures > 0) {
    getLogger().warn(
      { outboxId: row.id, transientFailures },
      "notification channel delivery failed",
    );
  }
  return { transientFailures };
}

// Used by tests and the worker: one pass of every job.
export async function runNotificationJobs(db: Database, now: Date = new Date()) {
  await scheduleBirthdayReminders(db, now);
  const reminders = await processEventReminders(db, now);
  const scheduled = await processScheduledNotifications(db, now);
  const outbox = await processOutbox(db, now);
  return {
    reminders: reminders.processed,
    scheduled: scheduled.processed,
    outbox: outbox.processed,
  };
}

async function quietHoursOf(db: DbExecutor, userId: string): Promise<QuietHours | null> {
  const settings = await findNotificationSettings(db, userId);
  // No settings row: the column defaults (quiet hours on).
  if (!settings) return { start: DEFAULT_QUIET_START, end: DEFAULT_QUIET_END };
  return settings.quietHoursEnabled ? { start: settings.quietStart, end: settings.quietEnd } : null;
}
