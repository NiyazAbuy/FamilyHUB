"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  apiRequest,
  apiRequestWithMeta,
  errorCodeOf,
  errorReasonOf,
  newIdempotencyKey,
} from "@/lib/api/client";
import { normalizeDecimal, normalizeName, quantitySchema, type UnitCode } from "@/lib/shopping";
import type { CategoryDto } from "@/server/services/catalog.service";
import type { ShoppingItemDto, SuggestionDto } from "@/server/services/shopping.service";

import { ErrorText, UnitSelect, useErrorMessage } from "../shopping-shared";

const SUGGESTION_DELAY_MS = 200;

// Adding takes two actions: type a name, press "Добавить" (or Enter).
// Quantity defaults to 1; unit and catalog link are optional.
export function AddItemForm({
  familyId,
  listId,
  items,
  categories,
  onAdded,
  onItemUpdated,
}: {
  familyId: string;
  listId: string;
  items: ShoppingItemDto[];
  categories: CategoryDto[];
  onAdded: (item: ShoppingItemDto) => void;
  onItemUpdated: (item: ShoppingItemDto) => void;
}) {
  const t = useTranslations("Shopping.add");
  const tItem = useTranslations("Shopping.item");
  const errorMessage = useErrorMessage();
  const ids = useId();
  const nameInput = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState<UnitCode | null>(null);
  const [picked, setPicked] = useState<SuggestionDto | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestionDto[]>([]);
  const [duplicate, setDuplicate] = useState<ShoppingItemDto | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Reused until the item is created, so a retry never adds it twice.
  const pendingKey = useRef<string | null>(null);

  useEffect(() => {
    const query = name.trim();
    if (!query || picked) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      apiRequest<SuggestionDto[]>(
        `/families/${familyId}/shopping-suggestions?query=${encodeURIComponent(query)}`,
      )
        .then((result) => {
          if (!controller.signal.aborted) setSuggestions(result);
        })
        .catch(() => {
          // Suggestions are optional: typing a free-text item still works.
          if (!controller.signal.aborted) setSuggestions([]);
        });
    }, SUGGESTION_DELAY_MS);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [name, picked, familyId]);

  const visibleSuggestions = name.trim() && !picked ? suggestions : [];

  function resetForm() {
    setName("");
    setQuantity("1");
    setUnit(null);
    setPicked(null);
    setSuggestions([]);
    setDuplicate(null);
    pendingKey.current = null;
    nameInput.current?.focus();
  }

  function pick(suggestion: SuggestionDto) {
    setName(suggestion.name);
    setPicked(suggestion);
    if (suggestion.unit) setUnit(suggestion.unit);
    setSuggestions([]);
  }

  async function submit(event: FormEvent, options: { force?: boolean } = {}) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t("nameRequired"));
      return;
    }
    const parsedQuantity = quantitySchema.safeParse(quantity);
    if (!parsedQuantity.success) {
      setError(tItem("quantityInvalid"));
      return;
    }

    const existing = items.find(
      (item) => item.status === "ACTIVE" && normalizeName(item.name) === normalizeName(trimmed),
    );
    if (existing && !options.force) {
      setDuplicate(existing);
      return;
    }

    const fromSuggestion = picked?.name === trimmed ? picked : null;
    const suggestedCategory =
      fromSuggestion?.categoryId && categories.some((c) => c.id === fromSuggestion.categoryId)
        ? fromSuggestion.categoryId
        : null;

    pendingKey.current ??= newIdempotencyKey();
    setPending(true);
    setError(null);
    try {
      const { data } = await apiRequestWithMeta<ShoppingItemDto>(
        `/shopping-lists/${listId}/items`,
        {
          method: "POST",
          idempotencyKey: pendingKey.current,
          body: {
            name: trimmed,
            quantity: parsedQuantity.data,
            unit,
            productId: fromSuggestion?.productId ?? null,
            // Omitted when unknown, so the server falls back to the product's category.
            ...(suggestedCategory ? { categoryId: suggestedCategory } : {}),
          },
        },
      );
      onAdded(data);
      resetForm();
    } catch (err) {
      setError(errorMessage(errorCodeOf(err), errorReasonOf(err)));
    } finally {
      setPending(false);
    }
  }

  async function increaseExisting() {
    if (!duplicate) return;
    const parsedQuantity = quantitySchema.safeParse(quantity);
    if (!parsedQuantity.success) return;
    const total = normalizeDecimal(
      (Number(duplicate.quantity) + Number(parsedQuantity.data)).toFixed(3),
    );
    setPending(true);
    setError(null);
    try {
      const updated = await apiRequest<ShoppingItemDto>(`/shopping-items/${duplicate.id}`, {
        method: "PATCH",
        body: { version: duplicate.version, quantity: total },
      });
      onItemUpdated(updated);
      resetForm();
    } catch (err) {
      setError(errorMessage(errorCodeOf(err), errorReasonOf(err)));
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={(event) => submit(event)}
      noValidate
      className="flex flex-col gap-3 rounded-xl border bg-card p-3 sm:p-4"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${ids}-name`}>{t("nameLabel")}</Label>
        <Input
          ref={nameInput}
          id={`${ids}-name`}
          value={name}
          maxLength={200}
          autoComplete="off"
          placeholder={t("namePlaceholder")}
          aria-controls={visibleSuggestions.length > 0 ? `${ids}-suggestions` : undefined}
          onChange={(event) => {
            setName(event.target.value);
            setPicked(null);
            setDuplicate(null);
          }}
          className="h-11 text-base md:text-sm"
        />
        {visibleSuggestions.length > 0 && (
          <ul
            id={`${ids}-suggestions`}
            aria-label={t("suggestions")}
            className="flex flex-wrap gap-1.5"
          >
            {visibleSuggestions.map((suggestion) => (
              <li key={`${suggestion.productId ?? "past"}-${suggestion.name}`}>
                <button
                  type="button"
                  onClick={() => pick(suggestion)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border bg-background px-3 text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {suggestion.name}
                  {suggestion.productId && (
                    <span className="text-xs text-muted-foreground">· {t("fromCatalog")}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="flex w-24 flex-col gap-1.5">
          <Label htmlFor={`${ids}-quantity`}>{t("quantityLabel")}</Label>
          <Input
            id={`${ids}-quantity`}
            value={quantity}
            inputMode="decimal"
            onChange={(event) => setQuantity(event.target.value)}
            className="h-11 text-base md:text-sm"
          />
        </div>
        <div className="flex w-24 flex-col gap-1.5">
          <Label htmlFor={`${ids}-unit`}>{t("unitLabel")}</Label>
          <UnitSelect id={`${ids}-unit`} value={unit} onChange={setUnit} />
        </div>
        <Button type="submit" className="h-11 flex-1 gap-2 px-4" disabled={pending}>
          <Plus aria-hidden />
          {pending ? t("adding") : t("submit")}
        </Button>
      </div>

      {duplicate && (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-lg border border-dashed bg-muted/50 p-3"
        >
          <p className="text-sm font-medium">{t("duplicate", { name: duplicate.name })}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="h-11 px-4"
              disabled={pending}
              onClick={increaseExisting}
            >
              {t("increase")}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 px-4"
              disabled={pending}
              onClick={(event) => submit(event, { force: true })}
            >
              {t("addAnyway")}
            </Button>
          </div>
        </div>
      )}

      <ErrorText message={error} />
    </form>
  );
}
