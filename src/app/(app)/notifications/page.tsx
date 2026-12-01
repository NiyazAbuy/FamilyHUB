import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getNotifications } from "@/server/services/notifications.service";

import { NotificationsView } from "./notifications-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Notifications");
  return { title: t("title") };
}

export default async function NotificationsPage() {
  const t = await getTranslations("Notifications");

  return (
    <PageShell title={t("title")}>
      <Suspense fallback={<LoadingState />}>
        <NotificationsContent />
      </Suspense>
    </PageShell>
  );
}

async function NotificationsContent() {
  const { user } = await requirePageAuth("/notifications");
  const data = await getNotifications(getDb(), user.id);
  return <NotificationsView initial={data} />;
}
