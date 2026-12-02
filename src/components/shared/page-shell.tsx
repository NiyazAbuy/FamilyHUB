import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { BrandLink } from "@/components/app-shell/app-shell";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <h1 className="text-xl font-semibold tracking-tight text-balance md:text-2xl">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

// Content frame for pages inside the application shell. Compact on phones:
// content starts right under a short heading (docs/DESIGN.md §10).
export function PageShell({
  title,
  description,
  actions,
  back,
  children,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  // A back link shown above the heading.
  back?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 py-4 md:gap-6 md:px-8 md:py-8">
      {back && <div className="-mb-2 md:-mb-4">{back}</div>}
      <PageHeader title={title} description={description} actions={actions} />
      {children}
    </div>
  );
}

// Frame for pages outside the shell: login, onboarding, invitations.
export function PublicPageShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-5 md:py-10">
      <BrandLink />
      <main className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
        {children}
      </main>
    </div>
  );
}

export async function LoadingState({ label }: { label?: string }) {
  const t = await getTranslations("Common");
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-3">
      <span className="sr-only">{label ?? t("loading")}</span>
      <div aria-hidden className="h-24 animate-pulse rounded-xl bg-muted" />
      <div aria-hidden className="h-24 animate-pulse rounded-xl bg-muted" />
    </div>
  );
}
