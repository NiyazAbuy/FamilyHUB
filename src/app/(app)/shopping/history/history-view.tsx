"use client";

import { History } from "lucide-react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import { EmptyState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { apiRequestWithMeta, errorCodeOf } from "@/lib/api/client";
import type { PurchaseHistoryEntryDto } from "@/server/services/shopping.service";

import { ErrorText, useErrorMessage, useQuantityFormatter } from "../shopping-shared";

export function HistoryView({
  familyId,
  timezone,
  initialEntries,
  initialCursor,
}: {
  familyId: string;
  timezone: string;
  initialEntries: PurchaseHistoryEntryDto[];
  initialCursor: string | null;
}) {
  const t = useTranslations("Shopping.history");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const formatQuantity = useQuantityFormatter();
  const errorMessage = useErrorMessage();

  const [entries, setEntries] = useState(initialEntries);
  const [cursor, setCursor] = useState(initialCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadMore() {
    if (!cursor) return;
    setLoading(true);
    setError(null);
    try {
      const { data, meta } = await apiRequestWithMeta<
        PurchaseHistoryEntryDto[],
        { nextCursor: string | null }
      >(`/families/${familyId}/purchases?before=${encodeURIComponent(cursor)}`);
      setEntries((current) => [...current, ...data]);
      setCursor(meta.nextCursor);
    } catch (err) {
      setError(errorMessage(errorCodeOf(err), null));
    } finally {
      setLoading(false);
    }
  }

  if (entries.length === 0) {
    return (
      <EmptyState icon={History} title={t("emptyTitle")} description={t("emptyDescription")} />
    );
  }

  // Group by calendar day in the family's time zone.
  const dayKey = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: "long", timeZone: timezone });
  const days: Array<{ day: string; entries: PurchaseHistoryEntryDto[] }> = [];
  for (const entry of entries) {
    const day = dayKey(entry.purchasedAt);
    const last = days.at(-1);
    if (last && last.day === day) last.entries.push(entry);
    else days.push({ day, entries: [entry] });
  }

  return (
    <>
      {days.map(({ day, entries: dayEntries }) => (
        <section key={day} className="flex flex-col gap-2">
          <h2 className="px-1 text-sm font-semibold text-muted-foreground">{day}</h2>
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {dayEntries.map((entry) => (
              <li key={entry.id} className="flex items-start gap-3 px-4 py-3">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="font-medium break-words">{entry.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {format.dateTime(new Date(entry.purchasedAt), {
                      timeStyle: "short",
                      timeZone: timezone,
                    })}
                    {entry.purchasedByName && ` · ${t("by", { name: entry.purchasedByName })}`}
                    {entry.listId && entry.listTitle && (
                      <>
                        {" · "}
                        <Link
                          href={`/shopping/${entry.listId}`}
                          className="underline underline-offset-2 hover:text-foreground"
                        >
                          {t("inList", { title: entry.listTitle })}
                        </Link>
                      </>
                    )}
                  </span>
                </span>
                <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                  {formatQuantity(entry.quantity, entry.unit)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <ErrorText message={error} />
      {cursor && (
        <Button
          variant="outline"
          className="h-11 self-center px-6"
          disabled={loading}
          onClick={loadMore}
        >
          {loading ? tCommon("loading") : tCommon("loadMore")}
        </Button>
      )}
    </>
  );
}
