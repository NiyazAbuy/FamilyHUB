import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getExpiringLots } from "@/server/services/inventory.service";

import { ExpiringView } from "./expiring-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Inventory.expiring");
  return { title: t("title") };
}

export default async function ExpiringPage() {
  const t = await getTranslations("Inventory.expiring");

  return (
    <PageShell title={t("title")} description={t("description")}>
      <Suspense fallback={<LoadingState />}>
        <ExpiringContent />
      </Suspense>
    </PageShell>
  );
}

async function ExpiringContent() {
  const { user } = await requirePageAuth("/inventory/expiring");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const { lots } = await getExpiringLots(getDb(), user.id, active.id);
  return <ExpiringView familyId={active.id} initialLots={lots} />;
}
