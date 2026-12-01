"use client";

import {
  CalendarDays,
  History,
  ListChecks,
  NotebookPen,
  Package,
  ShoppingCart,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { EmptyState } from "@/components/shared/states";
import { displayName } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, errorCodeOf } from "@/lib/api/client";
import { ACTIVITY_SECTIONS, type ActivitySection } from "@/lib/activity";
import { localParts } from "@/lib/calendar";
import type { MemberDto } from "@/server/services/families.service";
import type { ActivityEntryDto } from "@/server/services/activity.service";

import { ErrorText, selectClass } from "../shopping/shopping-shared";

import { useActivityText } from "./activity-text";

const ICONS: Record<string, LucideIcon> = {
  family: Users,
  shopping_list: ShoppingCart,
  shopping_item: ShoppingCart,
  inventory: Package,
  task: ListChecks,
  event: CalendarDays,
  expense: Wallet,
  budget: Wallet,
  note: NotebookPen,
};

type Page = { entries: ActivityEntryDto[]; nextCursor: string | null };

export function ActivityView({
  familyId,
  timeZone,
  members,
  initialPage,
}: {
  familyId: string;
  timeZone: string;
  members: MemberDto[];
  initialPage: Page;
}) {
  const t = useTranslations("Activity");
  const tErrors = useTranslations("Errors");
  const format = useFormatter();
  const text = useActivityText();
  const [entries, setEntries] = useState(initialPage.entries);
  const [cursor, setCursor] = useState(initialPage.nextCursor);
  const [section, setSection] = useState<ActivitySection | "">("");
  const [actorId, setActorId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const load = useCallback(
    async (after: string | null) => {
      const params = new URLSearchParams();
      if (section) params.set("section", section);
      if (actorId) params.set("actorId", actorId);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (after) params.set("cursor", after);
      setPending(true);
      try {
        const page = await apiRequest<Page>(`/families/${familyId}/activity?${params}`);
        setEntries((current) => (after ? [...current, ...page.entries] : page.entries));
        setCursor(page.nextCursor);
        setError(null);
      } catch (err) {
        setError(tErrors(errorCodeOf(err)));
      } finally {
        setPending(false);
      }
    },
    [familyId, section, actorId, from, to, tErrors],
  );

  useEffect(() => {
    const timer = setTimeout(() => void load(null), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when the filters change
  }, [section, actorId, from, to]);

  // Every recorded action also sends a change signal for its own section;
  // reload the first page when anything changes.
  useFamilyEvents(familyId, {
    onChange: () => void load(null),
    onReconnect: () => void load(null),
  });

  const filtered = section !== "" || actorId !== "" || from !== "" || to !== "";
  const days = new Map<string, ActivityEntryDto[]>();
  for (const entry of entries) {
    const day = localParts(new Date(entry.createdAt), timeZone).date;
    days.set(day, [...(days.get(day) ?? []), entry]);
  }

  return (
    <>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="activity-section">{t("sectionLabel")}</Label>
          <select
            id="activity-section"
            value={section}
            onChange={(e) => setSection(e.target.value as ActivitySection | "")}
            className={selectClass}
          >
            <option value="">{t("allSections")}</option>
            {ACTIVITY_SECTIONS.map((value) => (
              <option key={value} value={value}>
                {t(`sections.${value}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="activity-actor">{t("actorLabel")}</Label>
          <select
            id="activity-actor"
            value={actorId}
            onChange={(e) => setActorId(e.target.value)}
            className={selectClass}
          >
            <option value="">{t("allActors")}</option>
            {members.map((member) => (
              <option key={member.userId} value={member.userId}>
                {displayName(member)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="activity-from">{t("fromLabel")}</Label>
          <Input
            id="activity-from"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="h-11 text-base md:text-sm"
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="activity-to">{t("toLabel")}</Label>
          <Input
            id="activity-to"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="h-11 text-base md:text-sm"
          />
        </div>
      </div>

      <ErrorText message={error} />

      {entries.length === 0 ? (
        filtered ? (
          <p className="text-sm text-muted-foreground">{t("nothingFound")}</p>
        ) : (
          <EmptyState icon={History} title={t("emptyTitle")} description={t("emptyDescription")} />
        )
      ) : (
        [...days].map(([day, items]) => (
          <section key={day} className="flex flex-col gap-2">
            <h2 className="text-base font-semibold first-letter:uppercase">
              {format.dateTime(new Date(`${day}T00:00:00Z`), {
                weekday: "long",
                day: "numeric",
                month: "long",
                timeZone: "UTC",
              })}
            </h2>
            <ol className="flex flex-col gap-1 border-l pl-4">
              {items.map((entry) => {
                const Icon = ICONS[entry.entityType] ?? History;
                return (
                  <li key={entry.id} className="relative flex items-start gap-3 py-1.5">
                    <span className="absolute top-3 -left-[1.3rem] size-2 rounded-full bg-border" />
                    <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <span className="flex min-w-0 flex-col">
                      <span className="break-words">{text(entry)}</span>
                      <span className="text-xs text-muted-foreground">
                        {entry.actorName ?? t("unknownActor")}
                        {" · "}
                        <time dateTime={entry.createdAt}>
                          {localParts(new Date(entry.createdAt), timeZone).time}
                        </time>
                      </span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        ))
      )}

      {cursor && (
        <Button
          variant="outline"
          className="h-11 self-center px-5"
          disabled={pending}
          onClick={() => void load(cursor)}
        >
          {t("loadMore")}
        </Button>
      )}
    </>
  );
}
