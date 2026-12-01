"use client";

import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf, errorReasonOf } from "@/lib/api/client";
import { quantitySchema, type UnitCode } from "@/lib/shopping";
import type { CategoryDto } from "@/server/services/catalog.service";
import type { ShoppingItemDto } from "@/server/services/shopping.service";

import { ErrorText, selectClass, UnitSelect, useErrorMessage } from "../shopping-shared";

type Draft = {
  name: string;
  quantity: string;
  unit: UnitCode | null;
  categoryId: string | null;
  note: string;
};

function draftOf(item: ShoppingItemDto): Draft {
  return {
    name: item.name,
    quantity: item.quantity.replace(".", ","),
    unit: item.unit,
    categoryId: item.categoryId,
    note: item.note ?? "",
  };
}

// Edits one item; the parent mounts it with `key={item.id}` so each item
// starts from a fresh draft. On a version conflict the user's input stays in the form;
// the newest version is loaded underneath so the next save succeeds.
export function ItemSheet({
  item,
  categories,
  onClose,
  onSaved,
  onDeleted,
  onConflict,
}: {
  item: ShoppingItemDto;
  categories: CategoryDto[];
  onClose: () => void;
  onSaved: (item: ShoppingItemDto) => void;
  onDeleted: (itemId: string) => void;
  onConflict: () => Promise<void>;
}) {
  const t = useTranslations("Shopping.item");
  const tAdd = useTranslations("Shopping.add");
  const tCommon = useTranslations("Common");
  const errorMessage = useErrorMessage();
  const ids = useId();

  const [draft, setDraft] = useState<Draft>(() => draftOf(item));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const current = item;

  async function send(body: Record<string, unknown>) {
    setPending(true);
    setError(null);
    try {
      const updated = await apiRequest<ShoppingItemDto>(`/shopping-items/${current.id}`, {
        method: "PATCH",
        body: { version: current.version, ...body },
      });
      onSaved(updated);
      onClose();
    } catch (err) {
      const code = errorCodeOf(err);
      setError(errorMessage(code, errorReasonOf(err)));
      if (code === "CONFLICT") await onConflict();
    } finally {
      setPending(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const quantity = quantitySchema.safeParse(draft.quantity);
    if (!draft.name.trim()) {
      setError(tAdd("nameRequired"));
      return;
    }
    if (!quantity.success) {
      setError(t("quantityInvalid"));
      return;
    }
    await send({
      name: draft.name.trim(),
      quantity: quantity.data,
      unit: draft.unit,
      categoryId: draft.categoryId,
      note: draft.note.trim() || null,
    });
  }

  async function remove() {
    setPending(true);
    setError(null);
    try {
      await apiRequest(`/shopping-items/${current.id}`, { method: "DELETE" });
      setConfirmDelete(false);
      onDeleted(current.id);
    } catch (err) {
      setConfirmDelete(false);
      setError(errorMessage(errorCodeOf(err), errorReasonOf(err)));
    } finally {
      setPending(false);
    }
  }

  const update = (patch: Partial<Draft>) => setDraft((value) => ({ ...value, ...patch }));

  return (
    <>
      <Sheet
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={t("title")}
        closeLabel={tCommon("close")}
      >
        <form onSubmit={save} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-name`}>{t("nameLabel")}</Label>
            <Input
              id={`${ids}-name`}
              value={draft.name}
              maxLength={200}
              onChange={(event) => update({ name: event.target.value })}
              className="h-11 text-base md:text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-quantity`}>{t("quantityLabel")}</Label>
              <Input
                id={`${ids}-quantity`}
                value={draft.quantity}
                inputMode="decimal"
                onChange={(event) => update({ quantity: event.target.value })}
                className="h-11 text-base md:text-sm"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-unit`}>{t("unitLabel")}</Label>
              <UnitSelect
                id={`${ids}-unit`}
                value={draft.unit}
                onChange={(unit) => update({ unit })}
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-category`}>{t("categoryLabel")}</Label>
            <select
              id={`${ids}-category`}
              value={draft.categoryId ?? ""}
              onChange={(event) => update({ categoryId: event.target.value || null })}
              className={selectClass}
            >
              <option value="">{tCommon("noCategory")}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-note`}>
              {t("noteLabel")}{" "}
              <span className="font-normal text-muted-foreground">({tCommon("optional")})</span>
            </Label>
            <Input
              id={`${ids}-note`}
              value={draft.note}
              maxLength={1000}
              placeholder={t("notePlaceholder")}
              onChange={(event) => update({ note: event.target.value })}
              className="h-11 text-base md:text-sm"
            />
          </div>

          <ErrorText message={error} />

          <div className="flex flex-col gap-2 sm:flex-row-reverse sm:flex-wrap">
            <Button type="submit" className="h-11 px-4" disabled={pending}>
              {pending ? tCommon("saving") : t("save")}
            </Button>
            {current.status === "ACTIVE" ? (
              <Button
                type="button"
                variant="outline"
                className="h-11 px-4"
                disabled={pending}
                onClick={() => send({ status: "CANCELLED" })}
              >
                {t("cancelItem")}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="destructive"
              className="h-11 gap-2 px-4 sm:mr-auto"
              disabled={pending}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 aria-hidden />
              {tCommon("delete")}
            </Button>
          </div>
        </form>
      </Sheet>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t("deleteConfirmTitle")}
        description={t("deleteConfirmDescription")}
        confirmLabel={tCommon("delete")}
        cancelLabel={tCommon("cancel")}
        destructive
        pending={pending}
        onConfirm={remove}
      />
    </>
  );
}
