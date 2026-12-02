import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState } from "@/components/shared/page-shell";
import { isAppError } from "@/lib/errors/app-error";
import { uuidSchema } from "@/lib/validation/http";
import { requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";

import { listScreenClass, loadListScreen, ShoppingListScreen } from "../list-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Shopping");
  return { title: t("title") };
}

export default function ShoppingListPage({ params }: PageProps<"/shopping/[listId]">) {
  return (
    <div className={listScreenClass}>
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

  let data;
  try {
    data = await loadListScreen(getDb(), user.id, listId);
  } catch (error) {
    // Unknown lists and lists of other families look the same.
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  return <ShoppingListScreen data={data} />;
}
