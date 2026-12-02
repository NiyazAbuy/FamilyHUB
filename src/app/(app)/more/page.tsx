import { UserRound } from "lucide-react";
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

const tileClass =
  "flex min-h-20 flex-col justify-between gap-2 rounded-xl border bg-card p-3 outline-none hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50";

async function MoreContent() {
  const t = await getTranslations("More");
  const tNav = await getTranslations("Nav");
  await requirePageAuth("/more");

  return (
    <>
      <nav aria-label={t("sectionsLabel")}>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {[...MORE_NAV, { key: "profile" as const, href: PROFILE_HREF, icon: UserRound }].map(
            ({ key, href, icon: Icon }) => (
              <li key={key}>
                <Link href={href} className={tileClass}>
                  <Icon aria-hidden className="size-5 text-primary" />
                  <span className="font-medium">{tNav(key)}</span>
                </Link>
              </li>
            ),
          )}
        </ul>
      </nav>
    </>
  );
}
