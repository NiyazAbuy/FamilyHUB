import { sql } from "drizzle-orm";
import {
  char,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { createdAt, primaryId, timestamptz, updatedAt } from "./columns";
import { families } from "./families";
import { users } from "./users";

const familyRef = () =>
  uuid("family_id")
    .notNull()
    .references(() => families.id, { onDelete: "restrict" });

const money = (name: string) => numeric(name, { precision: 14, scale: 2 });

export const expenseCategories = pgTable(
  "expense_categories",
  {
    id: primaryId(),
    familyId: familyRef(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamptz("deleted_at"),
  },
  (t) => [
    unique("expense_categories_family_id_id_unique").on(t.familyId, t.id),
    uniqueIndex("expense_categories_family_name_active_unique")
      .on(t.familyId, sql`lower(${t.name})`)
      .where(sql`${t.deletedAt} IS NULL`),
    check("expense_categories_name_valid", sql`btrim(${t.name}) <> '' AND length(${t.name}) <= 60`),
  ],
);

// Expenses are entered manually only; purchases never create them.
export const expenses = pgTable(
  "expenses",
  {
    id: primaryId(),
    familyId: familyRef(),
    amount: money("amount").notNull(),
    currency: char("currency", { length: 3 }).notNull(),
    categoryId: uuid("category_id"),
    paidBy: uuid("paid_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    expenseDate: date("expense_date", { mode: "string" }).notNull(),
    comment: text("comment"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    // Optional client key: a retried create returns the same expense.
    idempotencyKey: text("idempotency_key"),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamptz("deleted_at"),
  },
  (t) => [
    unique("expenses_family_id_id_unique").on(t.familyId, t.id),
    unique("expenses_family_idempotency_unique").on(t.familyId, t.idempotencyKey),
    foreignKey({
      name: "expenses_category_fk",
      columns: [t.familyId, t.categoryId],
      foreignColumns: [expenseCategories.familyId, expenseCategories.id],
    }).onDelete("restrict"),
    index("expenses_family_date_idx").on(t.familyId, t.expenseDate.desc()),
    index("expenses_family_category_date_idx").on(t.familyId, t.categoryId, t.expenseDate),
    check("expenses_amount_positive", sql`${t.amount} > 0`),
    check("expenses_currency_format", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check("expenses_comment_length", sql`${t.comment} IS NULL OR length(${t.comment}) <= 1000`),
    check("expenses_version_positive", sql`${t.version} > 0`),
  ],
);

// A monthly limit: one overall budget (category NULL) and one per category.
export const budgets = pgTable(
  "budgets",
  {
    id: primaryId(),
    familyId: familyRef(),
    categoryId: uuid("category_id"),
    amount: money("amount").notNull(),
    currency: char("currency", { length: 3 }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("budgets_family_category_unique").on(t.familyId, t.categoryId).nullsNotDistinct(),
    foreignKey({
      name: "budgets_category_fk",
      columns: [t.familyId, t.categoryId],
      foreignColumns: [expenseCategories.familyId, expenseCategories.id],
    }).onDelete("cascade"),
    check("budgets_amount_positive", sql`${t.amount} > 0`),
    check("budgets_currency_format", sql`${t.currency} ~ '^[A-Z]{3}$'`),
  ],
);

export type ExpenseCategory = typeof expenseCategories.$inferSelect;
export type Expense = typeof expenses.$inferSelect;
export type Budget = typeof budgets.$inferSelect;
