"use client";

import { Plus } from "lucide-react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

import { cn } from "cn";

import { kindForPath, type QuickAddKind } from "./quick-add-kind";

export { QUICK_ADD_KINDS, type QuickAddKind } from "./quick-add-kind";

type QuickAddState = { open: boolean; kind: QuickAddKind };

type QuickAddContextValue = {
  state: QuickAddState;
  openQuickAdd: (kind: QuickAddKind) => void;
  setOpen: (open: boolean) => void;
  setKind: (kind: QuickAddKind) => void;
};

const QuickAddContext = createContext<QuickAddContextValue | null>(null);

// The «＋» button opens one add sheet from every screen (docs/DESIGN.md §7).
// The provider wraps the shell; the sheet itself is rendered by
// QuickAddHost once the active family is known.
export function QuickAddProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<QuickAddState>({ open: false, kind: "item" });
  const value = useMemo<QuickAddContextValue>(
    () => ({
      state,
      openQuickAdd: (kind) => setState({ open: true, kind }),
      setOpen: (open) => setState((current) => ({ ...current, open })),
      setKind: (kind) => setState((current) => ({ ...current, kind })),
    }),
    [state],
  );
  return <QuickAddContext value={value}>{children}</QuickAddContext>;
}

export function useQuickAdd(): QuickAddContextValue {
  const context = useContext(QuickAddContext);
  if (!context) throw new Error("useQuickAdd must be used inside QuickAddProvider");
  return context;
}

// The round button in the middle of the mobile bottom bar. The pathname comes
// from the navigation, which also renders without one inside a Suspense fallback.
export function QuickAddNavButton({ pathname }: { pathname: string }) {
  const t = useTranslations("Nav");
  const { openQuickAdd } = useQuickAdd();
  return (
    <button
      type="button"
      onClick={() => openQuickAdd(kindForPath(pathname))}
      aria-label={t("add")}
      className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95"
    >
      <Plus aria-hidden className="size-6" strokeWidth={2.25} />
    </button>
  );
}

// The "Добавить" button at the top of the desktop sidebar.
export function QuickAddSidebarButton({ className }: { className?: string }) {
  const t = useTranslations("Nav");
  const pathname = usePathname();
  const { openQuickAdd } = useQuickAdd();
  return (
    <button
      type="button"
      onClick={() => openQuickAdd(kindForPath(pathname))}
      className={cn(
        "flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50",
        className,
      )}
    >
      <Plus aria-hidden className="size-4.5" strokeWidth={2.25} />
      {t("add")}
    </button>
  );
}
