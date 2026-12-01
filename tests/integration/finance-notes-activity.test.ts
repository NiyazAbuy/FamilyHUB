import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { AppError } from "@/lib/errors/app-error";
import { activityLogs, expenses } from "@/server/db/schema";
import { getActivity } from "@/server/services/activity.service";
import { createFamily } from "@/server/services/families.service";
import {
  addCategory,
  addDefaultCategories,
  changeExpense,
  createExpense,
  createExpenseSchema,
  getCategories,
  getFinanceSummary,
  removeExpense,
  setBudget,
} from "@/server/services/finance.service";
import {
  acceptFamilyInvitation,
  createFamilyInvitation,
} from "@/server/services/invitations.service";
import {
  changeNote,
  createNote,
  getNote,
  getNotes,
  removeNote,
} from "@/server/services/notes.service";
import {
  addShoppingItem,
  createShoppingList,
  purchaseShoppingItem,
} from "@/server/services/shopping.service";
import { createTask } from "@/server/services/tasks.service";

import { createTestUser, setupTestDatabase } from "./setup-db";

const { db, appClient } = setupTestDatabase();

async function expectAppError(promise: Promise<unknown>, code: string, reason?: string) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (reason) expect((error as AppError).details?.[0]).toMatchObject({ reason });
}

async function setup() {
  const anna = await createTestUser(db, "anna");
  const family = await createFamily(db, anna.id, {
    name: "Семья",
    timezone: "Europe/Moscow",
    defaultCurrency: "RUB",
  });
  const invite = await createFamilyInvitation(db, anna.id, family.id, { expiresInHours: 72 });
  const bob = await createTestUser(db, "bob");
  await acceptFamilyInvitation(db, bob.id, invite.token);
  return { anna, bob, family };
}

describe("finance", () => {
  it("adds expenses manually and never from purchases", async () => {
    const { anna, family } = await setup();
    const list = await createShoppingList(db, anna.id, family.id, { title: "Продукты" });
    const { item } = await addShoppingItem(
      db,
      anna.id,
      list.id,
      { name: "Хлеб", quantity: "1", note: null },
      null,
    );
    await purchaseShoppingItem(db, anna.id, item.id, "purchase-key-0001");
    expect(await db.select().from(expenses)).toEqual([]);

    // The API schema accepts Russian input: spaces and a decimal comma.
    const first = await createExpense(
      db,
      anna.id,
      family.id,
      createExpenseSchema.parse({ amount: "1 250,50", expenseDate: "2030-05-10" }),
      "expense-key-0001",
    );
    const again = await createExpense(
      db,
      anna.id,
      family.id,
      { amount: "1250.5", expenseDate: "2030-05-10" },
      "expense-key-0001",
    );
    expect(again).toEqual({ id: first.id, created: false });
    const [row] = await db.select().from(expenses);
    expect(row).toMatchObject({ amount: "1250.50", currency: "RUB" });
  });

  it("computes exact totals by month, category, payer and budget", async () => {
    const { anna, bob, family } = await setup();
    await addDefaultCategories(db, anna.id, family.id);
    await addDefaultCategories(db, anna.id, family.id);
    const categories = await getCategories(db, anna.id, family.id);
    expect(categories).toHaveLength(8);
    const food = categories.find((c) => c.name === "Продукты")?.id ?? "";
    const home = categories.find((c) => c.name === "Дом")?.id ?? "";

    const add = (amount: string, date: string, categoryId: string | null, paidBy = anna.id) =>
      createExpense(
        db,
        anna.id,
        family.id,
        { amount, expenseDate: date, categoryId, paidBy },
        null,
      );
    await add("0.10", "2030-05-01", food);
    await add("0.20", "2030-05-31", food, bob.id);
    await add("1000", "2030-05-15", home);
    await add("5", "2030-04-30", food); // previous month
    await add("7", "2030-06-01", food); // next month

    await setBudget(db, anna.id, family.id, { categoryId: food, amount: "0.60" });
    await setBudget(db, anna.id, family.id, { categoryId: null, amount: "2000" });

    const summary = await getFinanceSummary(db, anna.id, family.id, { month: "2030-05" });
    expect(summary.total).toBe("1000.3");
    expect(summary.overallBudget).toBe("2000");
    expect(summary.byCategory.map((c) => [c.name, c.total, c.budget, c.percentOfBudget])).toEqual([
      ["Дом", "1000", null, null],
      ["Продукты", "0.3", "0.6", 50],
    ]);
    expect(summary.byPayer.map((p) => p.total).sort()).toEqual(["0.2", "1000.1"]);
    expect(summary.trend.map((t) => [t.month, t.total])).toEqual([
      ["2029-12", "0"],
      ["2030-01", "0"],
      ["2030-02", "0"],
      ["2030-03", "0"],
      ["2030-04", "5"],
      ["2030-05", "1000.3"],
    ]);
    expect(summary.expenses).toHaveLength(3);

    const filtered = await getFinanceSummary(db, anna.id, family.id, {
      month: "2030-05",
      categoryId: food,
    });
    expect(filtered.expenses).toHaveLength(2);
    expect(filtered.total).toBe("1000.3");
  });

  it("checks versions, categories, payers and family access", async () => {
    const { anna, family } = await setup();
    const { id } = await createExpense(
      db,
      anna.id,
      family.id,
      { amount: "100", expenseDate: "2030-01-01" },
      null,
    );
    await changeExpense(db, anna.id, id, { amount: "120", expenseDate: "2030-01-02", version: 1 });
    await expectAppError(
      changeExpense(db, anna.id, id, { amount: "130", expenseDate: "2030-01-02", version: 1 }),
      "CONFLICT",
    );
    await expectAppError(
      addCategory(db, anna.id, family.id, { name: "Еда" }).then(() =>
        addCategory(db, anna.id, family.id, { name: "еда" }),
      ),
      "UNPROCESSABLE",
      "DUPLICATE_NAME",
    );

    const mallory = await createTestUser(db, "mallory");
    const other = await createFamily(db, mallory.id, {
      name: "Чужие",
      timezone: "UTC",
      defaultCurrency: "EUR",
    });
    const foreign = await addCategory(db, mallory.id, other.id, { name: "Чужое" });
    await expectAppError(
      createExpense(
        db,
        anna.id,
        family.id,
        { amount: "1", expenseDate: "2030-01-01", categoryId: foreign.id },
        null,
      ),
      "UNPROCESSABLE",
      "CATEGORY_NOT_FOUND",
    );
    await expectAppError(
      createExpense(
        db,
        anna.id,
        family.id,
        { amount: "1", expenseDate: "2030-01-01", paidBy: mallory.id },
        null,
      ),
      "UNPROCESSABLE",
      "PAYER_NOT_MEMBER",
    );
    await expectAppError(removeExpense(db, mallory.id, id), "NOT_FOUND");
    await expectAppError(getFinanceSummary(db, mallory.id, family.id, {}), "NOT_FOUND");
  });
});

describe("notes", () => {
  it("keeps private notes invisible to other members, also in search", async () => {
    const { anna, bob, family } = await setup();
    const { id: privateId } = await createNote(db, anna.id, family.id, {
      title: "Подарок Борису",
      content: "Секретный план",
      visibility: "PRIVATE",
      isPinned: false,
      tags: ["подарки"],
    });
    const { id: familyId } = await createNote(db, anna.id, family.id, {
      title: "Пароль от Wi-Fi",
      content: "Висит на холодильнике",
      visibility: "FAMILY",
      isPinned: true,
      tags: ["Дом", "дом", "#быт"],
    });

    await expectAppError(getNote(db, bob.id, privateId), "NOT_FOUND");
    await expectAppError(
      changeNote(db, bob.id, privateId, { version: 1, title: "x" }),
      "NOT_FOUND",
    );
    await expectAppError(removeNote(db, bob.id, privateId), "NOT_FOUND");
    for (const query of ["Секрет", "подарки", "Борису"]) {
      expect((await getNotes(db, bob.id, family.id, { view: "all", query })).notes).toEqual([]);
    }
    const bobView = await getNotes(db, bob.id, family.id, { view: "all" });
    expect(bobView.notes.map((n) => n.id)).toEqual([familyId]);
    expect(bobView.tags).toEqual(["быт", "дом"]);

    const annaView = await getNotes(db, anna.id, family.id, { view: "all", tag: "подарки" });
    expect(annaView.notes.map((n) => n.id)).toEqual([privateId]);
    expect((await getNote(db, anna.id, familyId)).tags).toEqual(["быт", "Дом"]);

    // Any member edits a family note; only the owner may make it private.
    await changeNote(db, bob.id, familyId, { version: 1, content: "Висит в прихожей" });
    await expectAppError(
      changeNote(db, bob.id, familyId, { version: 2, visibility: "PRIVATE" }),
      "UNPROCESSABLE",
      "ONLY_OWNER_CAN_CHANGE_VISIBILITY",
    );
    await expectAppError(changeNote(db, anna.id, familyId, { version: 1, title: "x" }), "CONFLICT");
  });
});

describe("activity history", () => {
  it("records shared actions without private records or note contents", async () => {
    const { anna, bob, family } = await setup();
    await createTask(
      db,
      anna.id,
      family.id,
      {
        title: "Общая",
        visibility: "FAMILY",
        priority: "MEDIUM",
        assigneeIds: [bob.id],
        remind: true,
      },
      null,
    );
    await createTask(
      db,
      anna.id,
      family.id,
      {
        title: "Личная тайна",
        visibility: "PRIVATE",
        priority: "MEDIUM",
        assigneeIds: [],
        remind: true,
      },
      null,
    );
    await createNote(db, anna.id, family.id, {
      title: "Личная заметка",
      content: "секрет",
      visibility: "PRIVATE",
      isPinned: false,
      tags: [],
    });
    await createNote(db, anna.id, family.id, {
      title: "Семейная",
      content: "содержимое не логируется",
      visibility: "FAMILY",
      isPinned: false,
      tags: [],
    });
    await createExpense(db, bob.id, family.id, { amount: "99.9", expenseDate: "2030-01-01" }, null);

    const { entries } = await getActivity(db, anna.id, family.id, { limit: 50 });
    expect(entries.map((e) => e.action)).toEqual([
      "expense.created",
      "note.created",
      "task.created",
      "family.member_joined",
    ]);
    const serialized = JSON.stringify(entries);
    expect(serialized).not.toContain("Личная");
    expect(serialized).not.toContain("секрет");
    expect(serialized).not.toContain("содержимое");
    expect(entries[0]).toMatchObject({
      actorId: bob.id,
      metadata: { amount: "99.9", currency: "RUB" },
    });

    const tasksOnly = await getActivity(db, anna.id, family.id, { section: "tasks", limit: 50 });
    expect(tasksOnly.entries.map((e) => e.action)).toEqual(["task.created"]);
    const page = await getActivity(db, anna.id, family.id, { limit: 2 });
    expect(page.entries).toHaveLength(2);
    const next = await getActivity(db, anna.id, family.id, {
      limit: 2,
      cursor: page.nextCursor ?? undefined,
    });
    expect(next.entries.map((e) => e.action)).toEqual(["task.created", "family.member_joined"]);

    const mallory = await createTestUser(db, "mallory");
    await expectAppError(getActivity(db, mallory.id, family.id, { limit: 50 }), "NOT_FOUND");
  });

  it("cannot be changed or deleted by the application role", async () => {
    const { family } = await setup();
    await expect(appClient`UPDATE activity_logs SET action = 'x'`).rejects.toThrow(
      /permission denied/,
    );
    await expect(appClient`DELETE FROM activity_logs`).rejects.toThrow(/permission denied/);
    await expect(appClient`TRUNCATE activity_logs`).rejects.toThrow(/permission denied/);
    const [count] = await db
      .select({ total: sql<number>`count(*)`.mapWith(Number) })
      .from(activityLogs);
    expect(count?.total).toBeGreaterThan(0);
    expect(family.id).toBeTruthy();
  });
});
