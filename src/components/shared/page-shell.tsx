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
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
        {description && <p className="text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

// Content frame for pages inside the application shell.
export function PageShell({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-5 md:px-8 md:py-8">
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
