import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getChannelStatus } from "@/server/services/channels.service";
import { getSettings } from "@/server/services/settings.service";

import { NotificationChannels } from "./notification-channels";
import { NotificationSettings } from "./notification-settings";

import { ThemePicker } from "./theme-picker";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Settings");
  return { title: t("title") };
}

export default async function SettingsPage() {
  const t = await getTranslations("Settings");

  return (
    <PageShell title={t("title")}>
      <Suspense fallback={<LoadingState />}>
        <SettingsContent />
      </Suspense>
    </PageShell>
  );
}

async function SettingsContent() {
  const t = await getTranslations("Settings");
  const tChannels = await getTranslations("Channels");
  const { user } = await requirePageAuth("/settings");
  const tNotifications = await getTranslations("NotificationSettings");
  const [channels, settings] = await Promise.all([
    getChannelStatus(getDb(), user.id),
    getSettings(getDb(), user.id),
  ]);

  return (
    <>
      <Card id="notifications">
        <CardHeader>
          <CardTitle>
            <h2>{tChannels("title")}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <NotificationChannels initial={channels} />
        </CardContent>
      </Card>
      <Card id="notification-schedule">
        <CardHeader>
          <CardTitle>
            <h2>{tNotifications("title")}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <NotificationSettings initial={settings.notifications} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("appearanceTitle")}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ThemePicker />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("languageTitle")}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-1">
          <p className="font-medium">{t("languageValue")}</p>
          <p className="text-sm text-muted-foreground">{t("languageHint")}</p>
        </CardContent>
      </Card>
    </>
  );
}
