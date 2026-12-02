import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getPurchaseHistory } from "@/server/services/shopping.service";

import { ShoppingBackLink } from "../shopping-shared";

import { HistoryView } from "./history-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Shopping.history");
  return { title: t("title") };
}

export default async function PurchaseHistoryPage() {
  const t = await getTranslations("Shopping.history");

  return (
    <PageShell back={<ShoppingBackLink />} title={t("title")} description={t("description")}>
      <Suspense fallback={<LoadingState />}>
        <HistoryContent />
      </Suspense>
    </PageShell>
  );
}

async function HistoryContent() {
  const { user } = await requirePageAuth("/shopping/history");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const page = await getPurchaseHistory(getDb(), user.id, active.id);
  return (
    <HistoryView
      familyId={active.id}
      timezone={active.timezone}
      initialEntries={page.entries}
      initialCursor={page.nextCursor}
    />
  );
}
