import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getShoppingLists } from "@/server/services/shopping.service";

import { ShoppingListsView } from "../lists-view";
import { ShoppingBackLink } from "../shopping-shared";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Shopping.lists");
  return { title: t("pageTitle") };
}

// Every list of the family: create a new one, open another, the archive.
export default async function ShoppingListsPage() {
  const t = await getTranslations("Shopping.lists");
  return (
    <PageShell back={<ShoppingBackLink />} title={t("pageTitle")}>
      <Suspense fallback={<LoadingState />}>
        <ListsContent />
      </Suspense>
    </PageShell>
  );
}

async function ListsContent() {
  const { user } = await requirePageAuth("/shopping/lists");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const db = getDb();
  const [lists, archived] = await Promise.all([
    getShoppingLists(db, user.id, active.id, "ACTIVE"),
    getShoppingLists(db, user.id, active.id, "ARCHIVED"),
  ]);
  return <ShoppingListsView familyId={active.id} initialLists={lists} initialArchived={archived} />;
}
