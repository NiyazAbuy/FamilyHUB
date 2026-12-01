"use client";

import { ChevronsUpDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";

import { cn } from "cn";

import { apiRequest, errorCodeOf, type ClientErrorCode } from "@/lib/api/client";

type FamilyOption = { id: string; name: string };

// Shows the active family; with several families it becomes a native select,
// which is accessible and works well on touch devices.
export function FamilySwitcher({
  activeId,
  families,
  className,
  compact = false,
}: {
  activeId: string;
  families: FamilyOption[];
  className?: string;
  // In the mobile top bar the label is visually hidden to save space.
  compact?: boolean;
}) {
  const t = useTranslations("Shell");
  const tErrors = useTranslations("Errors");
  const router = useRouter();
  const selectId = useId();
  const [selected, setSelected] = useState(activeId);
  const [error, setError] = useState<ClientErrorCode | null>(null);
  const [saving, setSaving] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const active = families.find((family) => family.id === activeId);

  if (families.length < 2) {
    return (
      <div className={cn("min-w-0", className)}>
        <p className={cn("text-xs text-muted-foreground", compact && "sr-only")}>
          {t("familyLabel")}
        </p>
        <p className="truncate text-sm font-semibold">{active?.name}</p>
      </div>
    );
  }

  async function onChange(familyId: string) {
    const previous = selected;
    setSelected(familyId);
    setSaving(true);
    setError(null);
    try {
      await apiRequest("/session/active-family", { method: "PUT", body: { familyId } });
      startTransition(() => router.refresh());
    } catch (err) {
      setSelected(previous);
      setError(errorCodeOf(err));
    } finally {
      setSaving(false);
    }
  }

  const busy = saving || refreshing;

  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label
        htmlFor={selectId}
        className={cn("text-xs text-muted-foreground", compact && "sr-only")}
      >
        {t("familyLabel")}
      </label>
      <div className="relative">
        <select
          id={selectId}
          value={selected}
          disabled={busy}
          aria-busy={busy}
          onChange={(event) => onChange(event.target.value)}
          className="h-11 w-full min-w-0 appearance-none truncate rounded-lg border border-input bg-background pr-9 pl-3 text-sm font-semibold outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
        >
          {families.map((family) => (
            <option key={family.id} value={family.id}>
              {family.name}
            </option>
          ))}
        </select>
        <ChevronsUpDown
          aria-hidden
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {tErrors(error)}
        </p>
      )}
    </div>
  );
}
