import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { todayIn } from "@/lib/tasks";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getReminders } from "@/server/services/reminders.service";

import { RemindersView } from "./reminders-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Reminders");
  return { title: t("title") };
}

export default async function RemindersPage() {
  const t = await getTranslations("Reminders");

  return (
    <PageShell title={t("title")} description={t("description")}>
      <Suspense fallback={<LoadingState />}>
        <RemindersContent />
      </Suspense>
    </PageShell>
  );
}

async function RemindersContent() {
  const { user } = await requirePageAuth("/reminders");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const reminders = await getReminders(getDb(), user.id, active.id);
  return (
    <RemindersView
      familyId={active.id}
      today={todayIn(active.timezone)}
      initialReminders={reminders}
    />
  );
}
