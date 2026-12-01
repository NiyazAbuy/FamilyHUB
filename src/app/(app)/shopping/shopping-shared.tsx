"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";

import { cn } from "cn";

import type { ClientErrorCode } from "@/lib/api/client";
import { UNIT_CODES, type UnitCode } from "@/lib/shopping";

const SECTIONS = [
  { key: "lists", href: "/shopping" },
  { key: "templates", href: "/shopping/templates" },
  { key: "catalog", href: "/shopping/catalog" },
  { key: "history", href: "/shopping/history" },
] as const;

// Secondary navigation inside "Покупки".
export function ShoppingTabs() {
  const t = useTranslations("Shopping.sections");
  const pathname = usePathname();
  const activeKey =
    SECTIONS.slice(1).find((section) => pathname.startsWith(section.href))?.key ?? "lists";

  return (
    <nav aria-label={t("lists")} className="-mx-1 overflow-x-auto">
      <ul className="flex min-w-max gap-1 px-1">
        {SECTIONS.map((section) => {
          const active = section.key === activeKey;
          return (
            <li key={section.key}>
              <Link
                href={section.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground",
                )}
              >
                {t(section.key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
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
