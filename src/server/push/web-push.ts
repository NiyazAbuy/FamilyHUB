import "server-only";

// web-push 4 is an ES module without a default export; a namespace import
// works under Next.js, tsx and the esbuild worker bundle alike.
import * as webpush from "web-push";

import { getServerEnv } from "@/server/env";

export type PushPayload = { title: string; body: string; url: string; tag: string };

export type PushResult =
  { ok: true } | { ok: false; gone: boolean; transient: boolean; errorCode: string };

type Sender = typeof webpush.sendNotification;
let sender: Sender = (...args) => webpush.sendNotification(...args);

// Tests replace the sender to avoid calling push services.
export function setPushSender(next: Sender | null) {
  sender = next ?? ((...args) => webpush.sendNotification(...args));
}

export async function sendPush(
  subscription: { endpoint: string; p256dh: string; authSecret: string },
  payload: PushPayload,
): Promise<PushResult> {
  const env = getServerEnv();
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) {
    return { ok: false, gone: false, transient: false, errorCode: "PUSH_NOT_CONFIGURED" };
  }
  try {
    await sender(
      {
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.authSecret },
      },
      JSON.stringify(payload),
      {
        TTL: 6 * 60 * 60,
        timeout: 10_000,
        vapidDetails: {
          subject: env.VAPID_SUBJECT,
          publicKey: env.VAPID_PUBLIC_KEY,
          privateKey: env.VAPID_PRIVATE_KEY,
        },
      },
    );
    return { ok: true };
  } catch (error) {
    const status =
      typeof error === "object" && error !== null && "statusCode" in error
        ? Number((error as { statusCode: unknown }).statusCode)
        : 0;
    // 404/410: the subscription expired or was revoked.
    if (status === 404 || status === 410) {
      return { ok: false, gone: true, transient: false, errorCode: `PUSH_${status}` };
    }
    // 4xx other than rate limiting will not succeed on retry.
    const transient = status === 0 || status === 429 || status >= 500;
    return {
      ok: false,
      gone: false,
      transient,
      errorCode: status ? `PUSH_${status}` : "PUSH_NETWORK",
    };
  }
}
