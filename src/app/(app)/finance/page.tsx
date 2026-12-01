import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getMembers } from "@/server/services/families.service";
import { getFinanceSummary } from "@/server/services/finance.service";

import { FinanceView } from "./finance-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Finance");
  return { title: t("title") };
}

export default async function FinancePage() {
  const t = await getTranslations("Finance");

  return (
    <PageShell title={t("title")} description={t("description")}>
      <Suspense fallback={<LoadingState />}>
        <FinanceContent />
      </Suspense>
    </PageShell>
  );
}

async function FinanceContent() {
  const { user } = await requirePageAuth("/finance");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const db = getDb();
  const [summary, members] = await Promise.all([
    getFinanceSummary(db, user.id, active.id, {}),
    getMembers(db, user.id, active.id),
  ]);
  return (
    <FinanceView
      familyId={active.id}
      currentUserId={user.id}
      members={members}
      initialSummary={summary}
    />
  );
}
