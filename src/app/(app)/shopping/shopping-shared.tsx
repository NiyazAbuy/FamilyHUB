"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";

import { cn } from "cn";

import type { ClientErrorCode } from "@/lib/api/client";
import { SHOPPING_LIST_COOKIE, UNIT_CODES, type UnitCode } from "@/lib/shopping";

// Back to the shopping list from templates, catalog, history and all lists.
export function ShoppingBackLink() {
  const t = useTranslations("Shopping.menu");
  return (
    <Link
      href="/shopping"
      className="-ml-2 inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg px-2 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <ArrowLeft aria-hidden className="size-4" />
      {t("back")}
    </Link>
  );
}

export function useQuantityFormatter() {
  const format = useFormatter();
  const t = useTranslations("Shopping.units");
  return (quantity: string | null, unit: UnitCode | null) => {
    if (quantity === null) return "";
    const number = format.number(Number(quantity), { maximumFractionDigits: 3 });
    return unit ? `${number} ${t(unit)}` : number;
  };
}

export function UnitSelect({
  id,
  value,
  onChange,
  disabled,
  className,
}: {
  id: string;
  value: UnitCode | null;
  onChange: (value: UnitCode | null) => void;
  disabled?: boolean;
  className?: string;
}) {
  const t = useTranslations("Shopping");
  return (
    <select
      id={id}
      value={value ?? ""}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value ? (event.target.value as UnitCode) : null)}
      className={cn(selectClass, className)}
    >
      <option value="">{t("unitNone")}</option>
      {UNIT_CODES.map((unit) => (
        <option key={unit} value={unit}>
          {t(`units.${unit}`)}
        </option>
      ))}
    </select>
  );
}

export const selectClass =
  "h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 md:text-sm";

const KNOWN_REASONS = [
  "LIST_ARCHIVED",
  "ITEM_CANCELLED",
  "ITEM_PURCHASED",
  "PRODUCT_NOT_FOUND",
  "CATEGORY_NOT_FOUND",
  "LIST_EMPTY",
  "DUPLICATE_NAME",
  "IDEMPOTENCY_KEY_REUSED",
  "ALREADY_IN_INVENTORY",
  "ALREADY_RECORDED",
  "NOTHING_TO_RECORD",
  "NOT_PURCHASED",
] as const;
type KnownReason = (typeof KNOWN_REASONS)[number];

function isKnownReason(reason: string): reason is KnownReason {
  return (KNOWN_REASONS as readonly string[]).includes(reason);
}

// Localized message for a failed request: a business reason when present,
// otherwise the generic text for the error code.
export function useErrorMessage() {
  const tReasons = useTranslations("Shopping.reasons");
  const tErrors = useTranslations("Errors");
  const tShopping = useTranslations("Shopping");
  return (code: ClientErrorCode, reason: string | null) => {
    if (reason && isKnownReason(reason)) return tReasons(reason);
    if (code === "CONFLICT") return tShopping("conflict");
    return tErrors(code);
  };
}

export function ErrorText({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {message}
    </p>
  );
}

export function rememberShoppingList(listId: string) {
  document.cookie = `${SHOPPING_LIST_COOKIE}=${listId}; path=/; max-age=31536000; samesite=lax`;
}

export function rememberedShoppingList(): string | null {
  const pair = document.cookie
    .split("; ")
    .find((entry) => entry.startsWith(`${SHOPPING_LIST_COOKIE}=`));
  return pair ? pair.slice(SHOPPING_LIST_COOKIE.length + 1) : null;
}
