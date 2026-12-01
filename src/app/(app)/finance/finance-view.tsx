"use client";

import { ChevronLeft, ChevronRight, Pencil, Plus, Settings2, Trash2, Wallet } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { cn } from "cn";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { EmptyState } from "@/components/shared/states";
import { displayName } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/sheet";
import { apiRequest } from "@/lib/api/client";
import { addMonths, percentOf, toCents } from "@/lib/finance";
import type { MemberDto } from "@/server/services/families.service";
import type { ExpenseDto, FinanceSummaryDto } from "@/server/services/finance.service";

import { ErrorText, selectClass } from "../shopping/shopping-shared";

import { CategoryDonut, colorFor, TrendBars } from "./charts";
import { ExpenseSheet, useFinanceError, useMoney } from "./finance-shared";
import { ManageSheet } from "./manage-sheet";

function BudgetBar({ percent }: { percent: number }) {
  const over = percent > 100;
  return (
    <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
      <div
        className={cn("h-full rounded-full", over ? "bg-destructive" : "bg-primary")}
        style={{ width: `${Math.min(percent, 100)}%` }}
      />
    </div>
  );
}

export function FinanceView({
  familyId,
  currentUserId,
  members,
  initialSummary,
}: {
  familyId: string;
  currentUserId: string;
  members: MemberDto[];
  initialSummary: FinanceSummaryDto;
}) {
  const t = useTranslations("Finance");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const errorMessage = useFinanceError();
  const money = useMoney(initialSummary.currency);

  const [summary, setSummary] = useState(initialSummary);
  const [month, setMonth] = useState(initialSummary.month);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [payerFilter, setPayerFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [editing, setEditing] = useState<ExpenseDto | null>(null);
  const [deleting, setDeleting] = useState<ExpenseDto | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [pending, setPending] = useState(false);

  const refresh = useCallback(async () => {
    const params = new URLSearchParams({ month });
    if (categoryFilter) params.set("categoryId", categoryFilter);
    if (payerFilter) params.set("paidBy", payerFilter);
    try {
      setSummary(await apiRequest<FinanceSummaryDto>(`/families/${familyId}/finance?${params}`));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [familyId, month, categoryFilter, payerFilter, errorMessage]);

  useEffect(() => {
    const timer = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch when the filters change
  }, [month, categoryFilter, payerFilter]);

  useFamilyEvents(familyId, {
    onChange: (event) => {
      if (event.entity === "finance") void refresh();
    },
    onReconnect: () => void refresh(),
  });

  const monthLabel = format.dateTime(new Date(`${month}-01T00:00:00Z`), {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const overall = summary.overallBudget;
  const overallPercent = overall ? percentOf(summary.total, overall) : 0;
  const remaining = overall ? toCents(overall) - toCents(summary.total) : 0n;
  const fromCentsAbs = (value: bigint) => {
    const abs = value < 0n ? -value : value;
    const fraction = (abs % 100n).toString().padStart(2, "0");
    return `${abs / 100n}${fraction === "00" ? "" : `.${fraction}`}`;
  };
  const defaultDate = summary.today.startsWith(month) ? summary.today : `${month}-01`;
  const categoryRows = summary.byCategory.filter((row) => Number(row.total) > 0 || row.budget);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            className="size-11"
            aria-label={t("previousMonth")}
            onClick={() => setMonth(addMonths(month, -1))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <h2 className="min-w-36 text-center text-lg font-semibold first-letter:uppercase">
            {monthLabel}
          </h2>
          <Button
            variant="ghost"
            className="size-11"
            aria-label={t("nextMonth")}
            onClick={() => setMonth(addMonths(month, 1))}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="h-11 gap-2 px-4" onClick={() => setManageOpen(true)}>
            <Settings2 aria-hidden />
            {t("manage.open")}
          </Button>
          <Button
            className="h-11 gap-2 px-4"
            onClick={() => {
              setFormKey((key) => key + 1);
              setFormOpen(true);
            }}
          >
            <Plus aria-hidden />
            {t("addExpense")}
          </Button>
        </div>
      </div>

      <ErrorText message={error} />

      <section
        className="flex flex-col gap-3 rounded-xl border bg-card p-4"
        aria-label={t("spent")}
      >
        <p className="text-sm text-muted-foreground">{t("spent")}</p>
        <p className="text-3xl font-semibold tracking-tight tabular-nums">
          {money(summary.total)}
          {overall && (
            <span className="ml-2 text-base font-normal text-muted-foreground">
              {t("ofBudget", { budget: money(overall) })}
            </span>
          )}
        </p>
        {overall ? (
          <>
            <BudgetBar percent={overallPercent} />
            <p
              className={cn(
                "text-sm",
                remaining < 0n ? "font-medium text-destructive" : "text-muted-foreground",
              )}
            >
              {remaining < 0n
                ? t("over", { amount: money(fromCentsAbs(remaining)) })
                : t("left", { amount: money(fromCentsAbs(remaining)) })}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{t("noBudget")}</p>
        )}
        {summary.otherCurrencies.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {t("otherCurrencies", {
              list: summary.otherCurrencies
                .map((row) =>
                  format.number(Number(row.total), { style: "currency", currency: row.currency }),
                )
                .join(", "),
            })}
          </p>
        )}
      </section>

      {categoryRows.length > 0 && (
        <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
          <h2 className="text-base font-semibold">{t("byCategory")}</h2>
          <div className="flex flex-col gap-4 md:flex-row md:items-center">
            <CategoryDonut
              data={categoryRows.map((row) => ({
                name: row.name ?? t("noCategory"),
                total: row.total,
              }))}
              money={money}
            />
            <ul className="flex min-w-0 flex-1 flex-col gap-3">
              {categoryRows.map((row, index) => (
                <li key={row.categoryId ?? "none"} className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-2 text-sm">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-full"
                      style={{
                        background: Number(row.total) > 0 ? colorFor(index) : "var(--muted)",
                      }}
                    />
                    <span className="min-w-0 flex-1 truncate">{row.name ?? t("noCategory")}</span>
                    <span className="font-medium tabular-nums">{money(row.total)}</span>
                    {row.budget && (
                      <span className="text-muted-foreground tabular-nums">
                        / {money(row.budget)}
                      </span>
                    )}
                  </div>
                  {row.percentOfBudget !== null && <BudgetBar percent={row.percentOfBudget} />}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <section className="flex flex-col gap-2 rounded-xl border bg-card p-4">
          <h2 className="text-base font-semibold">{t("trend")}</h2>
          <TrendBars trend={summary.trend} current={month} money={money} />
        </section>
        {summary.byPayer.length > 0 && (
          <section className="flex flex-col gap-2 rounded-xl border bg-card p-4">
            <h2 className="text-base font-semibold">{t("byPayer")}</h2>
            <ul className="flex flex-col gap-2">
              {summary.byPayer.map((row) => (
                <li key={row.userId} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate">{row.name}</span>
                  <span className="font-medium tabular-nums">{money(row.total)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">{t("expenses")}</h2>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label={t("filterCategory")}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className={cn(selectClass, "w-auto")}
            >
              <option value="">{t("allCategories")}</option>
              {summary.categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
            <select
              aria-label={t("filterPayer")}
              value={payerFilter}
              onChange={(e) => setPayerFilter(e.target.value)}
              className={cn(selectClass, "w-auto")}
            >
              <option value="">{t("allPayers")}</option>
              {members.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {displayName(member)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {summary.expenses.length === 0 ? (
          categoryFilter || payerFilter ? (
            <p className="text-sm text-muted-foreground">{t("nothingFound")}</p>
          ) : (
            <EmptyState icon={Wallet} title={t("emptyTitle")} description={t("emptyDescription")} />
          )
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {summary.expenses.map((expense) => (
              <li key={expense.id} className="flex items-center gap-1 pr-1">
                {/* Phones stack name, amount and details; wider screens use one row. */}
                <div className="flex min-h-14 min-w-0 flex-1 flex-col items-start gap-0.5 px-4 py-2 sm:flex-row sm:items-center sm:gap-3">
                  <span className="flex w-full min-w-0 flex-1 flex-col">
                    <span className="font-medium break-words sm:truncate">
                      {expense.categoryName ?? t("noCategory")}
                    </span>
                    <span className="line-clamp-2 text-xs break-words text-muted-foreground sm:truncate">
                      {format.dateTime(new Date(`${expense.expenseDate}T00:00:00Z`), {
                        day: "numeric",
                        month: "short",
                        timeZone: "UTC",
                      })}
                      {" · "}
                      {expense.paidByName}
                      {expense.comment ? ` · ${expense.comment}` : ""}
                    </span>
                  </span>
                  <span className="order-first shrink-0 font-semibold tabular-nums sm:order-none">
                    {money(expense.amount)}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  className="size-11 shrink-0"
                  aria-label={t("edit", { amount: money(expense.amount) })}
                  onClick={() => setEditing(expense)}
                >
                  <Pencil aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  className="size-11 shrink-0 text-muted-foreground"
                  aria-label={t("delete", { amount: money(expense.amount) })}
                  onClick={() => setDeleting(expense)}
                >
                  <Trash2 aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ExpenseSheet
        key={formKey}
        open={formOpen}
        onOpenChange={setFormOpen}
        familyId={familyId}
        currency={summary.currency}
        currentUserId={currentUserId}
        members={members}
        categories={summary.categories}
        defaultDate={defaultDate}
        onDone={() => {
          setFormOpen(false);
          void refresh();
        }}
      />

      {editing && (
        <ExpenseSheet
          key={editing.id}
          open
          onOpenChange={(open) => !open && setEditing(null)}
          familyId={familyId}
          currency={editing.currency}
          currentUserId={currentUserId}
          members={members}
          categories={summary.categories}
          expense={editing}
          defaultDate={editing.expenseDate}
          onDone={() => {
            setEditing(null);
            void refresh();
          }}
        />
      )}

      <ManageSheet
        open={manageOpen}
        onOpenChange={setManageOpen}
        familyId={familyId}
        summary={summary}
        onChanged={refresh}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t("deleteConfirm", { amount: deleting ? money(deleting.amount) : "" })}
        description={t("deleteText")}
        confirmLabel={tCommon("delete")}
        cancelLabel={tCommon("cancel")}
        destructive
        pending={pending}
        onConfirm={async () => {
          const target = deleting;
          if (!target) return;
          setPending(true);
          try {
            await apiRequest(`/expenses/${target.id}`, { method: "DELETE" });
            await refresh();
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setPending(false);
            setDeleting(null);
          }
        }}
      />
    </>
  );
}
