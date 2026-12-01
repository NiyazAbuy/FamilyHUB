import { ChevronRight, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { MORE_NAV, PROFILE_HREF } from "@/components/app-shell/nav-items";
import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { requirePageAuth } from "@/server/auth/page-auth";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("More");
  return { title: t("title") };
}

// The mobile "Ещё" section (docs/DESIGN.md §4). On desktop the sidebar lists
// the same links, so this page simply works there too.
export default async function MorePage() {
  const t = await getTranslations("More");

  return (
    <PageShell title={t("title")}>
      <Suspense fallback={<LoadingState />}>
        <MoreContent />
      </Suspense>
    </PageShell>
  );
}

const rowClass =
  "flex min-h-14 items-center gap-3 px-4 py-2 outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset";

async function MoreContent() {
  const t = await getTranslations("More");
  const tNav = await getTranslations("Nav");
  await requirePageAuth("/more");

  return (
    <>
      <nav aria-label={t("sectionsLabel")}>
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {MORE_NAV.map(({ key, href, icon: Icon }) => (
            <li key={key}>
              <Link href={href} className={rowClass}>
                <Icon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                <span className="flex-1 font-medium">{tNav(key)}</span>
                <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <nav aria-label={t("accountLabel")}>
        <ul className="overflow-hidden rounded-xl border bg-card">
          <li>
            <Link href={PROFILE_HREF} className={rowClass}>
              <UserRound aria-hidden className="size-5 shrink-0 text-muted-foreground" />
              <span className="flex-1 font-medium">{tNav("profile")}</span>
              <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
            </Link>
          </li>
        </ul>
      </nav>
    </>
  );
}
