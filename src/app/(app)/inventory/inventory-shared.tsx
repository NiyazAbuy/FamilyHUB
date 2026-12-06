"use client";

import { ScanBarcode, X } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { cn } from "cn";

import { BarcodeScannerSheet } from "@/components/inventory/barcode-scanner";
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
import type { BarcodeLookupDto } from "@/server/services/barcodes.service";
import type { CategoryDto } from "@/server/services/finance.service";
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
        state === "SOON" && "bg-warning/15 text-warning-foreground",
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
    <span className="inline-flex items-center rounded-full bg-warning/15 px-2 py-0.5 text-xs font-medium text-warning-foreground">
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
  scanned,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  familyId: string;
  product?: { id: string; name: string; unit: UnitCode | null };
  shoppingItem?: { id: string; name: string; quantity: string; unit: UnitCode | null };
  // An unknown code scanned from the inventory search.
  scanned?: BarcodeLookupDto;
  onDone: (productId: string) => void;
}) {
  const t = useTranslations("Inventory.stockIn");
  const tCommon = useTranslations("Common");
  const tUnits = useTranslations("Shopping.units");
  const tItem = useTranslations("Shopping.item");
  const errorMessage = useInventoryErrorMessage();
  const ids = useId();

  const [name, setName] = useState(scanned?.suggestion ?? "");
  const [suggestions, setSuggestions] = useState<SuggestionDto[]>([]);
  const [productId, setProductId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(shoppingItem?.quantity.replace(".", ",") ?? "1");
  const [unit, setUnit] = useState<UnitCode | null>(product?.unit ?? shoppingItem?.unit ?? null);
  const [expiresOn, setExpiresOn] = useState("");
  const [barcode, setBarcode] = useState<string | null>(scanned?.code ?? null);
  const [barcodeNote, setBarcodeNote] = useState<string | null>(
    scanned ? (scanned.suggestion ? t("barcodeSuggested") : t("barcodeNew")) : null,
  );
  const [scannerOpen, setScannerOpen] = useState(false);
  const [price, setPrice] = useState("");
  const [categories, setCategories] = useState<CategoryDto[] | null>(null);
  const [categoryId, setCategoryId] = useState<string>("");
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

  const wantsExpense = price.trim() !== "";
  useEffect(() => {
    if (!wantsExpense || categories) return;
    let cancelled = false;
    apiRequest<CategoryDto[]>(`/families/${familyId}/expense-categories`)
      .then((list) => {
        if (cancelled) return;
        setCategories(list);
        const groceries = list.find((item) => item.name.trim().toLowerCase() === "продукты");
        setCategoryId((current) => current || groceries?.id || "");
      })
      .catch(() => {
        // Without the list the expense is saved without a category.
        if (!cancelled) setCategories([]);
      });
    return () => {
      cancelled = true;
    };
  }, [wantsExpense, categories, familyId]);

  async function applyScan(code: string) {
    setScannerOpen(false);
    setBarcode(code);
    setBarcodeNote(null);
    try {
      const found = await apiRequest<BarcodeLookupDto>(`/families/${familyId}/barcodes/${code}`);
      if (found.product) {
        setName(found.product.name);
        setProductId(found.product.id);
        if (found.product.unit) setUnit(found.product.unit as UnitCode);
        setBarcodeNote(t("barcodeKnown"));
      } else {
        setProductId(null);
        if (found.suggestion) setName(found.suggestion);
        setBarcodeNote(found.suggestion ? t("barcodeSuggested") : t("barcodeNew"));
      }
    } catch {
      // The code is still remembered at saving; the name is typed by hand.
      setBarcodeNote(t("barcodeLookupFailed"));
    }
  }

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
            ...(barcode && free ? { barcode } : {}),
            ...(wantsExpense ? { price: price.trim(), expenseCategoryId: categoryId || null } : {}),
          },
        },
      );
      pendingKey.current = null;
      setName("");
      setProductId(null);
      setQuantity("1");
      setExpiresOn("");
      setBarcode(null);
      setBarcodeNote(null);
      setPrice("");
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
            <div className="flex gap-2">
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
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={t("scan")}
                onClick={() => setScannerOpen(true)}
              >
                <ScanBarcode aria-hidden />
              </Button>
            </div>
            {barcode && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="inline-flex min-h-9 items-center gap-1 rounded-full bg-accent pr-1 pl-3 text-xs font-medium text-accent-foreground tabular-nums">
                  {t("barcode", { code: barcode })}
                  <button
                    type="button"
                    aria-label={t("removeBarcode")}
                    onClick={() => {
                      setBarcode(null);
                      setBarcodeNote(null);
                    }}
                    className="inline-flex size-7 items-center justify-center rounded-full outline-none hover:bg-background/60 focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <X aria-hidden className="size-3.5" />
                  </button>
                </span>
                {barcodeNote && (
                  <span role="status" className="text-xs text-muted-foreground">
                    {barcodeNote}
                  </span>
                )}
              </div>
            )}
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
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-price`}>{t("priceLabel")}</Label>
          <Input
            id={`${ids}-price`}
            value={price}
            inputMode="decimal"
            autoComplete="off"
            placeholder={t("pricePlaceholder")}
            onChange={(event) => setPrice(event.target.value)}
            aria-describedby={wantsExpense ? `${ids}-price-hint` : undefined}
            className="h-11 text-base md:text-sm"
          />
          {wantsExpense && (
            <p id={`${ids}-price-hint`} className="text-xs text-muted-foreground">
              {t("priceHint")}
            </p>
          )}
        </div>
        {wantsExpense && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-category`}>{t("categoryLabel")}</Label>
            <select
              id={`${ids}-category`}
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              className={selectClass}
            >
              <option value="">{t("noCategory")}</option>
              {(categories ?? []).map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <ErrorText message={error} />
        <Button type="submit" className="h-11 px-4" disabled={pending}>
          {pending ? t("submitting") : t("submit")}
        </Button>
      </form>
      {free && (
        <BarcodeScannerSheet
          open={scannerOpen}
          onOpenChange={setScannerOpen}
          onDetected={(code) => void applyScan(code)}
        />
      )}
    </Sheet>
  );
}
