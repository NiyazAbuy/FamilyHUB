"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { cn } from "cn";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import {
  apiRequest,
  errorCodeOf,
  errorDetailOf,
  errorReasonOf,
  newIdempotencyKey,
} from "@/lib/api/client";
import type { ExpiryState } from "@/lib/inventory";
import { quantitySchema, type UnitCode } from "@/lib/shopping";
import type { SuggestionDto } from "@/server/services/shopping.service";

import {
  ErrorText,
  selectClass,
  UnitSelect,
  useQuantityFormatter,
} from "../shopping/shopping-shared";

const INVENTORY_REASONS = [
  "INSUFFICIENT_STOCK",
  "UNIT_MISMATCH",
  "ALREADY_IN_INVENTORY",
  "ITEM_NOT_PURCHASED",
  "NOTHING_TO_WRITE_OFF",
  "PRODUCT_NOT_FOUND",
  "IDEMPOTENCY_KEY_REUSED",
] as const;
type InventoryReason = (typeof INVENTORY_REASONS)[number];

// Localized message for a failed inventory request, including values such as
// the available quantity.
export function useInventoryErrorMessage() {
  const t = useTranslations("Inventory.reasons");
  const tErrors = useTranslations("Errors");
  const tShopping = useTranslations("Shopping");
  const tUnits = useTranslations("Shopping.units");
  const formatQuantity = useQuantityFormatter();
  return (error: unknown, unit: UnitCode | null = null) => {
    const reason = errorReasonOf(error);
    const detail = errorDetailOf(error);
    if (reason && (INVENTORY_REASONS as readonly string[]).includes(reason)) {
      const key = reason as InventoryReason;
      if (key === "INSUFFICIENT_STOCK") {
        return t(key, { available: formatQuantity(String(detail.available ?? "0"), unit) });
      }
      if (key === "UNIT_MISMATCH") {
        return t(key, { unit: tUnits(String(detail.unit) as UnitCode) });
      }
      return t(key);
    }
    const code = errorCodeOf(error);
    if (code === "CONFLICT") return tShopping("conflict");
    return tErrors(code);
  };
}

export function ExpiryBadge({
  state,
  date,
  className,
}: {
  state: ExpiryState;
  date: string | null;
  className?: string;
}) {
  const t = useTranslations("Inventory.expiry");
  const format = useFormatter();
  if (state === "NONE" || !date) return null;
  const label = t(state, {
    date: format.dateTime(new Date(`${date}T00:00:00Z`), {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }),
  });
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        state === "EXPIRED" && "bg-destructive/10 text-destructive",
        state === "SOON" && "bg-amber-500/15 text-amber-800 dark:text-amber-300",
        state === "OK" && "bg-muted text-muted-foreground",
        className,
      )}
    >
      {label}
    </span>
  );
}

export function LowStockBadge() {
  const t = useTranslations("Inventory");
  return (
    <span className="inline-flex items-center rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-300">
      {t("lowStock")}
    </span>
  );
}

// Stock-in form. With `product` the product and unit are fixed; with
// `shoppingItem` it adds a purchase; otherwise the user names the product.
export function StockInSheet({
  open,
  onOpenChange,
  familyId,
  product,
  shoppingItem,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  familyId: string;
  product?: { id: string; name: string; unit: UnitCode | null };
  shoppingItem?: { id: string; name: string; quantity: string; unit: UnitCode | null };
  onDone: (productId: string) => void;
}) {
  const t = useTranslations("Inventory.stockIn");
  const tCommon = useTranslations("Common");
  const tUnits = useTranslations("Shopping.units");
  const tItem = useTranslations("Shopping.item");
  const errorMessage = useInventoryErrorMessage();
  const ids = useId();

  const [name, setName] = useState("");
  const [suggestions, setSuggestions] = useState<SuggestionDto[]>([]);
  const [productId, setProductId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(shoppingItem?.quantity.replace(".", ",") ?? "1");
  const [unit, setUnit] = useState<UnitCode | null>(product?.unit ?? shoppingItem?.unit ?? null);
  const [expiresOn, setExpiresOn] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingKey = useRef<string | null>(null);

  const free = !product && !shoppingItem;

  useEffect(() => {
    const query = name.trim();
    if (!free || !query || productId) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      apiRequest<SuggestionDto[]>(
        `/families/${familyId}/shopping-suggestions?query=${encodeURIComponent(query)}`,
      )
        .then((result) => {
          if (!controller.signal.aborted) setSuggestions(result.filter((s) => s.productId));
        })
        .catch(() => {
          // Suggestions are optional; a new name creates a catalog product.
          if (!controller.signal.aborted) setSuggestions([]);
        });
    }, 200);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [name, productId, free, familyId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (free && !name.trim()) {
      setError(t("productRequired"));
      return;
    }
    const parsed = quantitySchema.safeParse(quantity);
    if (!parsed.success) {
      setError(tItem("quantityInvalid"));
      return;
    }
    pendingKey.current ??= newIdempotencyKey();
    setPending(true);
    setError(null);
    try {
      const target = product
        ? { productId: product.id }
        : shoppingItem
          ? { shoppingItemId: shoppingItem.id }
          : productId
            ? { productId }
            : { productName: name.trim() };
      const result = await apiRequest<{ productId: string }>(
        `/families/${familyId}/inventory/stock-in`,
        {
          method: "POST",
          idempotencyKey: pendingKey.current,
          body: {
            ...target,
            quantity: parsed.data,
            ...(unit && !product?.unit ? { unit } : {}),
            expiresOn: expiresOn || null,
          },
        },
      );
      pendingKey.current = null;
      setName("");
      setProductId(null);
      setQuantity("1");
      setExpiresOn("");
      onDone(result.productId);
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err, unit));
    } finally {
      setPending(false);
    }
  }

  const title = product
    ? `${t("title")}: ${product.name}`
    : shoppingItem
      ? `${t("title")}: ${shoppingItem.name}`
      : t("title");

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={title} closeLabel={tCommon("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {free && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-product`}>{t("productLabel")}</Label>
            <Input
              id={`${ids}-product`}
              value={name}
              maxLength={200}
              autoComplete="off"
              placeholder={t("productPlaceholder")}
              onChange={(event) => {
                setName(event.target.value);
                setProductId(null);
              }}
              className="h-11 text-base md:text-sm"
            />
            {suggestions.length > 0 && !productId && name.trim() && (
              <ul className="flex flex-wrap gap-1.5">
                {suggestions.map((suggestion) => (
                  <li key={suggestion.productId}>
                    <button
                      type="button"
                      onClick={() => {
                        setName(suggestion.name);
                        setProductId(suggestion.productId);
                        if (suggestion.unit) setUnit(suggestion.unit);
                        setSuggestions([]);
                      }}
                      className="inline-flex min-h-9 items-center rounded-full border bg-background px-3 text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      {suggestion.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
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
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-unit`}>{t("unitLabel")}</Label>
            {product?.unit ? (
              <p id={`${ids}-unit`} className="flex h-11 items-center px-1 text-sm">
                {tUnits(product.unit)}
              </p>
            ) : (
              <UnitSelect id={`${ids}-unit`} value={unit} onChange={setUnit} />
            )}
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-expires`}>{t("expiresLabel")}</Label>
          <input
            id={`${ids}-expires`}
            type="date"
            value={expiresOn}
            onChange={(event) => setExpiresOn(event.target.value)}
            className={selectClass}
            aria-describedby={`${ids}-expires-hint`}
          />
          <p id={`${ids}-expires-hint`} className="text-xs text-muted-foreground">
            {t("expiresHint")}
          </p>
        </div>
        <ErrorText message={error} />
        <Button type="submit" className="h-11 px-4" disabled={pending}>
          {pending ? t("submitting") : t("submit")}
        </Button>
      </form>
    </Sheet>
  );
}
