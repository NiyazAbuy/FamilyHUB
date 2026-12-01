import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState } from "@/components/shared/page-shell";
import { isAppError } from "@/lib/errors/app-error";
import { uuidSchema } from "@/lib/validation/http";
import { requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getCategories } from "@/server/services/catalog.service";
import { getShoppingList } from "@/server/services/shopping.service";

import { ShoppingListView } from "./list-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Shopping");
  return { title: t("title") };
}

export default async function ShoppingListPage({ params }: PageProps<"/shopping/[listId]">) {
  const t = await getTranslations("Shopping.sections");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-5 md:px-8 md:py-8">
      <Link
        href="/shopping"
        className="-ml-2 inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg px-2 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ArrowLeft aria-hidden className="size-4" />
        {t("lists")}
      </Link>
      <Suspense fallback={<LoadingState />}>
        <ListContent params={params} />
      </Suspense>
    </div>
  );
}

async function ListContent({ params }: Pick<PageProps<"/shopping/[listId]">, "params">) {
  const { listId } = await params;
  const { user } = await requirePageAuth(`/shopping/${listId}`);
  if (!uuidSchema.safeParse(listId).success) notFound();

  const db = getDb();
  let detail;
  try {
    detail = await getShoppingList(db, user.id, listId);
  } catch (error) {
    // Unknown lists and lists of other families look the same.
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const categories = await getCategories(db, user.id, detail.familyId);

  return (
    <ShoppingListView
      familyId={detail.familyId}
      initialList={detail.list}
      initialItems={detail.items}
      initialCategories={categories}
    />
  );
}
