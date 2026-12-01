"use client";

import {
  Archive,
  Check,
  ChevronRight,
  Ellipsis,
  Package,
  RotateCcw,
  ShoppingBasket,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useMemo, useRef, useState } from "react";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { EmptyState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import {
  apiRequest,
  apiRequestWithMeta,
  errorCodeOf,
  errorReasonOf,
  newIdempotencyKey,
} from "@/lib/api/client";
import type { CategoryDto } from "@/server/services/catalog.service";
import type { ShoppingItemDto, ShoppingListDto } from "@/server/services/shopping.service";

import { StockInSheet } from "../../inventory/inventory-shared";
import { ErrorText, useErrorMessage, useQuantityFormatter } from "../shopping-shared";

import { AddItemForm } from "./add-item-form";
import { ItemSheet } from "./item-sheet";
import { ListActionsSheet } from "./list-actions";

type ListDetail = { list: ShoppingListDto; items: ShoppingItemDto[] };

export function ShoppingListView({
  familyId,
  initialList,
  initialItems,
  initialCategories,
}: {
  familyId: string;
  initialList: ShoppingListDto;
  initialItems: ShoppingItemDto[];
  initialCategories: CategoryDto[];
}) {
  const t = useTranslations("Shopping.list");
  const tCommon = useTranslations("Common");
  const tInventory = useTranslations("Inventory");
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const formatQuantity = useQuantityFormatter();

  const [list, setList] = useState(initialList);
  const [items, setItems] = useState(initialItems);
  const [categories, setCategories] = useState(initialCategories);
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [stockingItem, setStockingItem] = useState<ShoppingItemDto | null>(null);
  // One key per item until the purchase succeeds, so a retry after a network
  // error is recognized by the server instead of buying twice.
  const purchaseKeys = useRef(new Map<string, string>());

  const archived = list.status === "ARCHIVED";

  const refresh = useCallback(async () => {
    try {
      const detail = await apiRequest<ListDetail>(`/shopping-lists/${list.id}`);
      setList(detail.list);
      setItems(detail.items);
    } catch (err) {
      if (errorCodeOf(err) === "NOT_FOUND") {
        router.replace("/shopping");
        return;
      }
      setError(errorMessage(errorCodeOf(err), errorReasonOf(err)));
    }
  }, [list.id, router, errorMessage]);

  const refreshCategories = useCallback(async () => {
    try {
      setCategories(await apiRequest<CategoryDto[]>(`/families/${familyId}/product-categories`));
    } catch (err) {
      setError(errorMessage(errorCodeOf(err), null));
    }
  }, [familyId, errorMessage]);

  useFamilyEvents(familyId, {
    onChange: (event) => {
      if (event.entity === "shopping_item" && event.listId === list.id) void refresh();
      if (event.entity === "shopping_list" && event.id === list.id) void refresh();
      if (event.entity === "inventory") void refresh();
      if (event.entity === "product_category") {
        void refreshCategories();
        void refresh();
      }
    },
    onReconnect: () => {
      void refresh();
      void refreshCategories();
    },
  });

  function setBusy(itemId: string, busy: boolean) {
    setBusyIds((current) => {
      const next = new Set(current);
      if (busy) next.add(itemId);
      else next.delete(itemId);
      return next;
    });
  }

  function replaceItem(updated: ShoppingItemDto) {
    setItems((current) => current.map((item) => (item.id === updated.id ? updated : item)));
  }

  async function purchase(item: ShoppingItemDto) {
    let key = purchaseKeys.current.get(item.id);
    if (!key) {
      key = newIdempotencyKey();
      purchaseKeys.current.set(item.id, key);
    }
    setBusy(item.id, true);
    setError(null);
    setNotice(null);
    try {
      const { data, meta } = await apiRequestWithMeta<
        ShoppingItemDto,
        { alreadyPurchased?: boolean }
      >(`/shopping-items/${item.id}/purchase`, { method: "POST", idempotencyKey: key });
      purchaseKeys.current.delete(item.id);
      replaceItem(data);
      if (meta.alreadyPurchased) {
        setNotice(t("alreadyPurchased", { name: item.name }));
      }
      void refresh();
    } catch (err) {
      setError(errorMessage(errorCodeOf(err), errorReasonOf(err)));
    } finally {
      setBusy(item.id, false);
    }
  }

  async function restore(item: ShoppingItemDto) {
    setBusy(item.id, true);
    setError(null);
    try {
      replaceItem(
        await apiRequest<ShoppingItemDto>(`/shopping-items/${item.id}/restore`, {
          method: "POST",
        }),
      );
      void refresh();
    } catch (err) {
      setError(errorMessage(errorCodeOf(err), errorReasonOf(err)));
    } finally {
      setBusy(item.id, false);
    }
  }

  const { groups, done } = useMemo(() => groupItems(items, categories), [items, categories]);
  const activeCount = groups.reduce((sum, group) => sum + group.items.length, 0);
  const editingItem = items.find((item) => item.id === editingId) ?? null;

  return (
    <>
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-balance break-words">
            {list.title}
          </h1>
          <p className="text-sm text-muted-foreground">{t("liveHint")}</p>
        </div>
        <Button
          variant="outline"
          className="size-11 shrink-0"
          aria-label={t("actions")}
          onClick={() => setActionsOpen(true)}
        >
          <Ellipsis aria-hidden className="size-5" />
        </Button>
      </header>

      {archived && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed bg-muted/50 p-4"
        >
          <Archive aria-hidden className="size-5 text-muted-foreground" />
          <p className="flex-1 font-medium">{t("archivedBanner")}</p>
          <Button variant="outline" className="h-11 px-4" onClick={() => setActionsOpen(true)}>
            {t("restoreList")}
          </Button>
        </div>
      )}

      {!archived && (
        <AddItemForm
          familyId={familyId}
          listId={list.id}
          items={items}
          categories={categories}
          onAdded={(item) => {
            setItems((current) =>
              current.some((existing) => existing.id === item.id) ? current : [...current, item],
            );
            void refresh();
          }}
          onItemUpdated={(item) => {
            replaceItem(item);
            void refresh();
          }}
        />
      )}

      <ErrorText message={error} />
      <p role="status" aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
        {notice}
      </p>

      <section aria-labelledby="to-buy-title" className="flex flex-col gap-3">
        <h2 id="to-buy-title" className="text-lg font-semibold">
          {t("toBuyTitle")} ({activeCount})
        </h2>
        {activeCount === 0 ? (
          <EmptyState
            icon={ShoppingBasket}
            title={items.length === 0 ? t("emptyTitle") : t("allBought")}
            description={items.length === 0 ? t("emptyDescription") : undefined}
          />
        ) : (
          groups.map((group) => (
            <div key={group.id ?? "none"} className="flex flex-col gap-1.5">
              <h3 className="px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {group.name ?? tCommon("noCategory")}
              </h3>
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {group.items.map((item) => (
                  <li key={item.id} className="flex items-center gap-1 pr-1 pl-2">
                    <button
                      type="button"
                      disabled={archived || busyIds.has(item.id)}
                      onClick={() => purchase(item)}
                      aria-label={t("markPurchased", { name: item.name })}
                      className="group flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
                    >
                      <span className="flex size-6 items-center justify-center rounded-full border-2 border-primary/60 transition-colors group-hover:bg-accent group-disabled:border-muted-foreground/40">
                        <Check
                          aria-hidden
                          className="size-3.5 text-primary opacity-0 transition-opacity group-hover:opacity-100"
                        />
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={archived}
                      onClick={() => setEditingId(item.id)}
                      aria-label={t("openItem", { name: item.name })}
                      className="flex min-h-14 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default"
                    >
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="font-medium break-words">{item.name}</span>
                        {item.note && (
                          <span className="text-sm break-words text-muted-foreground">
                            {item.note}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-sm font-medium text-muted-foreground tabular-nums">
                        {formatQuantity(item.quantity, item.unit)}
                      </span>
                      {!archived && (
                        <ChevronRight
                          aria-hidden
                          className="size-4 shrink-0 text-muted-foreground"
                        />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>

      {done.length > 0 && (
        <details className="group rounded-xl border bg-card">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-xl px-4 font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            <Check aria-hidden className="size-4 text-primary" />
            <span className="flex-1">{t("doneTitle", { count: done.length })}</span>
            <ChevronRight
              aria-hidden
              className="size-4 text-muted-foreground transition-transform group-open:rotate-90"
            />
          </summary>
          <ul className="divide-y border-t">
            {done.map((item) => (
              <li key={item.id} className="flex items-center gap-3 py-2 pr-2 pl-4">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="break-words text-muted-foreground line-through">
                    {item.name}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {formatQuantity(item.quantity, item.unit)}
                    {" · "}
                    {item.status === "CANCELLED"
                      ? t("cancelled")
                      : item.purchasedByName
                        ? t("purchasedBy", { name: item.purchasedByName })
                        : null}
                  </span>
                </span>
                {item.inInventory ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-xs font-medium text-accent-foreground">
                    <Package aria-hidden className="size-3.5" />
                    {t("inInventory")}
                  </span>
                ) : (
                  <span className="flex shrink-0 flex-wrap justify-end">
                    {item.status === "PURCHASED" && (
                      <Button
                        variant="ghost"
                        className="h-11 gap-1.5 px-2.5"
                        aria-label={t("toInventoryLabel", { name: item.name })}
                        onClick={() => setStockingItem(item)}
                      >
                        <Package aria-hidden />
                        <span className="hidden min-[380px]:inline">{t("toInventory")}</span>
                      </Button>
                    )}
                    {!archived && (
                      <Button
                        variant="ghost"
                        className="h-11 gap-1.5 px-2.5"
                        disabled={busyIds.has(item.id)}
                        aria-label={t("restoreLabel", { name: item.name })}
                        onClick={() => restore(item)}
                      >
                        <RotateCcw aria-hidden />
                        <span className="hidden min-[380px]:inline">{t("restore")}</span>
                      </Button>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      {editingItem && (
        <ItemSheet
          key={editingItem.id}
          item={editingItem}
          categories={categories}
          onClose={() => setEditingId(null)}
          onSaved={(item) => {
            replaceItem(item);
            void refresh();
          }}
          onDeleted={(itemId) => {
            setItems((current) => current.filter((item) => item.id !== itemId));
            setEditingId(null);
            void refresh();
          }}
          onConflict={refresh}
        />
      )}

      {stockingItem && (
        <StockInSheet
          key={stockingItem.id}
          open
          onOpenChange={(open) => !open && setStockingItem(null)}
          familyId={familyId}
          shoppingItem={{
            id: stockingItem.id,
            name: stockingItem.name,
            quantity: stockingItem.quantity,
            unit: stockingItem.unit,
          }}
          onDone={() => {
            setNotice(tInventory("stockIn.done"));
            void refresh();
          }}
        />
      )}

      <ListActionsSheet
        open={actionsOpen}
        onOpenChange={setActionsOpen}
        familyId={familyId}
        list={list}
        onListChanged={(updated) => {
          setList(updated);
          void refresh();
        }}
        onNotice={setNotice}
        onItemsChanged={() => void refresh()}
        onConflict={refresh}
      />
    </>
  );
}

type Group = { id: string | null; name: string | null; items: ShoppingItemDto[] };

// Active items grouped by category (catalog order, "Без категории" last);
// purchased and cancelled items listed newest first.
function groupItems(items: ShoppingItemDto[], categories: CategoryDto[]) {
  const byCategory = new Map<string | null, ShoppingItemDto[]>();
  const done: ShoppingItemDto[] = [];
  const known = new Set(categories.map((category) => category.id));

  for (const item of items) {
    if (item.status !== "ACTIVE") {
      done.push(item);
      continue;
    }
    const key = item.categoryId && known.has(item.categoryId) ? item.categoryId : null;
    byCategory.set(key, [...(byCategory.get(key) ?? []), item]);
  }

  const groups: Group[] = [];
  for (const category of categories) {
    const groupItems = byCategory.get(category.id);
    if (groupItems) groups.push({ id: category.id, name: category.name, items: groupItems });
  }
  const uncategorized = byCategory.get(null);
  if (uncategorized) groups.push({ id: null, name: null, items: uncategorized });

  done.sort((a, b) => (b.purchasedAt ?? b.createdAt).localeCompare(a.purchasedAt ?? a.createdAt));
  return { groups, done };
}
