import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { SHOPPING_LIST_COOKIE } from "@/lib/shopping";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getShoppingLists } from "@/server/services/shopping.service";

import { listScreenClass, loadListScreen, ShoppingListScreen } from "./list-screen";
import { ShoppingListsView } from "./lists-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Shopping");
  return { title: t("title") };
}

// «Покупки» opens straight on a list: the one used last, or the most recently
// changed one. Without lists it offers to create the first one.
export default function ShoppingPage() {
  return (
    <Suspense fallback={<LoadingFrame />}>
      <ShoppingContent />
    </Suspense>
  );
}

function LoadingFrame() {
  return (
    <div className={listScreenClass}>
      <LoadingState />
    </div>
  );
}

async function ShoppingContent() {
  const t = await getTranslations("Shopping");
  const { user } = await requirePageAuth("/shopping");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const db = getDb();
  const lists = await getShoppingLists(db, user.id, active.id, "ACTIVE");
  if (lists.length === 0) {
    const archived = await getShoppingLists(db, user.id, active.id, "ARCHIVED");
    return (
      <PageShell title={t("title")}>
        <ShoppingListsView familyId={active.id} initialLists={[]} initialArchived={archived} />
      </PageShell>
    );
  }

  const remembered = (await cookies()).get(SHOPPING_LIST_COOKIE)?.value;
  const listId = lists.find((list) => list.id === remembered)?.id ?? lists[0]!.id;
  return (
    <div className={listScreenClass}>
      <ShoppingListScreen data={await loadListScreen(db, user.id, listId)} />
    </div>
  );
}
