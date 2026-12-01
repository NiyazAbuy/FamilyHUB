import "server-only";

import { and, asc, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";

import type { DbExecutor } from "@/server/db/client";
import {
  budgets,
  expenseCategories,
  expenses,
  users,
  type Expense,
  type ExpenseCategory,
} from "@/server/db/schema";

// ---------------------------------------------------------------- categories

export async function listCategories(db: DbExecutor, familyId: string) {
  return db
    .select()
    .from(expenseCategories)
    .where(and(eq(expenseCategories.familyId, familyId), isNull(expenseCategories.deletedAt)))
    .orderBy(asc(expenseCategories.sortOrder), asc(sql`lower(${expenseCategories.name})`));
}

export async function findActiveCategory(
  db: DbExecutor,
  familyId: string,
  categoryId: string,
): Promise<ExpenseCategory | null> {
  const [row] = await db
    .select()
    .from(expenseCategories)
    .where(
      and(
        eq(expenseCategories.id, categoryId),
        eq(expenseCategories.familyId, familyId),
        isNull(expenseCategories.deletedAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function insertCategories(
  db: DbExecutor,
  familyId: string,
  names: { name: string; sortOrder: number }[],
) {
  if (names.length === 0) return [];
  return db
    .insert(expenseCategories)
    .values(names.map((row) => ({ familyId, ...row })))
    .onConflictDoNothing()
    .returning();
}

export async function updateCategory(
  db: DbExecutor,
  input: { familyId: string; categoryId: string; patch: { name?: string; deletedAt?: Date } },
) {
  const [row] = await db
    .update(expenseCategories)
    .set(input.patch)
    .where(
      and(
        eq(expenseCategories.id, input.categoryId),
        eq(expenseCategories.familyId, input.familyId),
        isNull(expenseCategories.deletedAt),
      ),
    )
    .returning();
  return row ?? null;
}

// ---------------------------------------------------------------- expenses

export type ExpenseInsert = typeof expenses.$inferInsert;
export type ExpensePatch = Partial<
  Pick<Expense, "amount" | "categoryId" | "paidBy" | "expenseDate" | "comment">
>;

export async function insertExpense(db: DbExecutor, values: ExpenseInsert): Promise<Expense> {
  const [row] = await db.insert(expenses).values(values).returning();
  if (!row) throw new Error("Expense insert returned no row");
  return row;
}

export async function findExpenseById(db: DbExecutor, expenseId: string) {
  const [row] = await db
    .select()
    .from(expenses)
    .where(and(eq(expenses.id, expenseId), isNull(expenses.deletedAt)))
    .limit(1);
  return row ?? null;
}

export async function findExpenseByKey(db: DbExecutor, familyId: string, key: string) {
  const [row] = await db
    .select()
    .from(expenses)
    .where(and(eq(expenses.familyId, familyId), eq(expenses.idempotencyKey, key)))
    .limit(1);
  return row ?? null;
}

export async function updateExpense(
  db: DbExecutor,
  input: { familyId: string; expenseId: string; version: number; patch: ExpensePatch },
) {
  const [row] = await db
    .update(expenses)
    .set({ ...input.patch, version: sql`${expenses.version} + 1` })
    .where(
      and(
        eq(expenses.id, input.expenseId),
        eq(expenses.familyId, input.familyId),
        eq(expenses.version, input.version),
        isNull(expenses.deletedAt),
      ),
    )
    .returning();
  return row ?? null;
}

export async function softDeleteExpense(db: DbExecutor, familyId: string, expenseId: string) {
  const rows = await db
    .update(expenses)
    .set({ deletedAt: sql`now()`, version: sql`${expenses.version} + 1` })
    .where(
      and(eq(expenses.id, expenseId), eq(expenses.familyId, familyId), isNull(expenses.deletedAt)),
    )
    .returning({ id: expenses.id });
  return rows.length > 0;
}

export async function listExpenses(
  db: DbExecutor,
  filter: { familyId: string; from: string; to: string; categoryId?: string; paidBy?: string },
) {
  return db
    .select({
      expense: expenses,
      categoryName: expenseCategories.name,
      payerFirstName: users.firstName,
      payerLastName: users.lastName,
      payerUsername: users.username,
    })
    .from(expenses)
    .leftJoin(expenseCategories, eq(expenseCategories.id, expenses.categoryId))
    .innerJoin(users, eq(users.id, expenses.paidBy))
    .where(
      and(
        eq(expenses.familyId, filter.familyId),
        isNull(expenses.deletedAt),
        gte(expenses.expenseDate, filter.from),
        lte(expenses.expenseDate, filter.to),
        filter.categoryId ? eq(expenses.categoryId, filter.categoryId) : undefined,
        filter.paidBy ? eq(expenses.paidBy, filter.paidBy) : undefined,
      ),
    )
    .orderBy(desc(expenses.expenseDate), desc(expenses.createdAt))
    .limit(1000);
}

// Exact totals: PostgreSQL sums NUMERIC values; results come back as strings.
export async function totalsByCategory(db: DbExecutor, familyId: string, from: string, to: string) {
  return db
    .select({
      categoryId: expenses.categoryId,
      currency: expenses.currency,
      total: sql<string>`sum(${expenses.amount})::text`,
      count: sql<number>`count(*)`.mapWith(Number),
    })
    .from(expenses)
    .where(
      and(
        eq(expenses.familyId, familyId),
        isNull(expenses.deletedAt),
        gte(expenses.expenseDate, from),
        lte(expenses.expenseDate, to),
      ),
    )
    .groupBy(expenses.categoryId, expenses.currency);
}

export async function totalsByPayer(db: DbExecutor, familyId: string, from: string, to: string) {
  return db
    .select({
      userId: expenses.paidBy,
      currency: expenses.currency,
      total: sql<string>`sum(${expenses.amount})::text`,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
    })
    .from(expenses)
    .innerJoin(users, eq(users.id, expenses.paidBy))
    .where(
      and(
        eq(expenses.familyId, familyId),
        isNull(expenses.deletedAt),
        gte(expenses.expenseDate, from),
        lte(expenses.expenseDate, to),
      ),
    )
    .groupBy(expenses.paidBy, expenses.currency, users.firstName, users.lastName, users.username);
}

export async function totalsByMonth(
  db: DbExecutor,
  familyId: string,
  currency: string,
  from: string,
  to: string,
) {
  return db
    .select({
      month: sql<string>`to_char(${expenses.expenseDate}, 'YYYY-MM')`,
      total: sql<string>`sum(${expenses.amount})::text`,
    })
    .from(expenses)
    .where(
      and(
        eq(expenses.familyId, familyId),
        eq(expenses.currency, currency),
        isNull(expenses.deletedAt),
        gte(expenses.expenseDate, from),
        lte(expenses.expenseDate, to),
      ),
    )
    .groupBy(sql`to_char(${expenses.expenseDate}, 'YYYY-MM')`);
}

// ---------------------------------------------------------------- budgets

export async function listBudgets(db: DbExecutor, familyId: string) {
  return db.select().from(budgets).where(eq(budgets.familyId, familyId));
}

export async function upsertBudget(
  db: DbExecutor,
  values: { familyId: string; categoryId: string | null; amount: string; currency: string },
) {
  await db
    .insert(budgets)
    .values(values)
    .onConflictDoUpdate({
      target: [budgets.familyId, budgets.categoryId],
      set: { amount: values.amount, currency: values.currency },
    });
}

export async function deleteBudget(db: DbExecutor, familyId: string, categoryId: string | null) {
  await db
    .delete(budgets)
    .where(
      and(
        eq(budgets.familyId, familyId),
        categoryId ? eq(budgets.categoryId, categoryId) : isNull(budgets.categoryId),
      ),
    );
}
