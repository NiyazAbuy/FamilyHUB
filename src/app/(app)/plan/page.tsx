import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { PLAN_FEED_DAYS } from "@/lib/calendar";
import { addDays } from "@/lib/inventory";
import { todayIn } from "@/lib/tasks";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getEvents } from "@/server/services/events.service";
import { getMembers } from "@/server/services/families.service";
import { getReminders } from "@/server/services/reminders.service";
import { getTasks } from "@/server/services/tasks.service";

import { PlanView } from "./plan-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Plan");
  return { title: t("title") };
}

// «План»: tasks, calendar events, birthdays and personal reminders together,
// as a feed by day or as a month (docs/DESIGN.md §4).
export default async function PlanPage({ searchParams }: PageProps<"/plan">) {
  const t = await getTranslations("Plan");

  return (
    <PageShell title={t("title")}>
      <Suspense fallback={<LoadingState />}>
        <PlanContent searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}

async function PlanContent({ searchParams }: Pick<PageProps<"/plan">, "searchParams">) {
  const { user } = await requirePageAuth("/plan");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");
  const { view } = await searchParams;

  const db = getDb();
  const today = todayIn(active.timezone);
  const [tasks, events, reminders, members] = await Promise.all([
    getTasks(db, user.id, active.id, { view: "all", status: "open" }),
    getEvents(db, user.id, active.id, { from: today, to: addDays(today, PLAN_FEED_DAYS - 1) }),
    getReminders(db, user.id, active.id),
    getMembers(db, user.id, active.id),
  ]);

  return (
    <PlanView
      familyId={active.id}
      currentUserId={user.id}
      members={members}
      initialMode={view === "month" ? "month" : "feed"}
      initialTasks={tasks}
      initialToday={events.today}
      initialOccurrences={events.occurrences}
      initialReminders={reminders}
    />
  );
}
