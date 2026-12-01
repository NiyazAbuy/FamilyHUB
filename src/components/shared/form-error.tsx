"use client";

import { useTranslations } from "next-intl";

import type { ClientErrorCode } from "@/lib/api/client";

// Shows a localized message for an API error code next to a form.
export function FormError({ code }: { code: ClientErrorCode | null }) {
  const t = useTranslations("Errors");
  if (!code) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {t(code)}
    </p>
  );
}
