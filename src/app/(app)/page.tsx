import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState } from "@/components/shared/page-shell";
import { TODAY_UPCOMING_DAYS } from "@/lib/calendar";
import { addDays } from "@/lib/inventory";
import { SHOPPING_LIST_COOKIE } from "@/lib/shopping";
import { todayIn } from "@/lib/tasks";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getEvents } from "@/server/services/events.service";
import { getMembers } from "@/server/services/families.service";
import { getExpiringLots } from "@/server/services/inventory.service";
import { getReminders } from "@/server/services/reminders.service";
import { getShoppingList, getShoppingLists } from "@/server/services/shopping.service";
import { getTasks } from "@/server/services/tasks.service";

import { TodayView } from "./today-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("HomePage");
  return { title: t("title") };
}

// «Сегодня»: what needs attention now, what is coming up, what to buy
// (docs/DESIGN.md §6).
export default function HomePage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 py-4 md:gap-6 md:px-8 md:py-8">
      <Suspense fallback={<LoadingState />}>
        <Today />
      </Suspense>
    </div>
  );
}

async function Today() {
  const t = await getTranslations("HomePage");
  const format = await getFormatter();
  const { user } = await requirePageAuth("/");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const db = getDb();
  const today = todayIn(active.timezone);
  const [tasks, events, reminders, lists, expiring, members] = await Promise.all([
    getTasks(db, user.id, active.id, { view: "all", status: "open" }),
    getEvents(db, user.id, active.id, {
      from: today,
      to: addDays(today, TODAY_UPCOMING_DAYS),
    }),
    getReminders(db, user.id, active.id),
    getShoppingLists(db, user.id, active.id, "ACTIVE"),
    getExpiringLots(db, user.id, active.id),
    getMembers(db, user.id, active.id),
  ]);

  // The list «Покупки» opens on.
  const remembered = (await cookies()).get(SHOPPING_LIST_COOKIE)?.value;
  const list = lists.find((item) => item.id === remembered) ?? lists[0] ?? null;
  const shopping = list ? await getShoppingList(db, user.id, list.id) : null;

  const dateLabel = format.dateTime(new Date(), {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: active.timezone,
  });

  return (
    <>
      <header className="flex flex-col gap-0.5">
        <h1 className="text-xl font-semibold tracking-tight md:text-2xl">{t("title")}</h1>
        <p className="text-sm text-muted-foreground first-letter:uppercase">{dateLabel}</p>
      </header>
      <TodayView
        familyId={active.id}
        familyName={active.name}
        today={today}
        tasks={tasks.tasks}
        occurrences={events.occurrences}
        reminders={reminders}
        shoppingList={
          shopping
            ? {
                id: shopping.list.id,
                title: shopping.list.title,
                items: shopping.items.filter((item) => item.status === "ACTIVE"),
              }
            : null
        }
        expiringCount={expiring.lots.length}
        memberCount={members.length}
      />
    </>
  );
}
