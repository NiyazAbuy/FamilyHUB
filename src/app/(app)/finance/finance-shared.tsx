"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useId, useRef, useState, type FormEvent } from "react";

import { displayName } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf, errorReasonOf, newIdempotencyKey } from "@/lib/api/client";
import { EXPENSE_COMMENT_MAX } from "@/lib/finance";
import type { MemberDto } from "@/server/services/families.service";
import type { CategoryDto, ExpenseDto } from "@/server/services/finance.service";

import { ErrorText, selectClass } from "../shopping/shopping-shared";

const FINANCE_REASONS = ["CATEGORY_NOT_FOUND", "PAYER_NOT_MEMBER", "DUPLICATE_NAME"] as const;
type FinanceReason = (typeof FINANCE_REASONS)[number];

export function useFinanceError() {
  const t = useTranslations("Finance.reasons");
  const tErrors = useTranslations("Errors");
  const tShopping = useTranslations("Shopping");
  return (error: unknown) => {
    const reason = errorReasonOf(error);
    if (reason && (FINANCE_REASONS as readonly string[]).includes(reason)) {
      return t(reason as FinanceReason);
    }
    const code = errorCodeOf(error);
    return code === "CONFLICT" ? tShopping("conflict") : tErrors(code);
  };
}

export function useMoney(currency: string) {
  const format = useFormatter();
  return (amount: string) =>
    format.number(Number(amount), {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
      minimumFractionDigits: amount.includes(".") ? 2 : 0,
    });
}

// Russian input: spaces and a decimal comma are allowed.
export function parseAmount(value: string): string | null {
  const clean = value.replace(/[\s ]/g, "").replace(",", ".");
  return /^\d{1,12}(\.\d{1,2})?$/.test(clean) && Number(clean) > 0 ? clean : null;
}

export function ExpenseSheet({
  open,
  onOpenChange,
  familyId,
  currency,
  currentUserId,
  members,
  categories,
  expense,
  defaultDate,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  familyId: string;
  currency: string;
  currentUserId: string;
  members: MemberDto[];
  categories: CategoryDto[];
  expense?: ExpenseDto;
  defaultDate: string;
  onDone: () => void;
}) {
  const t = useTranslations("Finance.form");
  const tFinance = useTranslations("Finance");
  const tCommon = useTranslations("Common");
  const errorMessage = useFinanceError();
  const ids = useId();
  const [amount, setAmount] = useState(expense?.amount.replace(".", ",") ?? "");
  const [categoryId, setCategoryId] = useState(expense?.categoryId ?? "");
  const [paidBy, setPaidBy] = useState(expense?.paidBy ?? currentUserId);
  const [date, setDate] = useState(expense?.expenseDate ?? defaultDate);
  const [comment, setComment] = useState(expense?.comment ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const createKey = useRef<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = parseAmount(amount);
    if (!value) {
      setError(t("amountRequired"));
      return;
    }
    const body = {
      amount: value,
      categoryId: categoryId || null,
      paidBy,
      expenseDate: date,
      comment: comment.trim() || null,
    };
    setPending(true);
    setError(null);
    try {
      if (expense) {
        await apiRequest(`/expenses/${expense.id}`, {
          method: "PATCH",
          body: { ...body, version: expense.version },
        });
      } else {
        createKey.current ??= newIdempotencyKey();
        await apiRequest(`/families/${familyId}/expenses`, {
          method: "POST",
          body,
          idempotencyKey: createKey.current,
        });
        createKey.current = null;
        setAmount("");
        setComment("");
      }
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  // A deleted category of an edited expense stays selectable.
  const options =
    expense?.categoryId && !categories.some((c) => c.id === expense.categoryId)
      ? [...categories, { id: expense.categoryId, name: expense.categoryName ?? "" }]
      : categories;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={expense ? t("editTitle") : t("createTitle")}
      closeLabel={tCommon("close")}
    >
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-amount`}>{t("amountLabel", { currency })}</Label>
          <Input
            id={`${ids}-amount`}
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="h-11 text-lg font-semibold tabular-nums"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-category`}>{t("categoryLabel")}</Label>
            <select
              id={`${ids}-category`}
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className={selectClass}
            >
              <option value="">{tFinance("noCategory")}</option>
              {options.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-date`}>{t("dateLabel")}</Label>
            <Input
              id={`${ids}-date`}
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-11 text-base md:text-sm"
            />
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-payer`}>{t("paidByLabel")}</Label>
          <select
            id={`${ids}-payer`}
            value={paidBy}
            onChange={(e) => setPaidBy(e.target.value)}
            className={selectClass}
          >
            {members.map((member) => (
              <option key={member.userId} value={member.userId}>
                {member.userId === currentUserId
                  ? t("me", { name: displayName(member) })
                  : displayName(member)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-comment`}>
            {t("commentLabel")}{" "}
            <span className="font-normal text-muted-foreground">({tCommon("optional")})</span>
          </Label>
          <Input
            id={`${ids}-comment`}
            value={comment}
            maxLength={EXPENSE_COMMENT_MAX}
            onChange={(e) => setComment(e.target.value)}
            className="h-11 text-base md:text-sm"
          />
        </div>
        <ErrorText message={error} />
        <Button type="submit" className="h-11" disabled={pending}>
          {pending ? tCommon("saving") : expense ? t("submitEdit") : t("submitCreate")}
        </Button>
      </form>
    </Sheet>
  );
}
