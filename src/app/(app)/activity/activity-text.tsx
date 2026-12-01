"use client";

import { useFormatter, useTranslations } from "next-intl";

import { UNIT_CODES, type UnitCode } from "@/lib/shopping";
import type { ActivityEntryDto } from "@/server/services/activity.service";

// Human-readable Russian text of a history entry (metadata holds titles,
// amounts and quantities only).
export function useActivityText() {
  const t = useTranslations("Activity");
  const tUnits = useTranslations("Shopping.units");
  const format = useFormatter();

  return (entry: ActivityEntryDto) => {
    const meta = entry.metadata;
    const unit =
      meta.unit && (UNIT_CODES as readonly string[]).includes(meta.unit)
        ? tUnits(meta.unit as UnitCode)
        : "";
    const quantity = meta.quantity
      ? `${format.number(Number(meta.quantity), { maximumFractionDigits: 3 })}${unit ? ` ${unit}` : ""}`
      : "";
    const amount =
      meta.amount && meta.currency
        ? format.number(Number(meta.amount), {
            style: "currency",
            currency: meta.currency,
            maximumFractionDigits: 2,
          })
        : "";
    const text = t(`actions.${entry.action}`, {
      title: meta.title ?? "",
      quantity,
      amount,
      assignees: meta.assignees ?? "",
    });
    return meta.category ? `${text} · ${meta.category}` : text;
  };
}

export function ActivityLatest({ entry }: { entry: ActivityEntryDto }) {
  const t = useTranslations("HomePage.cards.activity");
  const tActivity = useTranslations("Activity");
  const text = useActivityText();
  return (
    <span className="line-clamp-2 text-sm font-medium">
      {t("latest", {
        actor: entry.actorName ?? tActivity("unknownActor"),
        action: text(entry),
      })}
    </span>
  );
}
