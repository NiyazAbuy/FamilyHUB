import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getStock } from "@/server/services/inventory.service";

import { InventoryView } from "./inventory-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Inventory");
  return { title: t("title") };
}

export default async function InventoryPage() {
  const t = await getTranslations("Inventory");

  return (
    <PageShell title={t("title")} description={t("description")}>
      <Suspense fallback={<LoadingState />}>
        <InventoryContent />
      </Suspense>
    </PageShell>
  );
}

async function InventoryContent() {
  const { user } = await requirePageAuth("/inventory");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const stock = await getStock(getDb(), user.id, active.id);
  return <InventoryView familyId={active.id} initialStock={stock} />;
}
