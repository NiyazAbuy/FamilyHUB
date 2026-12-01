import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

// Minimal page frame until the full AppShell (navigation, themes) in Phase 3.
export async function PageShell({ title, children }: { title: string; children: ReactNode }) {
  const t = await getTranslations("Common");

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/" className="text-lg font-semibold tracking-tight">
          {t("appName")}
        </Link>
        <nav className="flex gap-1 text-sm" aria-label={t("appName")}>
          <Link className="rounded-md px-3 py-2.5 hover:bg-muted" href="/">
            {t("home")}
          </Link>
          <Link className="rounded-md px-3 py-2.5 hover:bg-muted" href="/family">
            {t("family")}
          </Link>
          <Link className="rounded-md px-3 py-2.5 hover:bg-muted" href="/profile">
            {t("profile")}
          </Link>
        </nav>
      </header>
      <main className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {children}
      </main>
    </div>
  );
}

export async function LoadingState() {
  const t = await getTranslations("Common");
  return (
    <p className="text-muted-foreground" role="status" aria-live="polite">
      {t("loading")}
    </p>
  );
}
