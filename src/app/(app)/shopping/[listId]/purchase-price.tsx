"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf, errorReasonOf, newIdempotencyKey } from "@/lib/api/client";
import type { CategoryDto } from "@/server/services/finance.service";
import type { UnrecordedPurchasesDto } from "@/server/services/purchases.service";

import { ErrorText, selectClass, useErrorMessage } from "../shopping-shared";

// "180" → «180 ₽»; kopecks only when there are any.
export function useMoney(currency: string) {
  const format = useFormatter();
  return (value: string) =>
    format.number(Number(value), {
      style: "currency",
      currency,
      maximumFractionDigits: value.includes(".") ? 2 : 0,
    });
}

// Price saves still in flight: tapping «Записать покупку» right after typing a
// price blurs the field, and the summary must include that price.
const pendingSaves = new Set<Promise<unknown>>();
async function priceSavesSettled() {
  await Promise.allSettled([...pendingSaves]);
}

// The price of a bought item, saved when the field loses focus or on Enter.
// Prefilled with nothing; the estimate is the placeholder.
export function PurchasePriceField({
  itemId,
  name,
  price,
  estimate,
  onSaved,
  tone = "default",
}: {
  itemId: string;
  name: string;
  price: string | null;
  estimate: string | null;
  onSaved: () => void;
  // "inverse": on the dark «Отменить» toast.
  tone?: "default" | "inverse";
}) {
  const t = useTranslations("Shopping.list");
  const errorMessage = useErrorMessage();
  const [value, setValue] = useState(price?.replace(".", ",") ?? "");
  const [saved, setSaved] = useState(price?.replace(".", ",") ?? "");
  const [error, setError] = useState<string | null>(null);

  function save() {
    const next = value.trim();
    if (next === saved) return;
    const request = persist(next);
    pendingSaves.add(request);
    void request.finally(() => pendingSaves.delete(request));
  }

  async function persist(next: string) {
    try {
      await apiRequest(`/shopping-items/${itemId}/price`, {
        method: "PUT",
        body: { price: next === "" ? null : next },
      });
      setSaved(next);
      setError(null);
      onSaved();
    } catch (err) {
      setError(errorMessage(errorCodeOf(err), errorReasonOf(err)));
    }
  }

  return (
    <span className="flex flex-col items-end gap-0.5">
      <Input
        value={value}
        inputMode="decimal"
        autoComplete="off"
        aria-label={t("priceLabel", { name })}
        aria-invalid={error ? true : undefined}
        placeholder={estimate ? estimate.replace(".", ",") : t("pricePlaceholder")}
        onChange={(event) => setValue(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
        className={
          tone === "inverse"
            ? "h-11 w-24 border-background/40 bg-background/10 text-right text-base text-background tabular-nums placeholder:text-background/60 md:text-sm"
            : "h-11 w-24 text-right text-base tabular-nums md:text-sm"
        }
      />
      {error && (
        <span role="alert" className="max-w-40 text-right text-xs text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}

const GROCERIES = "auto";

// «Записать покупку»: one expense for what was bought. The total starts as the
// sum of the prices entered; the receipt total can replace it.
export function RecordPurchaseSheet({
  open,
  onOpenChange,
  familyId,
  listId,
  currency,
  onRecorded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  familyId: string;
  listId: string;
  currency: string;
  onRecorded: (total: string) => void;
}) {
  const t = useTranslations("Shopping.record");
  const tCommon = useTranslations("Common");

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t("title")} closeLabel={tCommon("close")}>
      {open && (
        <RecordPurchaseBody
          familyId={familyId}
          listId={listId}
          currency={currency}
          onRecorded={(total) => {
            onRecorded(total);
            onOpenChange(false);
          }}
        />
      )}
    </Sheet>
  );
}

function RecordPurchaseBody({
  familyId,
  listId,
  currency,
  onRecorded,
}: {
  familyId: string;
  listId: string;
  currency: string;
  onRecorded: (total: string) => void;
}) {
  const t = useTranslations("Shopping.record");
  const ids = useId();
  const money = useMoney(currency);
  const errorMessage = useErrorMessage();
  const [summary, setSummary] = useState<UnrecordedPurchasesDto | null>(null);
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [total, setTotal] = useState("");
  const [category, setCategory] = useState(GROCERIES);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key] = useState(newIdempotencyKey);

  useEffect(() => {
    let cancelled = false;
    void priceSavesSettled()
      .then(() =>
        Promise.all([
          apiRequest<UnrecordedPurchasesDto>(`/shopping-lists/${listId}/purchases`),
          apiRequest<CategoryDto[]>(`/families/${familyId}/expense-categories`).catch(
            // Without the list the expense still goes to «Продукты».
            () => [] as CategoryDto[],
          ),
        ]),
      )
      .then(([pendingItems, list]) => {
        if (cancelled) return;
        setSummary(pendingItems);
        setCategories(list);
        if (pendingItems.priced > 0) setTotal(pendingItems.sum.replace(".", ","));
        const groceries = list.find((item) => item.name.trim().toLowerCase() === "продукты");
        if (groceries) setCategory(groceries.id);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(errorCodeOf(err), errorReasonOf(err)));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per opening
  }, [familyId, listId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await apiRequest(`/shopping-lists/${listId}/purchases/record`, {
        method: "POST",
        idempotencyKey: key,
        body: {
          total: total.trim(),
          ...(category === GROCERIES ? {} : { categoryId: category === "" ? null : category }),
        },
      });
      onRecorded(total.trim());
    } catch (err) {
      setError(errorMessage(errorCodeOf(err), errorReasonOf(err)));
    } finally {
      setPending(false);
    }
  }

  if (!summary) {
    return error ? (
      <ErrorText message={error} />
    ) : (
      <p className="text-sm text-muted-foreground">{t("loading")}</p>
    );
  }
  const hasGroceries = categories.some((item) => item.name.trim().toLowerCase() === "продукты");

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <ul className="flex flex-col divide-y rounded-xl border">
        {summary.items.map((item) => (
          <li key={item.itemId} className="flex items-center gap-3 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1 break-words">{item.name}</span>
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {item.price ? money(item.price) : t("noPrice")}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">
        {summary.priced > 0
          ? t("sumByItems", {
              sum: money(summary.sum),
              priced: summary.priced,
              count: summary.items.length,
            })
          : t("noPrices")}
      </p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${ids}-total`}>{t("totalLabel")}</Label>
        <Input
          id={`${ids}-total`}
          value={total}
          inputMode="decimal"
          autoComplete="off"
          placeholder={t("totalPlaceholder")}
          onChange={(event) => setTotal(event.target.value)}
          className="h-11 text-base tabular-nums md:text-sm"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${ids}-category`}>{t("categoryLabel")}</Label>
        <select
          id={`${ids}-category`}
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          className={selectClass}
        >
          {!hasGroceries && <option value={GROCERIES}>{t("groceries")}</option>}
          {categories.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
          <option value="">{t("noCategory")}</option>
        </select>
      </div>
      <ErrorText message={error} />
      <Button type="submit" className="h-11" disabled={pending || total.trim() === ""}>
        {pending ? t("submitting") : t("submit")}
      </Button>
    </form>
  );
}
