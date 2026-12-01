import { Hourglass } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { EmptyState } from "@/components/shared/states";
import { buttonVariants } from "@/components/ui/button";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";

export type UpcomingSection =
  "shopping" | "tasks" | "calendar" | "inventory" | "finance" | "notes" | "activity";

export function comingSoonMetadata(section: UpcomingSection) {
  return async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("Nav");
    return { title: t(section) };
  };
}

// An honest placeholder for a section implemented in a later phase. It is
// still protected like a real page: sign-in and an active family are required.
export async function ComingSoonPage({
  section,
  path,
}: {
  section: UpcomingSection;
  path: string;
}) {
  const t = await getTranslations("Nav");

  return (
    <PageShell title={t(section)}>
      <Suspense fallback={<LoadingState />}>
        <ComingSoonContent section={section} path={path} />
      </Suspense>
    </PageShell>
  );
}

async function ComingSoonContent({ section, path }: { section: UpcomingSection; path: string }) {
  const t = await getTranslations("ComingSoon");
  const tCommon = await getTranslations("Common");
  const { user } = await requirePageAuth(path);
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  return (
    <EmptyState
      icon={Hourglass}
      title={t("title")}
      description={t(`descriptions.${section}`)}
      action={
        <Link href="/" className={buttonVariants({ variant: "outline", className: "h-11 px-4" })}>
          {tCommon("toHome")}
        </Link>
      }
    />
  );
}
