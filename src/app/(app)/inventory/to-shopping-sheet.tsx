"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf, errorReasonOf, newIdempotencyKey } from "@/lib/api/client";
import { quantitySchema, type UnitCode } from "@/lib/shopping";
import type { ShoppingListSummaryDto } from "@/server/services/shopping.service";

import { ErrorText, selectClass, useErrorMessage } from "../shopping/shopping-shared";

// Offers adding a low-stock product to a shopping list (FR-INV-07).
export function ToShoppingSheet({
  open,
  onOpenChange,
  familyId,
  product,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  familyId: string;
  product: { id: string; name: string; unit: UnitCode | null; suggestedQuantity: string };
  onDone: (message: string) => void;
}) {
  const t = useTranslations("Inventory.toShoppingSheet");
  const tCommon = useTranslations("Common");
  const tItem = useTranslations("Shopping.item");
  const errorMessage = useErrorMessage();
  const ids = useId();

  const [lists, setLists] = useState<ShoppingListSummaryDto[] | null>(null);
  const [listId, setListId] = useState("");
  const [quantity, setQuantity] = useState(product.suggestedQuantity.replace(".", ","));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingKey = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    apiRequest<ShoppingListSummaryDto[]>(`/families/${familyId}/shopping-lists?status=ACTIVE`)
      .then((result) => {
        if (cancelled) return;
        setLists(result);
        setListId((current) => current || result[0]?.id || "");
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(errorCodeOf(err), null));
      });
    return () => {
      cancelled = true;
    };
  }, [open, familyId, errorMessage]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = quantitySchema.safeParse(quantity);
    if (!parsed.success) {
      setError(tItem("quantityInvalid"));
      return;
    }
    if (!listId) return;
    pendingKey.current ??= newIdempotencyKey();
    setPending(true);
    setError(null);
    try {
      await apiRequest(`/shopping-lists/${listId}/items`, {
        method: "POST",
        idempotencyKey: pendingKey.current,
        body: {
          name: product.name,
          productId: product.id,
          quantity: parsed.data,
          ...(product.unit ? { unit: product.unit } : {}),
        },
      });
      pendingKey.current = null;
      const list = lists?.find((item) => item.id === listId);
      onDone(t("done", { name: product.name, list: list?.title ?? "" }));
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(errorCodeOf(err), errorReasonOf(err)));
    } finally {
      setPending(false);
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={`${t("title")}: ${product.name}`}
      closeLabel={tCommon("close")}
    >
      {lists === null && !error ? (
        <p role="status" className="text-sm text-muted-foreground">
          {tCommon("loading")}
        </p>
      ) : lists && lists.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noLists")}</p>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-list`}>{t("listLabel")}</Label>
            <select
              id={`${ids}-list`}
              value={listId}
              onChange={(event) => setListId(event.target.value)}
              className={selectClass}
            >
              {lists?.map((list) => (
                <option key={list.id} value={list.id}>
                  {list.title}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-quantity`}>{t("quantityLabel")}</Label>
            <Input
              id={`${ids}-quantity`}
              value={quantity}
              inputMode="decimal"
              onChange={(event) => setQuantity(event.target.value)}
              className="h-11 text-base md:text-sm"
            />
          </div>
          <ErrorText message={error} />
          <Button type="submit" className="h-11 px-4" disabled={pending || !listId}>
            {t("submit")}
          </Button>
        </form>
      )}
      {lists === null && <ErrorText message={error} />}
    </Sheet>
  );
}
