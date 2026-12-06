import type { DbExecutor } from "@/server/db/client";
import { getCategories } from "@/server/services/catalog.service";
import { getShoppingList, getShoppingLists } from "@/server/services/shopping.service";

import { ShoppingListView } from "./[listId]/list-view";

// One shopping list with the switcher between the family's active lists.
// Used by «Покупки» (the remembered list) and by /shopping/[listId].
export async function loadListScreen(db: DbExecutor, userId: string, listId: string) {
  const detail = await getShoppingList(db, userId, listId);
  const [categories, lists] = await Promise.all([
    getCategories(db, userId, detail.familyId),
    getShoppingLists(db, userId, detail.familyId, "ACTIVE"),
  ]);
  return { detail, categories, lists };
}

export function ShoppingListScreen({ data }: { data: Awaited<ReturnType<typeof loadListScreen>> }) {
  const { detail, categories, lists } = data;
  return (
    <ShoppingListView
      key={detail.list.id}
      familyId={detail.familyId}
      currency={detail.currency}
      initialList={detail.list}
      initialItems={detail.items}
      initialCategories={categories}
      initialLists={lists}
    />
  );
}

export const listScreenClass =
  "mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3 px-4 pt-3 md:gap-4 md:px-8 md:pt-6";
