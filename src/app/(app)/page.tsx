import {
  CalendarDays,
  ChevronRight,
  Clock,
  History,
  ListChecks,
  ShoppingCart,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { displayName } from "@/components/shared/user-avatar";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getMembers } from "@/server/services/families.service";
import { getTodayEvents } from "@/server/services/events.service";
import { getExpiringLots } from "@/server/services/inventory.service";
import { getActiveItemCount } from "@/server/services/shopping.service";
import { getTaskCounts } from "@/server/services/tasks.service";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("HomePage");
  return { title: t("title") };
}

export default async function HomePage() {
  const t = await getTranslations("HomePage");

  return (
    <PageShell title={t("title")}>
      <Suspense fallback={<LoadingState />}>
        <Dashboard />
      </Suspense>
    </PageShell>
  );
}

type ModuleCard = {
  key: "calendar" | "tasks" | "shopping" | "inventory" | "activity";
  href: string;
  icon: LucideIcon;
  // Sections not implemented yet show a "Скоро" badge.
  ready?: boolean;
};

// Summary cards from docs/DESIGN.md §6. Each module fills its card in its own
// phase; until then the card states plainly that the section is coming.
const MODULE_CARDS: readonly ModuleCard[] = [
  { key: "calendar", href: "/calendar", icon: CalendarDays, ready: true },
  { key: "tasks", href: "/tasks", icon: ListChecks, ready: true },
  { key: "shopping", href: "/shopping", icon: ShoppingCart, ready: true },
  { key: "inventory", href: "/inventory/expiring", icon: Clock, ready: true },
  { key: "activity", href: "/activity", icon: History },
];

async function Dashboard() {
  const t = await getTranslations("HomePage");
  const tCommon = await getTranslations("Common");
  const format = await getFormatter();
  const { user } = await requirePageAuth("/");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const db = getDb();
  const [members, shoppingCount, expiring, taskCounts, todayEvents] = await Promise.all([
    getMembers(db, user.id, active.id),
    getActiveItemCount(db, user.id, active.id),
    getExpiringLots(db, user.id, active.id),
    getTaskCounts(db, user.id, active.id),
    getTodayEvents(db, user.id, active.id),
  ]);
  const taskSummary = [
    taskCounts.overdue > 0 ? t("cards.tasks.overdue", { count: taskCounts.overdue }) : null,
    taskCounts.today > 0 ? t("cards.tasks.today", { count: taskCounts.today }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const counts: Partial<Record<ModuleCard["key"], number>> = {
    shopping: shoppingCount,
    inventory: expiring.lots.length,
    calendar: todayEvents.occurrences.length,
  };
  const name = user.firstName ?? displayName(user);
  const today = format.dateTime(new Date(), {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: active.timezone,
  });

  return (
    <>
      <section className="flex flex-col gap-1">
        <p className="text-lg font-medium">
          {name ? t("greeting", { name }) : t("greetingNoName")}
        </p>
        <p className="text-muted-foreground first-letter:uppercase">
          {t("today", { date: today })}
        </p>
      </section>

      <section
        aria-labelledby="family-card-title"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
      >
        <div className="min-w-0">
          <h2 id="family-card-title" className="truncate font-semibold">
            {active.name}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("family.members", { count: members.length })}
          </p>
        </div>
        <Link
          href="/family"
          className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-primary outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <UserPlus aria-hidden className="size-4" />
          {t("family.invite")}
        </Link>
      </section>

      <ul className="grid gap-3 sm:grid-cols-2">
        {MODULE_CARDS.map(({ key, href, icon: Icon, ready }) => (
          <li key={key}>
            <Link
              href={href}
              className="group flex h-full min-h-28 flex-col gap-3 rounded-xl border bg-card p-4 transition-colors outline-none hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="flex items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                  <Icon aria-hidden className="size-5" />
                </span>
                <span className="min-w-0 flex-1 truncate font-semibold">
                  {t(`cards.${key}.title`)}
                </span>
                <ChevronRight
                  aria-hidden
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                />
              </span>
              {key === "shopping" || key === "inventory" || key === "calendar" ? (
                <span
                  className={
                    (counts[key] ?? 0) > 0 ? "text-sm font-medium" : "text-sm text-muted-foreground"
                  }
                >
                  {(counts[key] ?? 0) > 0
                    ? t(`cards.${key}.count`, { count: counts[key] ?? 0 })
                    : t(`cards.${key}.empty`)}
                </span>
              ) : key === "tasks" ? (
                <span
                  className={
                    taskSummary ? cnTasks(taskCounts.overdue > 0) : "text-sm text-muted-foreground"
                  }
                >
                  {taskSummary || t("cards.tasks.empty")}
                </span>
              ) : (
                <span className="text-sm text-muted-foreground">{t(`cards.${key}.empty`)}</span>
              )}
              {!ready && (
                <span className="mt-auto self-start rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
                  {tCommon("soon")}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function cnTasks(overdue: boolean) {
  return overdue ? "text-sm font-medium text-destructive" : "text-sm font-medium";
}
