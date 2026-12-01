"use client";

import { ChevronRight, Leaf } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { EmptyState } from "@/components/shared/states";
import { apiRequest, errorCodeOf } from "@/lib/api/client";
import type { ExpiringLotDto } from "@/server/services/inventory.service";

import { ErrorText, useErrorMessage, useQuantityFormatter } from "../../shopping/shopping-shared";
import { ExpiryBadge } from "../inventory-shared";

export function ExpiringView({
  familyId,
  initialLots,
}: {
  familyId: string;
  initialLots: ExpiringLotDto[];
}) {
  const t = useTranslations("Inventory.expiring");
  const formatQuantity = useQuantityFormatter();
  const errorMessage = useErrorMessage();
  const [lots, setLots] = useState(initialLots);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const result = await apiRequest<{ lots: ExpiringLotDto[] }>(
        `/families/${familyId}/inventory/expiring`,
      );
      setLots(result.lots);
    } catch (err) {
      setError(errorMessage(errorCodeOf(err), null));
    }
  }, [familyId, errorMessage]);

  useFamilyEvents(familyId, {
    onChange: (event) => {
      if (event.entity === "inventory") void refresh();
    },
    onReconnect: () => void refresh(),
  });

  if (lots.length === 0) {
    return (
      <>
        <ErrorText message={error} />
        <EmptyState icon={Leaf} title={t("emptyTitle")} description={t("emptyDescription")} />
      </>
    );
  }

  const groups = [
    { key: "expired", title: t("expiredTitle"), lots: lots.filter((l) => l.expiry === "EXPIRED") },
    { key: "soon", title: t("soonTitle"), lots: lots.filter((l) => l.expiry !== "EXPIRED") },
  ].filter((group) => group.lots.length > 0);

  return (
    <>
      <ErrorText message={error} />
      {groups.map((group) => (
        <section key={group.key} className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">
            {group.title} ({group.lots.length})
          </h2>
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {group.lots.map((lot) => (
              <li key={lot.lotId}>
                <Link
                  href={`/inventory/${lot.productId}`}
                  className="flex min-h-14 items-center gap-3 px-4 py-2 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="font-medium break-words">{lot.name}</span>
                    <ExpiryBadge state={lot.expiry} date={lot.expiresOn} className="self-start" />
                  </span>
                  <span className="shrink-0 text-sm font-semibold tabular-nums">
                    {formatQuantity(lot.quantityRemaining, lot.unit)}
                  </span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
