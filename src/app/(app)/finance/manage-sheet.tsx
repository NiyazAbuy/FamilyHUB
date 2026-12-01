"use client";

import { Check, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { apiRequest } from "@/lib/api/client";
import { CATEGORY_NAME_MAX } from "@/lib/finance";
import type { CategoryDto, FinanceSummaryDto } from "@/server/services/finance.service";

import { ErrorText } from "../shopping/shopping-shared";

import { parseAmount, useFinanceError } from "./finance-shared";

// Budget input: empty means "no limit".
function BudgetField({
  id,
  label,
  initial,
  onSave,
}: {
  id: string;
  label: string;
  initial: string | null;
  onSave: (amount: string | null) => Promise<void>;
}) {
  const t = useTranslations("Finance");
  const [value, setValue] = useState(initial?.replace(".", ",") ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const dirty = value.trim() !== (initial?.replace(".", ",") ?? "");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const amount = value.trim() === "" ? null : parseAmount(value);
    if (value.trim() !== "" && !amount) {
      setError(t("form.amountRequired"));
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onSave(amount);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="flex flex-col gap-1" onSubmit={submit} noValidate>
      <Label htmlFor={id} className="text-sm">
        {label}
      </Label>
      <div className="flex gap-2">
        <Input
          id={id}
          inputMode="decimal"
          value={value}
          placeholder={t("manage.budgetPlaceholder")}
          onChange={(e) => setValue(e.target.value)}
          className="h-11 text-base tabular-nums md:text-sm"
        />
        <Button
          type="submit"
          variant="outline"
          className="size-11 shrink-0"
          aria-label={t("manage.saveBudget")}
          disabled={pending || !dirty}
        >
          <Check aria-hidden />
        </Button>
      </div>
      <ErrorText message={error} />
    </form>
  );
}

export function ManageSheet({
  open,
  onOpenChange,
  familyId,
  summary,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  familyId: string;
  summary: FinanceSummaryDto;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("Finance.manage");
  const tCommon = useTranslations("Common");
  const errorMessage = useFinanceError();
  const ids = useId();
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<CategoryDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setPending(true);
    setError(null);
    try {
      await action();
      await onChanged();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setPending(false);
    }
  }

  const saveBudget = (categoryId: string | null) => async (amount: string | null) => {
    try {
      await apiRequest(`/families/${familyId}/budgets`, {
        method: "PUT",
        body: { categoryId, amount },
      });
    } catch (err) {
      throw new Error(errorMessage(err));
    }
    setNotice(t("budgetSaved"));
    await onChanged();
  };

  const budgetOf = (categoryId: string) =>
    summary.byCategory.find((row) => row.categoryId === categoryId)?.budget ?? null;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("title")}
      description={t("description")}
      closeLabel={tCommon("close")}
    >
      <div className="flex flex-col gap-5">
        <BudgetField
          key={`overall-${summary.overallBudget}`}
          id={`${ids}-overall`}
          label={t("overall")}
          initial={summary.overallBudget}
          onSave={saveBudget(null)}
        />

        <p role="status" aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
          {notice}
        </p>
        <ErrorText message={error} />

        {summary.categories.length === 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">{t("empty")}</p>
            <Button
              variant="outline"
              className="h-11 self-start px-4"
              disabled={pending}
              onClick={() =>
                void run(() =>
                  apiRequest(`/families/${familyId}/expense-categories/defaults`, {
                    method: "POST",
                  }),
                )
              }
            >
              {t("defaults")}
            </Button>
          </div>
        ) : (
          <ul className="flex flex-col gap-4">
            {summary.categories.map((category) => (
              <li key={category.id} className="flex flex-col gap-2 rounded-xl border p-3">
                {renaming?.id === category.id ? (
                  <form
                    className="flex gap-2"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      const next = renaming.name.trim();
                      if (!next) return;
                      const ok = await run(() =>
                        apiRequest(`/families/${familyId}/expense-categories/${category.id}`, {
                          method: "PATCH",
                          body: { name: next },
                        }),
                      );
                      if (ok) setRenaming(null);
                    }}
                  >
                    <Input
                      aria-label={t("rename", { name: category.name })}
                      value={renaming.name}
                      maxLength={CATEGORY_NAME_MAX}
                      onChange={(e) => setRenaming({ id: category.id, name: e.target.value })}
                      className="h-11 text-base md:text-sm"
                    />
                    <Button type="submit" className="h-11 px-4" disabled={pending}>
                      {tCommon("save")}
                    </Button>
                  </form>
                ) : (
                  <div className="flex items-center gap-1">
                    <span className="min-w-0 flex-1 font-medium break-words">{category.name}</span>
                    <Button
                      variant="ghost"
                      className="size-11"
                      aria-label={t("rename", { name: category.name })}
                      onClick={() => setRenaming({ id: category.id, name: category.name })}
                    >
                      <Pencil aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      className="size-11 text-muted-foreground"
                      aria-label={t("delete", { name: category.name })}
                      onClick={() => setDeleting(category)}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </div>
                )}
                <BudgetField
                  key={`${category.id}-${budgetOf(category.id)}`}
                  id={`${ids}-${category.id}`}
                  label={t("budgetLabel", { name: category.name })}
                  initial={budgetOf(category.id)}
                  onSave={saveBudget(category.id)}
                />
              </li>
            ))}
          </ul>
        )}

        <form
          className="flex flex-col gap-1.5"
          onSubmit={async (event) => {
            event.preventDefault();
            const value = name.trim();
            if (!value) return;
            const ok = await run(() =>
              apiRequest(`/families/${familyId}/expense-categories`, {
                method: "POST",
                body: { name: value },
              }),
            );
            if (ok) setName("");
          }}
        >
          <Label htmlFor={`${ids}-new`}>{t("newCategory")}</Label>
          <div className="flex gap-2">
            <Input
              id={`${ids}-new`}
              value={name}
              maxLength={CATEGORY_NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              className="h-11 text-base md:text-sm"
            />
            <Button type="submit" className="h-11 px-4" disabled={pending || !name.trim()}>
              {t("add")}
            </Button>
          </div>
        </form>
      </div>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(value) => !value && setDeleting(null)}
        title={t("deleteConfirm", { name: deleting?.name ?? "" })}
        description={t("deleteText")}
        confirmLabel={tCommon("delete")}
        cancelLabel={tCommon("cancel")}
        destructive
        pending={pending}
        onConfirm={async () => {
          const target = deleting;
          setDeleting(null);
          if (target) {
            await run(() =>
              apiRequest(`/families/${familyId}/expense-categories/${target.id}`, {
                method: "DELETE",
              }),
            );
          }
        }}
      />
    </Sheet>
  );
}
