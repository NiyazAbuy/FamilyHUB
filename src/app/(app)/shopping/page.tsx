import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getShoppingLists } from "@/server/services/shopping.service";

import { ShoppingListsView } from "./lists-view";
import { ShoppingTabs } from "./shopping-shared";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Shopping");
  return { title: t("title") };
}

export default async function ShoppingPage() {
  const t = await getTranslations("Shopping");

  return (
    <PageShell title={t("title")}>
      <ShoppingTabs />
      <Suspense fallback={<LoadingState />}>
        <ShoppingContent />
      </Suspense>
    </PageShell>
  );
}

async function ShoppingContent() {
  const { user } = await requirePageAuth("/shopping");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const db = getDb();
  const [lists, archived] = await Promise.all([
    getShoppingLists(db, user.id, active.id, "ACTIVE"),
    getShoppingLists(db, user.id, active.id, "ARCHIVED"),
  ]);

  return <ShoppingListsView familyId={active.id} initialLists={lists} initialArchived={archived} />;
}
