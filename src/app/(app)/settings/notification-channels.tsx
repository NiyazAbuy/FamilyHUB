"use client";

import { BellRing, Send } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf } from "@/lib/api/client";
import type { ChannelStatusDto } from "@/server/services/channels.service";

type Channel = "TELEGRAM" | "WEB_PUSH";
type PushState = "unsupported" | "denied" | "off" | "on";

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = (value + "=".repeat((4 - (value.length % 4)) % 4))
    .replaceAll("-", "+")
    .replaceAll("_", "/");
  const binary = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function pushSupported() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

export function Toggle({
  checked,
  label,
  disabled,
  onChange,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <input
        type="checkbox"
        role="switch"
        className="size-5 accent-primary"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="text-sm">{label}</span>
    </label>
  );
}

export function NotificationChannels({ initial }: { initial: ChannelStatusDto }) {
  const t = useTranslations("Channels");
  const tCommon = useTranslations("Common");
  const tErrors = useTranslations("Errors");
  const format = useFormatter();
  const [status, setStatus] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [push, setPush] = useState<PushState>("off");

  const refresh = useCallback(async () => {
    try {
      setStatus(await apiRequest<ChannelStatusDto>("/me/channels"));
    } catch (err) {
      setError(tErrors(errorCodeOf(err)));
    }
  }, [tErrors]);

  // Detect this device's push state after mount (browser-only APIs).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let next: PushState = "off";
      if (!pushSupported()) next = "unsupported";
      else if (Notification.permission === "denied") next = "denied";
      else if (await currentSubscription()) next = "on";
      if (!cancelled) setPush(next);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // While waiting for /start in Telegram, check every few seconds.
  useEffect(() => {
    if (!linkUrl || status.telegram.connected) return;
    const timer = setInterval(() => void refresh(), 3000);
    const stop = setTimeout(() => clearInterval(timer), 10 * 60_000);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
  }, [linkUrl, status.telegram.connected, refresh]);

  async function run(action: () => Promise<unknown>) {
    setPending(true);
    setError(null);
    try {
      await action();
      await refresh();
    } catch (err) {
      setError(tErrors(errorCodeOf(err)));
    } finally {
      setPending(false);
    }
  }

  const setEnabled = (channel: Channel, enabled: boolean) =>
    run(() =>
      apiRequest("/me/notification-preferences", { method: "PUT", body: { channel, enabled } }),
    );

  async function connectTelegram() {
    // Open the tab synchronously so pop-up blockers allow it.
    const tab = window.open("about:blank", "_blank");
    await run(async () => {
      const { url } = await apiRequest<{ url: string }>("/me/telegram/link", { method: "POST" });
      setLinkUrl(url);
      if (tab) tab.location.href = url;
      else window.location.href = url;
    });
  }

  async function enablePush() {
    const publicKey = status.push.publicKey;
    if (!publicKey) return;
    await run(async () => {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setPush(permission === "denied" ? "denied" : "off");
        return;
      }
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToBytes(publicKey),
        }));
      await apiRequest("/me/push-subscriptions", { method: "POST", body: subscription.toJSON() });
      setPush("on");
    });
  }

  async function disablePush() {
    await run(async () => {
      const subscription = await currentSubscription();
      if (subscription) {
        await apiRequest("/me/push-subscriptions", {
          method: "DELETE",
          body: { endpoint: subscription.endpoint },
        });
        await subscription.unsubscribe();
      }
      setPush("off");
    });
  }

  const failureAt = (channel: Channel) => {
    const failure = status.failures.find((item) => item.channel === channel);
    return failure
      ? format.dateTime(new Date(failure.at), {
          day: "numeric",
          month: "long",
          hour: "2-digit",
          minute: "2-digit",
        })
      : null;
  };

  const telegram = status.telegram;
  const telegramFailure = failureAt("TELEGRAM");
  const pushFailure = failureAt("WEB_PUSH");

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">{t("description")}</p>

      <section className="flex flex-col gap-2" aria-labelledby="channel-telegram">
        <h3 id="channel-telegram" className="inline-flex items-center gap-2 font-semibold">
          <Send aria-hidden className="size-4 text-muted-foreground" />
          {t("telegramTitle")}
        </h3>
        {!telegram.configured ? (
          <p className="text-sm text-muted-foreground">{t("telegramNotConfigured")}</p>
        ) : telegram.connected ? (
          <>
            <p className="text-sm font-medium text-primary">{t("telegramConnected")}</p>
            {telegram.blocked && <p className="text-sm text-destructive">{t("telegramBlocked")}</p>}
            <Toggle
              checked={telegram.enabled}
              disabled={pending}
              label={t("channelEnabled")}
              onChange={(enabled) => void setEnabled("TELEGRAM", enabled)}
            />
            {telegramFailure && (
              <p className="text-xs text-muted-foreground">
                {t("lastFailure", { date: telegramFailure })}
              </p>
            )}
            <Button
              variant="outline"
              className="h-11 self-start px-4"
              disabled={pending}
              onClick={() => setConfirmUnlink(true)}
            >
              {t("telegramDisconnect")}
            </Button>
          </>
        ) : (
          <>
            <Button
              className="h-11 gap-2 self-start px-4"
              disabled={pending}
              onClick={() => void connectTelegram()}
            >
              <Send aria-hidden />
              {t("telegramConnect")}
            </Button>
            <p className="text-xs text-muted-foreground">{t("telegramConnectHint")}</p>
            {linkUrl && (
              <p role="status" className="flex flex-wrap items-center gap-2 text-sm">
                {t("telegramWaiting")}
                <a
                  href={linkUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-primary underline underline-offset-4"
                >
                  {t("telegramOpenAgain")}
                </a>
              </p>
            )}
          </>
        )}
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="channel-push">
        <h3 id="channel-push" className="inline-flex items-center gap-2 font-semibold">
          <BellRing aria-hidden className="size-4 text-muted-foreground" />
          {t("pushTitle")}
        </h3>
        {!status.push.configured ? (
          <p className="text-sm text-muted-foreground">{t("pushNotConfigured")}</p>
        ) : push === "unsupported" ? (
          <p className="text-sm text-muted-foreground">{t("pushUnsupported")}</p>
        ) : push === "denied" ? (
          <p className="text-sm text-muted-foreground">{t("pushDenied")}</p>
        ) : push === "on" ? (
          <>
            <p className="text-sm font-medium text-primary">{t("pushEnabled")}</p>
            <Toggle
              checked={status.push.enabled}
              disabled={pending}
              label={t("channelEnabled")}
              onChange={(enabled) => void setEnabled("WEB_PUSH", enabled)}
            />
            {pushFailure && (
              <p className="text-xs text-muted-foreground">
                {t("lastFailure", { date: pushFailure })}
              </p>
            )}
            <Button
              variant="outline"
              className="h-11 self-start px-4"
              disabled={pending}
              onClick={() => void disablePush()}
            >
              {t("pushDisable")}
            </Button>
          </>
        ) : (
          <Button
            className="h-11 gap-2 self-start px-4"
            disabled={pending}
            onClick={() => void enablePush()}
          >
            <BellRing aria-hidden />
            {t("pushEnable")}
          </Button>
        )}
      </section>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <ConfirmDialog
        open={confirmUnlink}
        onOpenChange={setConfirmUnlink}
        title={t("telegramDisconnectConfirm")}
        description={t("telegramDisconnectText")}
        confirmLabel={t("telegramDisconnect")}
        cancelLabel={tCommon("cancel")}
        destructive
        pending={pending}
        onConfirm={async () => {
          await run(() => apiRequest("/me/telegram", { method: "DELETE" }));
          setConfirmUnlink(false);
          setLinkUrl(null);
        }}
      />
    </div>
  );
}
