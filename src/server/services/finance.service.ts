import "server-only";

import { z } from "zod";

import { AppError } from "@/lib/errors/app-error";
import {
  addMonths,
  CATEGORY_NAME_MAX,
  DEFAULT_EXPENSE_CATEGORIES,
  EXPENSE_COMMENT_MAX,
  fromCents,
  moneySchema,
  monthRange,
  percentOf,
  sumMoney,
  toCents,
  TREND_MONTHS,
} from "@/lib/finance";
import { todayIn } from "@/lib/tasks";
import { uuidSchema } from "@/lib/validation/http";
import type { Database, DbExecutor } from "@/server/db/client";
import { isUniqueViolation } from "@/server/db/errors";
import type { Expense, Family } from "@/server/db/schema";
import { notifyFamily } from "@/server/realtime/notify";
import { logActivity } from "@/server/repositories/activity.repository";
import { listActiveMembers } from "@/server/repositories/families.repository";
import {
  deleteBudget,
  findActiveCategory,
  findExpenseById,
  findExpenseByKey,
  insertCategories,
  insertExpense,
  listBudgets,
  listCategories,
  listExpenses,
  softDeleteExpense,
  totalsByCategory,
  totalsByMonth,
  totalsByPayer,
  updateCategory,
  updateExpense,
  upsertBudget,
} from "@/server/repositories/finance.repository";

import { requireFamilyMembership } from "./families.service";

// ---------------------------------------------------------------- schemas

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const categoryNameSchema = z.string().trim().min(1).max(CATEGORY_NAME_MAX);

const expenseFields = {
  amount: moneySchema,
  categoryId: uuidSchema.nullish(),
  paidBy: uuidSchema.optional(),
  expenseDate: z.iso.date(),
  comment: z.string().trim().max(EXPENSE_COMMENT_MAX).nullish(),
};

export const createExpenseSchema = z.object(expenseFields).strict();
export const updateExpenseSchema = z
  .object({ ...expenseFields, version: z.number().int().positive() })
  .strict();
export const categorySchema = z.object({ name: categoryNameSchema }).strict();
export const budgetSchema = z
  .object({ categoryId: uuidSchema.nullable(), amount: moneySchema.nullable() })
  .strict();
export const financeQuerySchema = z.object({
  month: monthSchema.optional(),
  categoryId: uuidSchema.optional(),
  paidBy: uuidSchema.optional(),
});

// ---------------------------------------------------------------- DTOs

export type ExpenseDto = {
  id: string;
  amount: string;
  currency: string;
  categoryId: string | null;
  categoryName: string | null;
  paidBy: string;
  paidByName: string;
  expenseDate: string;
  comment: string | null;
  version: number;
};

export type CategoryDto = { id: string; name: string };

export type FinanceSummaryDto = {
  month: string;
  today: string;
  currency: string;
  total: string;
  // Expenses in other currencies (after the family currency changed).
  otherCurrencies: { currency: string; total: string }[];
  overallBudget: string | null;
  byCategory: {
    categoryId: string | null;
    name: string | null;
    total: string;
    count: number;
    budget: string | null;
    percentOfBudget: number | null;
  }[];
  // Budgets of categories without expenses this month.
  byPayer: { userId: string; name: string; total: string }[];
  trend: { month: string; total: string }[];
  expenses: ExpenseDto[];
  categories: CategoryDto[];
};

function unprocessable(reason: string): AppError {
  return new AppError("UNPROCESSABLE", reason, { details: [{ reason }] });
}

function personName(row: {
  firstName: string | null;
  lastName: string | null;
  username: string | null;
}) {
  return [row.firstName, row.lastName].filter(Boolean).join(" ") || row.username || "";
}

function normalizeMoney(value: string): string {
  return fromCents(toCents(value));
}

async function signal(db: DbExecutor, familyId: string, id: string) {
  await notifyFamily(db, { familyId, entity: "finance", id, op: "updated" });
}

// ---------------------------------------------------------------- guards

async function loadExpenseForMember(db: DbExecutor, userId: string, expenseId: string) {
  const expense = await findExpenseById(db, expenseId);
  if (!expense) throw new AppError("NOT_FOUND", "Expense not found");
  const family = await requireFamilyMembership(db, userId, expense.familyId);
  return { expense, family };
}

async function resolveFields(
  db: DbExecutor,
  family: Family,
  userId: string,
  input: z.infer<typeof createExpenseSchema>,
) {
  let categoryName: string | null = null;
  if (input.categoryId) {
    const category = await findActiveCategory(db, family.id, input.categoryId);
    if (!category) throw unprocessable("CATEGORY_NOT_FOUND");
    categoryName = category.name;
  }
  const paidBy = input.paidBy ?? userId;
  if (paidBy !== userId) {
    const members = await listActiveMembers(db, family.id);
    if (!members.some((member) => member.userId === paidBy))
      throw unprocessable("PAYER_NOT_MEMBER");
  }
  return {
    patch: {
      amount: input.amount,
      categoryId: input.categoryId ?? null,
      paidBy,
      expenseDate: input.expenseDate,
      comment: input.comment || null,
    },
    categoryName,
  };
}

function activityMetadata(expense: Expense, categoryName: string | null) {
  return {
    amount: normalizeMoney(expense.amount),
    currency: expense.currency,
    ...(categoryName ? { category: categoryName } : {}),
  };
}

// ---------------------------------------------------------------- expenses

// Expenses are created only by this explicit call (FR-FIN-01, FR-FIN-05).
// The category purchases go to: «Продукты», created when the family has none.
export async function ensureGroceriesCategory(tx: DbExecutor, familyId: string): Promise<string> {
  const name = DEFAULT_EXPENSE_CATEGORIES[0];
  const existing = await listCategories(tx, familyId);
  const found = existing.find((row) => row.name.trim().toLowerCase() === name.toLowerCase());
  if (found) return found.id;
  const [row] = await insertCategories(tx, familyId, [{ name, sortOrder: existing.length }]);
  if (row) {
    await signal(tx, familyId, row.id);
    return row.id;
  }
  // Created concurrently: read it back.
  const again = (await listCategories(tx, familyId)).find(
    (category) => category.name.trim().toLowerCase() === name.toLowerCase(),
  );
  if (!again) throw new Error("Groceries category missing after conflict");
  return again.id;
}

// Creates an expense inside a caller's transaction (also used by stock-in with
// a price). The caller has verified membership.
export async function createExpenseInTransaction(
  tx: DbExecutor,
  family: Family,
  userId: string,
  input: z.infer<typeof createExpenseSchema>,
  idempotencyKey: string | null,
): Promise<{ id: string; created: boolean }> {
  if (idempotencyKey) {
    const existing = await findExpenseByKey(tx, family.id, idempotencyKey);
    if (existing) return { id: existing.id, created: false };
  }
  const { patch, categoryName } = await resolveFields(tx, family, userId, input);
  const expense = await insertExpense(tx, {
    ...patch,
    familyId: family.id,
    currency: family.defaultCurrency,
    createdBy: userId,
    idempotencyKey,
  });
  await logActivity(tx, {
    familyId: family.id,
    userId,
    action: "expense.created",
    entityId: expense.id,
    metadata: activityMetadata(expense, categoryName),
  });
  await signal(tx, family.id, expense.id);
  return { id: expense.id, created: true };
}

export async function createExpense(
  db: Database,
  userId: string,
  familyId: string,
  input: z.infer<typeof createExpenseSchema>,
  idempotencyKey: string | null,
): Promise<{ id: string; created: boolean }> {
  try {
    return await db.transaction(async (tx) => {
      const family = await requireFamilyMembership(tx, userId, familyId);
      return createExpenseInTransaction(tx, family, userId, input, idempotencyKey);
    });
  } catch (error) {
    if (idempotencyKey && isUniqueViolation(error)) {
      await requireFamilyMembership(db, userId, familyId);
      const existing = await findExpenseByKey(db, familyId, idempotencyKey);
      if (existing) return { id: existing.id, created: false };
    }
    throw error;
  }
}

export async function changeExpense(
  db: Database,
  userId: string,
  expenseId: string,
  input: z.infer<typeof updateExpenseSchema>,
): Promise<void> {
  await db.transaction(async (tx) => {
    const { family } = await loadExpenseForMember(tx, userId, expenseId);
    const { version, ...fields } = input;
    const { patch, categoryName } = await resolveFields(tx, family, userId, fields);
    const updated = await updateExpense(tx, { familyId: family.id, expenseId, version, patch });
    if (!updated) throw new AppError("CONFLICT", "Expense was changed by someone else");
    await logActivity(tx, {
      familyId: family.id,
      userId,
      action: "expense.updated",
      entityId: expenseId,
      metadata: activityMetadata(updated, categoryName),
    });
    await signal(tx, family.id, expenseId);
  });
}

export async function removeExpense(db: Database, userId: string, expenseId: string) {
  await db.transaction(async (tx) => {
    const { expense, family } = await loadExpenseForMember(tx, userId, expenseId);
    await softDeleteExpense(tx, family.id, expenseId);
    await logActivity(tx, {
      familyId: family.id,
      userId,
      action: "expense.deleted",
      entityId: expenseId,
      metadata: activityMetadata(expense, null),
    });
    await signal(tx, family.id, expenseId);
  });
}

// ---------------------------------------------------------------- categories

export async function getCategories(db: DbExecutor, userId: string, familyId: string) {
  await requireFamilyMembership(db, userId, familyId);
  return (await listCategories(db, familyId)).map((row) => ({ id: row.id, name: row.name }));
}

export async function addCategory(
  db: Database,
  userId: string,
  familyId: string,
  input: z.infer<typeof categorySchema>,
): Promise<CategoryDto> {
  return db.transaction(async (tx) => {
    await requireFamilyMembership(tx, userId, familyId);
    const existing = await listCategories(tx, familyId);
    if (existing.some((row) => row.name.toLowerCase() === input.name.toLowerCase())) {
      throw unprocessable("DUPLICATE_NAME");
    }
    const [row] = await insertCategories(tx, familyId, [
      { name: input.name, sortOrder: existing.length },
    ]);
    if (!row) throw unprocessable("DUPLICATE_NAME");
    await signal(tx, familyId, row.id);
    return { id: row.id, name: row.name };
  });
}

// Adds the suggested categories that the family does not have yet.
export async function addDefaultCategories(db: Database, userId: string, familyId: string) {
  await db.transaction(async (tx) => {
    await requireFamilyMembership(tx, userId, familyId);
    const existing = new Set((await listCategories(tx, familyId)).map((r) => r.name.toLowerCase()));
    const missing = DEFAULT_EXPENSE_CATEGORIES.filter((name) => !existing.has(name.toLowerCase()));
    await insertCategories(
      tx,
      familyId,
      missing.map((name, index) => ({ name, sortOrder: existing.size + index })),
    );
    await signal(tx, familyId, familyId);
  });
}

async function loadCategoryFamily(db: DbExecutor, userId: string, familyId: string, id: string) {
  await requireFamilyMembership(db, userId, familyId);
  const category = await findActiveCategory(db, familyId, id);
  if (!category) throw new AppError("NOT_FOUND", "Category not found");
  return category;
}

export async function renameCategory(
  db: Database,
  userId: string,
  familyId: string,
  categoryId: string,
  input: z.infer<typeof categorySchema>,
) {
  try {
    await db.transaction(async (tx) => {
      await loadCategoryFamily(tx, userId, familyId, categoryId);
      await updateCategory(tx, { familyId, categoryId, patch: { name: input.name } });
      await signal(tx, familyId, categoryId);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw unprocessable("DUPLICATE_NAME");
    throw error;
  }
}

// Expenses keep their (deleted) category; its budget is removed.
export async function removeCategory(
  db: Database,
  userId: string,
  familyId: string,
  categoryId: string,
) {
  await db.transaction(async (tx) => {
    await loadCategoryFamily(tx, userId, familyId, categoryId);
    await updateCategory(tx, { familyId, categoryId, patch: { deletedAt: new Date() } });
    await deleteBudget(tx, familyId, categoryId);
    await signal(tx, familyId, categoryId);
  });
}

// ---------------------------------------------------------------- budgets

// Sets (amount) or removes (null) the monthly budget of a category or, with
// categoryId null, of the whole family.
export async function setBudget(
  db: Database,
  userId: string,
  familyId: string,
  input: z.infer<typeof budgetSchema>,
) {
  await db.transaction(async (tx) => {
    const family = await requireFamilyMembership(tx, userId, familyId);
    let categoryName: string | null = null;
    if (input.categoryId) {
      categoryName = (await loadCategoryFamily(tx, userId, familyId, input.categoryId)).name;
    }
    if (input.amount === null) {
      await deleteBudget(tx, familyId, input.categoryId);
    } else {
      await upsertBudget(tx, {
        familyId,
        categoryId: input.categoryId,
        amount: input.amount,
        currency: family.defaultCurrency,
      });
    }
    await logActivity(tx, {
      familyId,
      userId,
      action: "budget.updated",
      metadata: {
        ...(categoryName ? { category: categoryName } : {}),
        ...(input.amount ? { amount: input.amount, currency: family.defaultCurrency } : {}),
      },
    });
    await signal(tx, familyId, familyId);
  });
}

// ---------------------------------------------------------------- summary

export async function getFinanceSummary(
  db: DbExecutor,
  userId: string,
  familyId: string,
  query: z.infer<typeof financeQuerySchema>,
): Promise<FinanceSummaryDto> {
  const family = await requireFamilyMembership(db, userId, familyId);
  const today = todayIn(family.timezone);
  const month = query.month ?? today.slice(0, 7);
  const { from, to } = monthRange(month);
  const currency = family.defaultCurrency;
  const trendFrom = monthRange(addMonths(month, -(TREND_MONTHS - 1))).from;

  const [categories, budgetRows, byCategoryRows, byPayerRows, monthRows, expenseRows] =
    await Promise.all([
      listCategories(db, familyId),
      listBudgets(db, familyId),
      totalsByCategory(db, familyId, from, to),
      totalsByPayer(db, familyId, from, to),
      totalsByMonth(db, familyId, currency, trendFrom, to),
      listExpenses(db, {
        familyId,
        from,
        to,
        categoryId: query.categoryId,
        paidBy: query.paidBy,
      }),
    ]);

  const inCurrency = byCategoryRows.filter((row) => row.currency === currency);
  const total = sumMoney(inCurrency.map((row) => row.total));
  const others = new Map<string, string[]>();
  for (const row of byCategoryRows.filter((r) => r.currency !== currency)) {
    others.set(row.currency, [...(others.get(row.currency) ?? []), row.total]);
  }
  const budgetOf = (categoryId: string | null) =>
    budgetRows.find((row) => row.categoryId === categoryId && row.currency === currency);
  const nameOf = (categoryId: string | null) =>
    categoryId
      ? (categories.find((c) => c.id === categoryId)?.name ??
        expenseRows.find((r) => r.expense.categoryId === categoryId)?.categoryName ??
        null)
      : null;

  // Every category with spending or a budget, largest first.
  const ids = new Set<string | null>([
    ...inCurrency.map((row) => row.categoryId),
    ...budgetRows.filter((row) => row.categoryId !== null).map((row) => row.categoryId),
  ]);
  const byCategory = [...ids]
    .map((categoryId) => {
      const row = inCurrency.find((r) => r.categoryId === categoryId);
      const spent = row ? normalizeMoney(row.total) : "0";
      const budget = budgetOf(categoryId);
      return {
        categoryId,
        name: nameOf(categoryId),
        total: spent,
        count: row?.count ?? 0,
        budget: budget ? normalizeMoney(budget.amount) : null,
        percentOfBudget: budget ? percentOf(spent, budget.amount) : null,
      };
    })
    .sort((a, b) => Number(toCents(b.total) - toCents(a.total)));

  const trend = Array.from({ length: TREND_MONTHS }, (_, index) => {
    const value = addMonths(month, index - (TREND_MONTHS - 1));
    const row = monthRows.find((r) => r.month === value);
    return { month: value, total: row ? normalizeMoney(row.total) : "0" };
  });

  const overall = budgetOf(null);
  return {
    month,
    today,
    currency,
    total,
    otherCurrencies: [...others].map(([code, values]) => ({
      currency: code,
      total: sumMoney(values),
    })),
    overallBudget: overall ? normalizeMoney(overall.amount) : null,
    byCategory,
    byPayer: byPayerRows
      .filter((row) => row.currency === currency)
      .map((row) => ({
        userId: row.userId,
        name: personName(row),
        total: normalizeMoney(row.total),
      }))
      .sort((a, b) => Number(toCents(b.total) - toCents(a.total))),
    trend,
    expenses: expenseRows.map(({ expense, categoryName, ...payer }) => ({
      id: expense.id,
      amount: normalizeMoney(expense.amount),
      currency: expense.currency,
      categoryId: expense.categoryId,
      categoryName,
      paidBy: expense.paidBy,
      paidByName: personName({
        firstName: payer.payerFirstName,
        lastName: payer.payerLastName,
        username: payer.payerUsername,
      }),
      expenseDate: expense.expenseDate,
      comment: expense.comment,
      version: expense.version,
    })),
    categories: categories.map((row) => ({ id: row.id, name: row.name })),
  };
}

// Dashboard: this month's spending against the overall budget.
export async function getMonthSpending(db: DbExecutor, userId: string, familyId: string) {
  const summary = await getFinanceSummary(db, userId, familyId, {});
  return {
    total: summary.total,
    currency: summary.currency,
    budget: summary.overallBudget,
  };
}
