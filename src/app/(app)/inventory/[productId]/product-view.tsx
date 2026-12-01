"use client";

import {
  CalendarDays,
  Minus,
  PackagePlus,
  Pencil,
  Scale,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useId, useRef, useState, type FormEvent } from "react";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf, newIdempotencyKey } from "@/lib/api/client";
import { compareQuantities } from "@/lib/inventory";
import { quantitySchema } from "@/lib/shopping";
import type { LotDto, ProductStockDto } from "@/server/services/inventory.service";

import { ErrorText, selectClass, useQuantityFormatter } from "../../shopping/shopping-shared";
import {
  ExpiryBadge,
  LowStockBadge,
  StockInSheet,
  useInventoryErrorMessage,
} from "../inventory-shared";
import { suggestedRestock } from "../inventory-view";
import { ToShoppingSheet } from "../to-shopping-sheet";

type Dialog =
  | { kind: "consume" }
  | { kind: "stockIn" }
  | { kind: "toShopping" }
  | { kind: "recount"; lot: LotDto }
  | { kind: "editLot"; lot: LotDto }
  | { kind: "writeOff"; lot: LotDto };

export function ProductStockView({ initialStock }: { initialStock: ProductStockDto }) {
  const t = useTranslations("Inventory");
  const tCommon = useTranslations("Common");
  const tItem = useTranslations("Shopping.item");
  const format = useFormatter();
  const formatQuantity = useQuantityFormatter();
  const errorMessage = useInventoryErrorMessage();
  const router = useRouter();
  const ids = useId();

  const [stock, setStock] = useState(initialStock);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [minimum, setMinimum] = useState(stock.minimumQuantity?.replace(".", ",") ?? "");
  // One key per open dialog: a retry after a network error is not applied twice.
  const operationKey = useRef<string | null>(null);

  const unit = stock.unit;
  const qty = (value: string) => formatQuantity(value, unit);
  const formatDay = (iso: string) =>
    format.dateTime(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso), {
      day: "numeric",
      month: "long",
      timeZone: iso.length === 10 ? "UTC" : undefined,
    });

  const refresh = useCallback(async () => {
    try {
      setStock(await apiRequest<ProductStockDto>(`/inventory/products/${stock.productId}`));
    } catch (err) {
      if (errorCodeOf(err) === "NOT_FOUND") {
        router.replace("/inventory");
        return;
      }
      setError(errorMessage(err, unit));
    }
  }, [stock.productId, router, errorMessage, unit]);

  useFamilyEvents(stock.familyId, {
    onChange: (event) => {
      if (event.entity === "inventory" && event.id === stock.productId) void refresh();
    },
    onReconnect: () => void refresh(),
  });

  function openDialog(next: Dialog | null) {
    operationKey.current = null;
    setError(null);
    setDialog(next);
  }

  // Confirmation dialogs close on failure so the error shows on the page.
  async function run(path: string, body?: unknown, options: { closeOnError?: boolean } = {}) {
    operationKey.current ??= newIdempotencyKey();
    setPending(true);
    setError(null);
    try {
      await apiRequest(path, { method: "POST", body, idempotencyKey: operationKey.current });
      operationKey.current = null;
      setDialog(null);
      await refresh();
    } catch (err) {
      setError(errorMessage(err, unit));
      if (options.closeOnError) setDialog(null);
    } finally {
      setPending(false);
    }
  }

  async function saveMinimum(event: FormEvent) {
    event.preventDefault();
    const value = minimum.trim() === "" ? "0" : minimum.trim().replace(",", ".");
    if (!/^\d{1,9}(\.\d{1,3})?$/.test(value)) {
      setError(tItem("quantityInvalid"));
      return;
    }
    setPending(true);
    setError(null);
    try {
      await apiRequest(`/inventory/products/${stock.productId}/settings`, {
        method: "PUT",
        body: { minimumQuantity: value },
      });
      setNotice(t("product.minimumSaved"));
      await refresh();
    } catch (err) {
      setError(errorMessage(err, unit));
    } finally {
      setPending(false);
    }
  }

  const hasStock = compareQuantities(stock.balance, "0") > 0;

  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight break-words">{stock.name}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-3xl font-semibold tabular-nums">
            {hasStock ? qty(stock.balance) : t("outOfStock")}
          </span>
          {stock.lowStock && <LowStockBadge />}
        </div>
        {stock.lowStock && stock.minimumQuantity && (
          <p className="text-sm text-muted-foreground">
            {t("lowStockHint", { minimum: qty(stock.minimumQuantity) })}
          </p>
        )}
      </header>

      <div className="flex flex-wrap gap-2">
        <Button
          className="h-11 gap-2 px-4"
          disabled={!hasStock}
          onClick={() => openDialog({ kind: "consume" })}
        >
          <Minus aria-hidden />
          {t("product.consume")}
        </Button>
        <Button
          variant="outline"
          className="h-11 gap-2 px-4"
          onClick={() => openDialog({ kind: "stockIn" })}
        >
          <PackagePlus aria-hidden />
          {t("product.addLot")}
        </Button>
        {stock.lowStock && (
          <Button
            variant="outline"
            className="h-11 gap-2 px-4"
            onClick={() => openDialog({ kind: "toShopping" })}
          >
            <ShoppingCart aria-hidden />
            {t("toShopping")}
          </Button>
        )}
      </div>

      {!dialog && <ErrorText message={error} />}
      <p role="status" aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
        {notice}
      </p>

      <section aria-labelledby={`${ids}-lots`} className="flex flex-col gap-3">
        <h2 id={`${ids}-lots`} className="text-lg font-semibold">
          {t("product.lotsTitle")} ({stock.lots.length})
        </h2>
        {stock.lots.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("product.lotsEmpty")}</p>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {stock.lots.map((lot) => (
              <li key={lot.id} className="flex flex-col gap-2 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-semibold tabular-nums">
                    {qty(lot.quantityRemaining)}
                  </span>
                  <ExpiryBadge state={lot.expiry} date={lot.expiresOn} />
                </div>
                <p className="text-sm text-muted-foreground">
                  {t("product.received", { date: formatDay(lot.receivedAt) })}
                  {lot.note && ` · ${lot.note}`}
                </p>
                <div className="-ml-2 flex flex-wrap gap-1">
                  <Button
                    variant="ghost"
                    className="h-11 gap-1.5 px-2.5"
                    onClick={() => openDialog({ kind: "recount", lot })}
                  >
                    <Scale aria-hidden />
                    {t("product.recount")}
                  </Button>
                  <Button
                    variant="ghost"
                    className="h-11 gap-1.5 px-2.5"
                    onClick={() => openDialog({ kind: "editLot", lot })}
                  >
                    <CalendarDays aria-hidden />
                    {t("product.editLot")}
                  </Button>
                  <Button
                    variant="ghost"
                    className="h-11 gap-1.5 px-2.5 text-destructive"
                    onClick={() => openDialog({ kind: "writeOff", lot })}
                  >
                    <Trash2 aria-hidden />
                    {t("product.writeOff")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby={`${ids}-minimum`} className="flex flex-col gap-2">
        <h2 id={`${ids}-minimum`} className="text-lg font-semibold">
          {t("product.minimumTitle")}
        </h2>
        <form onSubmit={saveMinimum} noValidate className="flex flex-wrap items-end gap-2">
          <div className="flex w-36 flex-col gap-1.5">
            <Label htmlFor={`${ids}-minimum-input`} className="sr-only">
              {t("product.minimumTitle")}
            </Label>
            <Input
              id={`${ids}-minimum-input`}
              value={minimum}
              inputMode="decimal"
              placeholder="0"
              onChange={(event) => setMinimum(event.target.value)}
              aria-describedby={`${ids}-minimum-hint`}
              className="h-11 text-base md:text-sm"
            />
          </div>
          <Button type="submit" variant="outline" className="h-11 px-4" disabled={pending}>
            {tCommon("save")}
          </Button>
        </form>
        <p id={`${ids}-minimum-hint`} className="text-sm text-muted-foreground">
          {t("product.minimumHint")}
        </p>
      </section>

      <section aria-labelledby={`${ids}-history`} className="flex flex-col gap-3">
        <h2 id={`${ids}-history`} className="text-lg font-semibold">
          {t("product.historyTitle")}
        </h2>
        {stock.movements.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("product.historyEmpty")}</p>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {stock.movements.map((movement) => {
              const positive = !movement.quantityDelta.startsWith("-");
              return (
                <li key={movement.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">
                      {t(`product.movement.${movement.operationType}`)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {format.dateTime(new Date(movement.createdAt), {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                      {movement.createdByName &&
                        ` · ${t("product.by", { name: movement.createdByName })}`}
                    </span>
                  </span>
                  <span
                    className={
                      positive
                        ? "shrink-0 font-semibold text-primary tabular-nums"
                        : "shrink-0 font-semibold tabular-nums"
                    }
                  >
                    {positive ? "+" : "−"}
                    {qty(movement.quantityDelta.replace("-", ""))}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {dialog?.kind === "consume" && (
        <ConsumeSheet
          stock={stock}
          pending={pending}
          error={error}
          onClose={() => openDialog(null)}
          onSubmit={(body) => run(`/inventory/products/${stock.productId}/consume`, body)}
          invalidMessage={tItem("quantityInvalid")}
          onInvalid={setError}
        />
      )}

      {dialog?.kind === "recount" && (
        <QuantitySheet
          title={t("recount.title")}
          label={t("recount.quantityLabel")}
          submitLabel={t("recount.submit")}
          initial={dialog.lot.quantityRemaining}
          allowZero
          pending={pending}
          error={error}
          onClose={() => openDialog(null)}
          onSubmit={(value) =>
            run(`/inventory/lots/${dialog.lot.id}/adjust`, { actualQuantity: value })
          }
          invalidMessage={tItem("quantityInvalid")}
          onInvalid={setError}
        />
      )}

      {dialog?.kind === "editLot" && (
        <LotSheet
          lot={dialog.lot}
          productId={stock.productId}
          onClose={() => openDialog(null)}
          onSaved={async () => {
            openDialog(null);
            await refresh();
          }}
          errorMessage={(err) => errorMessage(err, unit)}
        />
      )}

      <ConfirmDialog
        open={dialog?.kind === "writeOff"}
        onOpenChange={(open) => !open && openDialog(null)}
        title={t("product.writeOffTitle")}
        description={
          dialog?.kind === "writeOff"
            ? t("product.writeOffDescription", { quantity: qty(dialog.lot.quantityRemaining) })
            : undefined
        }
        confirmLabel={t("product.writeOff")}
        cancelLabel={tCommon("cancel")}
        destructive
        pending={pending}
        onConfirm={() =>
          dialog?.kind === "writeOff" &&
          run(`/inventory/lots/${dialog.lot.id}/write-off`, undefined, { closeOnError: true })
        }
      />

      <StockInSheet
        open={dialog?.kind === "stockIn"}
        onOpenChange={(open) => !open && openDialog(null)}
        familyId={stock.familyId}
        product={{ id: stock.productId, name: stock.name, unit: stock.unit }}
        onDone={() => {
          setNotice(t("stockIn.done"));
          void refresh();
        }}
      />

      {dialog?.kind === "toShopping" && (
        <ToShoppingSheet
          open
          onOpenChange={(open) => !open && openDialog(null)}
          familyId={stock.familyId}
          product={{
            id: stock.productId,
            name: stock.name,
            unit: stock.unit,
            suggestedQuantity: suggestedRestock(stock),
          }}
          onDone={setNotice}
        />
      )}
    </>
  );
}

function ConsumeSheet({
  stock,
  pending,
  error,
  onClose,
  onSubmit,
  invalidMessage,
  onInvalid,
}: {
  stock: ProductStockDto;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (body: { quantity: string; lotId?: string }) => void;
  invalidMessage: string;
  onInvalid: (message: string) => void;
}) {
  const t = useTranslations("Inventory");
  const tCommon = useTranslations("Common");
  const tExpiry = useTranslations("Inventory.expiry");
  const format = useFormatter();
  const formatQuantity = useQuantityFormatter();
  const ids = useId();
  const [quantity, setQuantity] = useState("1");
  const [lotId, setLotId] = useState("");

  const expiryLabel = (lot: LotDto) =>
    lot.expiresOn
      ? tExpiry(lot.expiry, {
          date: format.dateTime(new Date(`${lot.expiresOn}T00:00:00Z`), {
            day: "numeric",
            month: "short",
            timeZone: "UTC",
          }),
        })
      : tExpiry("NONE");

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = quantitySchema.safeParse(quantity);
    if (!parsed.success) {
      onInvalid(invalidMessage);
      return;
    }
    onSubmit({ quantity: parsed.data, ...(lotId ? { lotId } : {}) });
  }

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={`${t("consume.title")}: ${stock.name}`}
      description={t("consume.available", { quantity: formatQuantity(stock.balance, stock.unit) })}
      closeLabel={tCommon("close")}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-quantity`}>{t("consume.quantityLabel")}</Label>
          <Input
            id={`${ids}-quantity`}
            value={quantity}
            inputMode="decimal"
            onChange={(event) => setQuantity(event.target.value)}
            className="h-11 text-base md:text-sm"
          />
        </div>
        {stock.lots.length > 1 && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-lot`}>{t("consume.lotLabel")}</Label>
            <select
              id={`${ids}-lot`}
              value={lotId}
              onChange={(event) => setLotId(event.target.value)}
              className={selectClass}
            >
              <option value="">{t("consume.fifo")}</option>
              {stock.lots.map((lot) => (
                <option key={lot.id} value={lot.id}>
                  {t("consume.lotOption", {
                    quantity: formatQuantity(lot.quantityRemaining, lot.unit),
                    expiry: expiryLabel(lot),
                  })}
                </option>
              ))}
            </select>
          </div>
        )}
        <ErrorText message={error} />
        <Button type="submit" className="h-11 px-4" disabled={pending}>
          {t("consume.submit")}
        </Button>
      </form>
    </Sheet>
  );
}

function QuantitySheet({
  title,
  label,
  submitLabel,
  initial,
  allowZero,
  pending,
  error,
  onClose,
  onSubmit,
  invalidMessage,
  onInvalid,
}: {
  title: string;
  label: string;
  submitLabel: string;
  initial: string;
  allowZero: boolean;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (value: string) => void;
  invalidMessage: string;
  onInvalid: (message: string) => void;
}) {
  const tCommon = useTranslations("Common");
  const ids = useId();
  const [value, setValue] = useState(initial.replace(".", ","));

  function submit(event: FormEvent) {
    event.preventDefault();
    const normalized = value.trim().replace(",", ".");
    const valid = /^\d{1,9}(\.\d{1,3})?$/.test(normalized) && (allowZero || Number(normalized) > 0);
    if (!valid) {
      onInvalid(invalidMessage);
      return;
    }
    onSubmit(normalized);
  }

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      closeLabel={tCommon("close")}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-value`}>{label}</Label>
          <Input
            id={`${ids}-value`}
            value={value}
            inputMode="decimal"
            onChange={(event) => setValue(event.target.value)}
            className="h-11 text-base md:text-sm"
          />
        </div>
        <ErrorText message={error} />
        <Button type="submit" className="h-11 px-4" disabled={pending}>
          {submitLabel}
        </Button>
      </form>
    </Sheet>
  );
}

function LotSheet({
  lot,
  productId,
  onClose,
  onSaved,
  errorMessage,
}: {
  lot: LotDto;
  productId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
  errorMessage: (error: unknown) => string;
}) {
  const t = useTranslations("Inventory.lot");
  const tCommon = useTranslations("Common");
  const ids = useId();
  const [expiresOn, setExpiresOn] = useState(lot.expiresOn ?? "");
  const [note, setNote] = useState(lot.note ?? "");
  const [version, setVersion] = useState(lot.version);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await apiRequest(`/inventory/lots/${lot.id}`, {
        method: "PATCH",
        body: { version, expiresOn: expiresOn || null, note: note.trim() || null },
      });
      await onSaved();
    } catch (err) {
      setError(errorMessage(err));
      // Keep the input; load the newest version so the next save succeeds.
      if (errorCodeOf(err) === "CONFLICT") {
        const fresh = await apiRequest<ProductStockDto>(`/inventory/products/${productId}`).catch(
          () => null,
        );
        const current = fresh?.lots.find((item) => item.id === lot.id);
        if (current) setVersion(current.version);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("title")}
      closeLabel={tCommon("close")}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-expires`}>{t("expiresLabel")}</Label>
          <input
            id={`${ids}-expires`}
            type="date"
            value={expiresOn}
            onChange={(event) => setExpiresOn(event.target.value)}
            className={selectClass}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-note`}>{t("noteLabel")}</Label>
          <Input
            id={`${ids}-note`}
            value={note}
            maxLength={1000}
            onChange={(event) => setNote(event.target.value)}
            className="h-11 text-base md:text-sm"
          />
        </div>
        <ErrorText message={error} />
        <Button type="submit" className="h-11 gap-2 px-4" disabled={pending}>
          <Pencil aria-hidden />
          {pending ? tCommon("saving") : tCommon("save")}
        </Button>
      </form>
    </Sheet>
  );
}
