import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { rangeFor } from "@/lib/calendar";
import { todayIn } from "@/lib/tasks";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getEvents } from "@/server/services/events.service";
import { getMembers } from "@/server/services/families.service";

import { CalendarView } from "./calendar-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Calendar");
  return { title: t("title") };
}

export default async function CalendarPage() {
  const t = await getTranslations("Calendar");

  return (
    <PageShell title={t("title")} description={t("description")}>
      <Suspense fallback={<LoadingState />}>
        <CalendarContent />
      </Suspense>
    </PageShell>
  );
}

async function CalendarContent() {
  const { user } = await requirePageAuth("/calendar");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const db = getDb();
  const today = todayIn(active.timezone);
  const [data, members] = await Promise.all([
    getEvents(db, user.id, active.id, rangeFor("month", today)),
    getMembers(db, user.id, active.id),
  ]);
  return (
    <CalendarView
      familyId={active.id}
      currentUserId={user.id}
      members={members}
      initialToday={data.today}
      initialOccurrences={data.occurrences}
    />
  );
}
