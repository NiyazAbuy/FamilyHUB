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
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { EmptyState } from "@/components/shared/states";
import { SwipeRow } from "@/components/shared/swipe-row";
import { useToast } from "@/components/shared/undo-toast";
import { sumMoney } from "@/lib/finance";
import { Button } from "@/components/ui/button";
import {
  apiRequest,
  apiRequestWithMeta,
  errorCodeOf,
  errorReasonOf,
  newIdempotencyKey,
} from "@/lib/api/client";
import type { CategoryDto } from "@/server/services/catalog.service";
import type {
  ShoppingItemDto,
  ShoppingListDto,
  ShoppingListSummaryDto,
} from "@/server/services/shopping.service";

import { StockInSheet } from "../../inventory/inventory-shared";
import {
  ErrorText,
  rememberShoppingList,
  useErrorMessage,
  useQuantityFormatter,
} from "../shopping-shared";

import { AddItemForm } from "./add-item-form";
import { PurchasePriceField, RecordPurchaseSheet, useMoney } from "./purchase-price";
import { ItemSheet } from "./item-sheet";
import { ListActionsSheet } from "./list-actions";

type ListDetail = { list: ShoppingListDto; items: ShoppingItemDto[] };

export function ShoppingListView({
  familyId,
  currency,
  initialList,
  initialItems,
  initialCategories,
  initialLists,
}: {
  familyId: string;
  // The family currency, for prices.
  currency: string;
  initialList: ShoppingListDto;
  initialItems: ShoppingItemDto[];
  initialCategories: CategoryDto[];
  // The family's active lists, for the switcher.
  initialLists: ShoppingListSummaryDto[];
}) {
  const t = useTranslations("Shopping.list");
  const tInventory = useTranslations("Inventory");
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const formatQuantity = useQuantityFormatter();

  const [list, setList] = useState(initialList);
  const [items, setItems] = useState(initialItems);
  const [categories, setCategories] = useState(initialCategories);
  const [lists, setLists] = useState(initialLists);
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [stockingItem, setStockingItem] = useState<ShoppingItemDto | null>(null);
  const [recordOpen, setRecordOpen] = useState(false);
  const money = useMoney(currency);
  const tRecord = useTranslations("Shopping.record");
  const tCommon = useTranslations("Common");
  const showToast = useToast();
  // Deleted rows are hidden at once and deleted when the «Отменить» toast
  // closes, so undo needs no server call.
  const [hiddenIds, setHiddenIds] = useState<ReadonlySet<string>>(new Set());
  // Selection mode (long press or right click on an item to buy).
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // One key per item until the purchase succeeds, so a retry after a network
  // error is recognized by the server instead of buying twice.
  const purchaseKeys = useRef(new Map<string, string>());

  const archived = list.status === "ARCHIVED";

  // «Покупки» opens on the list used last.
  useEffect(() => {
    if (!archived) rememberShoppingList(list.id);
  }, [list.id, archived]);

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

  const refreshLists = useCallback(async () => {
    try {
      setLists(
        await apiRequest<ShoppingListSummaryDto[]>(
          `/families/${familyId}/shopping-lists?status=ACTIVE`,
        ),
      );
    } catch {
      // The switcher keeps the last known lists; the list itself still works.
    }
  }, [familyId]);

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
      if (event.entity === "shopping_list" || event.entity === "shopping_item") {
        void refreshLists();
      }
      if (event.entity === "inventory") void refresh();
      if (event.entity === "product_category") {
        void refreshCategories();
        void refresh();
      }
    },
    onReconnect: () => {
      void refresh();
      void refreshCategories();
      void refreshLists();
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

  async function purchase(item: ShoppingItemDto, quiet = false) {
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
      } else if (!quiet) {
        showToast({
          message: t("bought", { name: item.name }),
          extra: (
            <PurchasePriceField
              itemId={item.id}
              name={item.name}
              price={null}
              estimate={item.estimate}
              onSaved={() => void refresh()}
              tone="inverse"
            />
          ),
          onUndo: () => void restore(data),
          durationMs: 6000,
        });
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

  function removeWithUndo(targets: ShoppingItemDto[]) {
    if (targets.length === 0) return;
    const ids = new Set(targets.map((item) => item.id));
    setHiddenIds((current) => new Set([...current, ...ids]));
    const unhide = () =>
      setHiddenIds((current) => new Set([...current].filter((id) => !ids.has(id))));
    showToast({
      message:
        targets.length === 1
          ? t("deleted", { name: targets[0]!.name })
          : t("deletedMany", { count: targets.length }),
      onUndo: unhide,
      onCommit: () => {
        void Promise.allSettled(
          targets.map((item) =>
            apiRequest(`/shopping-items/${item.id}`, { method: "DELETE", keepalive: true }),
          ),
        ).then((results) => {
          if (results.some((result) => result.status === "rejected")) {
            const failed = results.find((result) => result.status === "rejected");
            setError(
              errorMessage(
                errorCodeOf((failed as PromiseRejectedResult).reason),
                errorReasonOf((failed as PromiseRejectedResult).reason),
              ),
            );
          }
          unhide();
          void refresh();
        });
      },
    });
  }

  function toggleSelected(itemId: string) {
    setSelected((current) => {
      const next = new Set(current ?? []);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next.size > 0 ? next : null;
    });
  }

  // Long press (touch) or right click starts selecting several items.
  const pressHandlers = (item: ShoppingItemDto) => ({
    onPointerDown: (event: React.PointerEvent) => {
      if (event.pointerType === "mouse" || archived) return;
      clearTimeout(pressTimer.current);
      pressTimer.current = setTimeout(() => {
        navigator.vibrate?.(30);
        toggleSelected(item.id);
      }, 500);
    },
    onPointerMove: () => clearTimeout(pressTimer.current),
    onPointerUp: () => clearTimeout(pressTimer.current),
    onPointerCancel: () => clearTimeout(pressTimer.current),
    onContextMenu: (event: React.MouseEvent) => {
      if (archived) return;
      event.preventDefault();
      toggleSelected(item.id);
    },
  });

  async function buySelected() {
    const targets = items.filter((item) => selected?.has(item.id) && item.status === "ACTIVE");
    setSelected(null);
    for (const item of targets) await purchase(item, true);
    if (targets.length > 0) setNotice(t("boughtMany", { count: targets.length }));
  }

  const visibleItems = useMemo(
    () => items.filter((item) => !hiddenIds.has(item.id)),
    [items, hiddenIds],
  );
  const { active, cart, done } = useMemo(() => splitItems(visibleItems), [visibleItems]);
  const activeCount = active.length;
  // «Примерно …»: what the list will cost at the prices paid last time.
  const estimates = active.flatMap((item) => (item.estimate ? [item.estimate] : []));
  const estimateTotal = estimates.length > 0 ? sumMoney(estimates) : null;
  const editingItem = items.find((item) => item.id === editingId) ?? null;

  const switcher = lists.length > 1 || (archived && lists.length > 0);

  return (
    <>
      <header className="flex items-center gap-2">
        {switcher ? (
          <>
            <h1 className="sr-only">{list.title}</h1>
            <nav
              aria-label={t("switcherLabel")}
              className="-mx-1 min-w-0 flex-1 scrollbar-none overflow-x-auto px-1"
            >
              <ul className="flex gap-1.5">
                {lists.map((other) => {
                  const current = other.id === list.id;
                  return (
                    <li key={other.id} className="shrink-0">
                      <Link
                        href={`/shopping/${other.id}`}
                        aria-current={current ? "page" : undefined}
                        className={cn(
                          "inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                          current
                            ? "border-primary bg-primary text-primary-foreground"
                            : "bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <span className="max-w-40 truncate">{other.title}</span>
                        {other.activeCount > 0 && (
                          <span className={cn("tabular-nums", current ? "opacity-80" : "")}>
                            {other.activeCount}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </>
        ) : (
          <h1 className="min-w-0 flex-1 truncate text-xl font-semibold tracking-tight md:text-2xl">
            {list.title}
            {activeCount > 0 && (
              <span className="ml-2 text-base font-medium text-muted-foreground tabular-nums">
                {activeCount}
              </span>
            )}
          </h1>
        )}
        <Button
          variant="ghost"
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
          className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed bg-muted/50 p-3"
        >
          <Archive aria-hidden className="size-5 text-muted-foreground" />
          <p className="flex-1 font-medium">
            {list.title}: {t("archivedBanner")}
          </p>
          <Button variant="outline" className="h-11 px-4" onClick={() => setActionsOpen(true)}>
            {t("restoreList")}
          </Button>
        </div>
      )}

      <p role="status" aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
        {notice}
      </p>

      {estimateTotal && (
        <p className="text-sm text-muted-foreground tabular-nums">
          <span className="font-medium text-foreground">
            {t("estimateTotal", { total: money(estimateTotal) })}
          </span>
          {estimates.length < activeCount &&
            ` · ${t("estimateKnown", { known: estimates.length, count: activeCount })}`}
        </p>
      )}

      {selected && (
        <div
          role="toolbar"
          aria-label={t("selected", { count: selected.size })}
          className="sticky top-14 z-20 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2 shadow-sm md:top-2"
        >
          <span className="flex-1 px-2 font-medium tabular-nums">
            {t("selected", { count: selected.size })}
          </span>
          <Button className="h-11 px-4" onClick={() => void buySelected()}>
            {t("selectBuy")}
          </Button>
          <Button
            variant="destructive"
            className="h-11 px-4"
            onClick={() => {
              removeWithUndo(items.filter((item) => selected.has(item.id)));
              setSelected(null);
            }}
          >
            {tCommon("delete")}
          </Button>
          <Button variant="ghost" className="h-11 px-3" onClick={() => setSelected(null)}>
            {tCommon("cancel")}
          </Button>
        </div>
      )}

      <section aria-label={t("toBuyTitle")} className="flex flex-col">
        {activeCount === 0 ? (
          <EmptyState
            icon={ShoppingBasket}
            title={items.length === 0 ? t("emptyTitle") : t("allBought")}
            description={items.length === 0 ? t("emptyDescription") : undefined}
          />
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {active.map((item) => (
              <li key={item.id}>
                <SwipeRow
                  label={tCommon("delete")}
                  disabled={archived || selected !== null}
                  onDelete={() => removeWithUndo([item])}
                >
                  <div
                    className={cn(
                      "flex items-center gap-1 pr-1 pl-1 select-none [-webkit-touch-callout:none]",
                      selected?.has(item.id) && "bg-accent",
                    )}
                    {...pressHandlers(item)}
                  >
                    <button
                      type="button"
                      disabled={archived || busyIds.has(item.id)}
                      onClick={() => (selected ? toggleSelected(item.id) : void purchase(item))}
                      aria-pressed={selected ? selected.has(item.id) : undefined}
                      aria-label={
                        selected
                          ? t("selectItem", { name: item.name })
                          : t("markPurchased", { name: item.name })
                      }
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
                      onClick={() => (selected ? toggleSelected(item.id) : setEditingId(item.id))}
                      aria-label={t("openItem", { name: item.name })}
                      className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default"
                    >
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="break-words">{item.name}</span>
                        {item.note && (
                          <span className="text-xs break-words text-muted-foreground">
                            {item.note}
                          </span>
                        )}
                      </span>
                      {item.estimate && (
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {t("estimateItem", { price: money(item.estimate) })}
                        </span>
                      )}
                      {(item.quantity !== "1" || item.unit) && (
                        <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                          {formatQuantity(item.quantity, item.unit)}
                        </span>
                      )}
                    </button>
                  </div>
                </SwipeRow>
              </li>
            ))}
          </ul>
        )}
      </section>

      {cart.length > 0 && (
        <section aria-labelledby="cart-title" className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="cart-title" className="flex-1 font-medium">
              {t("cartTitle", { count: cart.length })}
            </h2>
            {!archived && (
              <Button className="h-11 px-4" onClick={() => setRecordOpen(true)}>
                {t("recordButton")}
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{t("cartHint")}</p>
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {cart.map((item) => (
              <li key={item.id}>
                <SwipeRow
                  label={tCommon("delete")}
                  disabled={archived}
                  onDelete={() => removeWithUndo([item])}
                >
                  <div className="flex items-center gap-2 py-1.5 pr-2 pl-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={archived || busyIds.has(item.id)}
                      aria-label={t("restoreLabel", { name: item.name })}
                      onClick={() => restore(item)}
                    >
                      <RotateCcw aria-hidden />
                    </Button>
                    <button
                      type="button"
                      disabled={archived}
                      onClick={() => setEditingId(item.id)}
                      aria-label={t("openItem", { name: item.name })}
                      className="flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-lg px-1 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      <span className="break-words">{item.name}</span>
                      {(item.quantity !== "1" || item.unit || item.inInventory) && (
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {[
                            item.quantity !== "1" || item.unit
                              ? formatQuantity(item.quantity, item.unit)
                              : null,
                            item.inInventory ? t("inInventory") : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      )}
                    </button>
                    {!item.inInventory && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t("toInventoryLabel", { name: item.name })}
                        onClick={() => setStockingItem(item)}
                      >
                        <Package aria-hidden />
                      </Button>
                    )}
                    {!archived && (
                      <PurchasePriceField
                        key={`${item.id}-${item.price ?? ""}`}
                        itemId={item.id}
                        name={item.name}
                        price={item.price}
                        estimate={null}
                        onSaved={() => void refresh()}
                      />
                    )}
                  </div>
                </SwipeRow>
              </li>
            ))}
          </ul>
        </section>
      )}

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
              <li key={item.id}>
                <SwipeRow
                  label={tCommon("delete")}
                  disabled={archived}
                  onDelete={() => removeWithUndo([item])}
                >
                  <div className="flex items-center gap-3 py-2 pr-2 pl-4">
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
                  </div>
                </SwipeRow>
              </li>
            ))}
          </ul>
          {!archived && (
            <div className="border-t p-2">
              <Button variant="ghost" className="h-11 w-full" onClick={() => removeWithUndo(done)}>
                {t("clearDone")}
              </Button>
            </div>
          )}
        </details>
      )}

      {!archived && (
        <div
          data-above-nav
          className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 -mx-4 mt-auto border-t bg-background/95 px-4 pt-2 pb-3 backdrop-blur supports-[backdrop-filter]:bg-background/85 md:bottom-0 md:-mx-8 md:px-8"
        >
          <ErrorText message={error} />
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
        </div>
      )}
      {archived && <ErrorText message={error} />}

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

      <RecordPurchaseSheet
        open={recordOpen}
        onOpenChange={setRecordOpen}
        familyId={familyId}
        listId={list.id}
        currency={currency}
        onRecorded={(total) => {
          setNotice(tRecord("done", { total: money(total.replace(/\s/g, "").replace(",", ".")) }));
          void refresh();
        }}
      />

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

// Items still to buy in the order they were added (a plain list, like a note
// on paper); purchased and cancelled items newest first.
function splitItems(items: ShoppingItemDto[]) {
  const active = items.filter((item) => item.status === "ACTIVE");
  // Bought, not yet recorded as an expense: the basket being paid for.
  const cart = items.filter((item) => item.status === "PURCHASED" && !item.recorded);
  const done = items.filter(
    (item) => item.status === "CANCELLED" || (item.status === "PURCHASED" && item.recorded),
  );
  done.sort((a, b) => (b.purchasedAt ?? b.createdAt).localeCompare(a.purchasedAt ?? a.createdAt));
  return { active, cart, done };
}
