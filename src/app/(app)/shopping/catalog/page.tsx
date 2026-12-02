import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getCategories, getProducts } from "@/server/services/catalog.service";

import { ShoppingBackLink } from "../shopping-shared";

import { CatalogView } from "./catalog-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Shopping.catalog");
  return { title: t("title") };
}

export default async function CatalogPage() {
  const t = await getTranslations("Shopping");

  return (
    <PageShell
      back={<ShoppingBackLink />}
      title={t("catalog.title")}
      description={t("catalog.description")}
    >
      <Suspense fallback={<LoadingState />}>
        <CatalogContent />
      </Suspense>
    </PageShell>
  );
}

async function CatalogContent() {
  const { user } = await requirePageAuth("/shopping/catalog");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  const db = getDb();
  const [categories, products] = await Promise.all([
    getCategories(db, user.id, active.id),
    getProducts(db, user.id, active.id),
  ]);
  return (
    <CatalogView familyId={active.id} initialCategories={categories} initialProducts={products} />
  );
}
