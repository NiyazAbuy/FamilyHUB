"use client";

import { ArrowUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { cn } from "cn";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  apiRequest,
  apiRequestWithMeta,
  errorCodeOf,
  errorReasonOf,
  newIdempotencyKey,
} from "@/lib/api/client";
import { normalizeDecimal, normalizeName, parseShoppingEntry } from "@/lib/shopping";
import type { CategoryDto } from "@/server/services/catalog.service";
import type { ShoppingItemDto, SuggestionDto } from "@/server/services/shopping.service";

import { ErrorText, useErrorMessage } from "../shopping-shared";

const SUGGESTION_DELAY_MS = 200;

// One field: «молоко 2 л» becomes «молоко», 2, «л»; Enter adds it. Quantity
// defaults to 1. Unit, category and note can be changed later in the item.
export function AddItemForm({
  familyId,
  listId,
  items,
  categories,
  onAdded,
  onItemUpdated,
  autoFocus = false,
  className,
}: {
  familyId: string;
  listId: string;
  items: ShoppingItemDto[];
  categories: CategoryDto[];
  onAdded: (item: ShoppingItemDto) => void;
  onItemUpdated: (item: ShoppingItemDto) => void;
  autoFocus?: boolean;
  className?: string;
}) {
  const t = useTranslations("Shopping.add");
  const errorMessage = useErrorMessage();
  const ids = useId();
  const nameInput = useRef<HTMLInputElement>(null);

  const [text, setText] = useState("");
  const [picked, setPicked] = useState<SuggestionDto | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestionDto[]>([]);
  const [duplicate, setDuplicate] = useState<ShoppingItemDto | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Reused until the item is created, so a retry never adds it twice.
  const pendingKey = useRef<string | null>(null);

  const entry = parseShoppingEntry(text);
  const query = entry.name;

  useEffect(() => {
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
  }, [query, picked, familyId]);

  const visibleSuggestions = query && !picked ? suggestions : [];

  function resetForm() {
    setText("");
    setPicked(null);
    setSuggestions([]);
    setDuplicate(null);
    pendingKey.current = null;
    nameInput.current?.focus();
  }

  function pick(suggestion: SuggestionDto) {
    // Keep a typed quantity: «молоко 2» + suggestion «Молоко» → «Молоко 2».
    const typed = text.trim().replace(/\s+/g, " ");
    if (entry.quantity && typed.startsWith(entry.name)) {
      setText(`${suggestion.name}${typed.slice(entry.name.length)}`);
    } else if (entry.quantity && typed.endsWith(entry.name)) {
      setText(`${typed.slice(0, typed.length - entry.name.length)}${suggestion.name}`);
    } else {
      setText(suggestion.name);
    }
    setPicked(suggestion);
    setSuggestions([]);
    nameInput.current?.focus();
  }

  async function submit(event: FormEvent, options: { force?: boolean } = {}) {
    event.preventDefault();
    // «сыр» is stored as «Сыр», like the rest of the list.
    const name = entry.name.charAt(0).toLocaleUpperCase("ru-RU") + entry.name.slice(1);
    if (!name) {
      setError(t("nameRequired"));
      return;
    }

    const existing = items.find(
      (item) => item.status === "ACTIVE" && normalizeName(item.name) === normalizeName(name),
    );
    if (existing && !options.force) {
      setDuplicate(existing);
      return;
    }

    const fromSuggestion =
      picked && normalizeName(picked.name) === normalizeName(name) ? picked : null;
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
            name,
            quantity: entry.quantity ?? "1",
            unit: entry.unit ?? fromSuggestion?.unit ?? null,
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
    const total = normalizeDecimal(
      (Number(duplicate.quantity) + Number(entry.quantity ?? "1")).toFixed(3),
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
      className={cn("flex flex-col gap-2", className)}
    >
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

      {visibleSuggestions.length > 0 && (
        <ul
          id={`${ids}-suggestions`}
          aria-label={t("suggestions")}
          className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5"
        >
          {visibleSuggestions.map((suggestion) => (
            <li key={`${suggestion.productId ?? "past"}-${suggestion.name}`} className="shrink-0">
              <button
                type="button"
                onClick={() => pick(suggestion)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border bg-background px-3 text-sm whitespace-nowrap outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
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

      <div className="flex items-center gap-2">
        <Input
          ref={nameInput}
          id={`${ids}-name`}
          aria-label={t("nameLabel")}
          value={text}
          maxLength={220}
          autoComplete="off"
          enterKeyHint="send"
          autoFocus={autoFocus}
          placeholder={t("namePlaceholder")}
          aria-controls={visibleSuggestions.length > 0 ? `${ids}-suggestions` : undefined}
          onChange={(event) => {
            setText(event.target.value);
            setPicked(null);
            setDuplicate(null);
            setError(null);
          }}
          className="h-11 flex-1 text-base md:text-sm"
        />
        <Button
          type="submit"
          className="size-11 shrink-0 rounded-full"
          disabled={pending}
          aria-label={pending ? t("adding") : t("submitLabel")}
        >
          <ArrowUp aria-hidden className="size-5" />
        </Button>
      </div>
    </form>
  );
}
