// Development seed: creates the family «Демо-семья» with three test members
// (generated avatars) and data for every section — shopping, catalog,
// templates, inventory, plan, finance, notes, invitations, notifications.
// Everything goes through the application services, so activity history,
// inventory movements, and notification outboxes are written as in the app.
//
// Usage:
//   npm run db:seed                      # test members only
//   npm run db:seed -- --member "Нияз"   # also add your development-login user
//
// The test members can sign in with the development login under their names
// (that login clears the generated avatar, as it does not send a photo).
// Refuses to run with APP_ENV=production. When the demo family already exists,
// only `--member` is applied; run `npm run db:reset` for a fresh copy.
import { randomUUID } from "node:crypto";

import { addMonths } from "@/lib/finance";
import { addDays, todayIn } from "@/lib/inventory";
import type { WEEKDAYS } from "@/lib/tasks";
import type { Database } from "@/server/db/client";
import { getDb } from "@/server/db/client";
import { getServerEnv } from "@/server/env";
import { runNotificationJobs } from "@/server/jobs/notifications.job";
import {
  findUserByTelegramSub,
  upsertUserFromTelegram,
} from "@/server/repositories/users.repository";
import {
  createCategory,
  createCategorySchema,
  createProduct,
  createProductSchema,
  getCategories as getProductCategories,
} from "@/server/services/catalog.service";
import { createEvent, createEventSchema } from "@/server/services/events.service";
import {
  createFamily,
  createFamilySchema,
  getMembers,
  listMyFamilies,
} from "@/server/services/families.service";
import {
  addDefaultCategories,
  budgetSchema,
  createExpense,
  createExpenseSchema,
  getCategories as getExpenseCategories,
  setBudget,
} from "@/server/services/finance.service";
import {
  consumeSchema,
  consumeStock,
  minimumSchema,
  setMinimumStock,
  stockIn,
  stockInSchema,
} from "@/server/services/inventory.service";
import {
  acceptFamilyInvitation,
  createFamilyInvitation,
  createInvitationSchema,
} from "@/server/services/invitations.service";
import { createNote, createNoteSchema } from "@/server/services/notes.service";
import { createReminder, createReminderSchema } from "@/server/services/reminders.service";
import {
  addShoppingItem,
  createItemSchema,
  createListSchema,
  createShoppingList,
  purchaseShoppingItem,
} from "@/server/services/shopping.service";
import {
  addChecklistItem,
  addComment,
  changeChecklistItem,
  changeTask,
  commentSchema,
  createChecklistItemSchema,
  createTask,
  createTaskSchema,
  getTask,
  updateChecklistItemSchema,
  updateTaskSchema,
} from "@/server/services/tasks.service";
import { createTemplateFromList, createTemplateSchema } from "@/server/services/templates.service";

const FAMILY_NAME = "Демо-семья";

type Weekday = (typeof WEEKDAYS)[number];

// A simple drawn portrait as an inline SVG (no files, no network).
function avatarSvg(background: string, hair: string, shirt: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
    `<rect width="64" height="64" fill="${background}"/>` +
    `<path d="M10 64c0-13 10-21 22-21s22 8 22 21z" fill="${shirt}"/>` +
    `<circle cx="32" cy="29" r="12" fill="#f1c9a5"/>` +
    `<path d="M19 29c0-9 6-15 13-15s13 6 13 15c-3-5-7-7-13-7s-10 2-13 7z" fill="${hair}"/>` +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const TEST_MEMBERS = [
  { key: "aliya", name: "Алия", photo: avatarSvg("#cfe3d3", "#3b2a20", "#3f6948") },
  { key: "timur", name: "Тимур", photo: avatarSvg("#d6e4f0", "#1f1a17", "#2f5d8a") },
  { key: "amina", name: "Амина", photo: avatarSvg("#f3dccb", "#6b3f22", "#c15e50") },
] as const;

type MemberKey = (typeof TEST_MEMBERS)[number]["key"];

function devSub(name: string): string {
  // Same mapping as the development login (src/app/api/v1/auth/dev-login).
  return `dev:${name.toLowerCase()}`;
}

function argValue(flag: string): string | null {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? (process.argv[index + 1] ?? null) : null;
}

// Adds a member the way the app does (invitation + acceptance). Existing
// members are skipped, so no unused invitation is left behind.
async function joinFamily(db: Database, inviterId: string, familyId: string, userId: string) {
  const members = await getMembers(db, inviterId, familyId);
  if (members.some((member) => member.userId === userId)) return;
  const { token } = await createFamilyInvitation(
    db,
    inviterId,
    familyId,
    createInvitationSchema.parse({}),
  );
  await acceptFamilyInvitation(db, userId, token);
}

async function main() {
  const env = getServerEnv();
  if (env.APP_ENV === "production") {
    throw new Error("The development seed never runs with APP_ENV=production.");
  }
  const db = getDb();

  const extraName = argValue("--member");
  const extraUser = extraName ? await findUserByTelegramSub(db, devSub(extraName)) : null;
  if (extraName && !extraUser) {
    throw new Error(
      `No development-login user named "${extraName}". Sign in once with that name, then re-run.`,
    );
  }

  const members = {} as Record<MemberKey, string>;
  for (const member of TEST_MEMBERS) {
    const user = await upsertUserFromTelegram(db, {
      telegramSub: devSub(member.name),
      firstName: member.name,
      photoUrl: member.photo,
    });
    members[member.key] = user.id;
  }
  const { aliya, timur, amina } = members;

  const existing = (await listMyFamilies(db, aliya)).find((family) => family.name === FAMILY_NAME);
  if (existing) {
    if (extraUser) await joinFamily(db, aliya, existing.id, extraUser.id);
    console.log(`"${FAMILY_NAME}" already exists; nothing else to do.`);
    return;
  }

  const family = await createFamily(db, aliya, createFamilySchema.parse({ name: FAMILY_NAME }));
  const familyId = family.id;
  await joinFamily(db, aliya, familyId, timur);
  await joinFamily(db, aliya, familyId, amina);
  if (extraUser) await joinFamily(db, aliya, familyId, extraUser.id);
  // One pending invitation for the «Семья» page.
  await createFamilyInvitation(db, aliya, familyId, createInvitationSchema.parse({}));
  const me = extraUser?.id ?? aliya;

  const today = todayIn(family.timezone);
  const day = (offset: number) => addDays(today, offset);
  const weekday = (isoDate: string): Weekday => {
    const days = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
    return days[new Date(`${isoDate}T12:00:00Z`).getUTCDay()] ?? "MO";
  };

  // ---------------------------------------------------------------- catalog
  const productCategories = new Map(
    (await getProductCategories(db, aliya, familyId)).map((c) => [c.name, c.id]),
  );
  async function productCategory(name: string): Promise<string> {
    const found = productCategories.get(name);
    if (found) return found;
    const created = await createCategory(db, aliya, familyId, createCategorySchema.parse({ name }));
    productCategories.set(name, created.id);
    return created.id;
  }
  const productSpecs = [
    ["Молоко", "Молочные продукты", "l"],
    ["Сыр", "Молочные продукты", "g"],
    ["Творог", "Молочные продукты", "pcs"],
    ["Яйца", "Молочные продукты", "pcs"],
    ["Яблоки", "Овощи и фрукты", "kg"],
    ["Бананы", "Овощи и фрукты", "kg"],
    ["Гречка", "Бакалея", "kg"],
    ["Кофе", "Бакалея", "pack"],
    ["Хлеб", "Хлеб и выпечка", "pcs"],
    ["Стиральный порошок", "Бытовая химия", "pack"],
  ] as const;
  const products = {} as Record<(typeof productSpecs)[number][0], string>;
  for (const [name, category, unit] of productSpecs) {
    const product = await createProduct(
      db,
      aliya,
      familyId,
      createProductSchema.parse({
        name,
        categoryId: await productCategory(category),
        defaultUnit: unit,
      }),
    );
    products[name] = product.id;
  }

  // ---------------------------------------------------------------- shopping
  async function list(title: string, by: string) {
    return createShoppingList(db, by, familyId, createListSchema.parse({ title }));
  }
  async function item(listId: string, by: string, fields: Record<string, unknown>) {
    const { item: created } = await addShoppingItem(
      db,
      by,
      listId,
      createItemSchema.parse(fields),
      null,
    );
    return created.id;
  }
  const groceries = await list("Продукты", aliya);
  const groceryItems: Record<string, string> = {};
  for (const [name, quantity, unit, by] of [
    ["Молоко", "2", "l", aliya],
    ["Хлеб", "1", "pcs", timur],
    ["Яйца", "10", "pcs", aliya],
    ["Сыр", "300", "g", amina],
    ["Яблоки", "1.5", "kg", aliya],
    ["Гречка", "1", "kg", aliya],
    ["Кофе", "1", "pack", me],
    ["Бананы", "1", "kg", amina],
    ["Творог", "2", "pcs", aliya],
  ] as const) {
    groceryItems[name] = await item(groceries.id, by, {
      name,
      quantity,
      unit,
      productId: products[name],
    });
  }
  await createTemplateFromList(
    db,
    aliya,
    familyId,
    createTemplateSchema.parse({ name: "Продукты на неделю", fromListId: groceries.id }),
  );
  for (const [name, by] of [
    ["Хлеб", timur],
    ["Бананы", amina],
    ["Творог", aliya],
  ] as const) {
    const itemId = groceryItems[name];
    if (!itemId) throw new Error(`Seed bug: "${name}" was not added to the list.`);
    await purchaseShoppingItem(db, by, itemId, randomUUID());
  }

  const household = await list("Хозтовары", timur);
  for (const [name, quantity, unit] of [
    ["Стиральный порошок", "1", "pack"],
    ["Губки для посуды", "1", "pack"],
    ["Мешки для мусора", "2", "pack"],
    ["Бумажные полотенца", "2", "pcs"],
  ] as const) {
    await item(household.id, timur, {
      name,
      quantity,
      unit,
      productId: name === "Стиральный порошок" ? products[name] : null,
    });
  }
  const dacha = await list("Дача", aliya);
  await item(dacha.id, aliya, { name: "Семена укропа", quantity: "2", unit: "pack" });
  await item(dacha.id, aliya, { name: "Садовые перчатки", quantity: "1", unit: "pcs" });

  // ---------------------------------------------------------------- inventory
  async function stock(by: string, fields: Record<string, unknown>) {
    return stockIn(db, by, familyId, stockInSchema.parse(fields), randomUUID());
  }
  await stock(aliya, {
    productId: products["Молоко"],
    quantity: "1",
    unit: "l",
    expiresOn: day(2),
  });
  await stock(aliya, {
    productId: products["Молоко"],
    quantity: "1",
    unit: "l",
    expiresOn: day(6),
  });
  await stock(amina, { productName: "Йогурт", quantity: "4", unit: "pcs", expiresOn: day(-1) });
  const eggs = await stock(aliya, {
    productId: products["Яйца"],
    quantity: "10",
    unit: "pcs",
    expiresOn: day(12),
  });
  await consumeStock(
    db,
    timur,
    eggs.productId,
    consumeSchema.parse({ quantity: "4" }),
    randomUUID(),
  );
  await stock(aliya, { productId: products["Сыр"], quantity: "300", unit: "g", expiresOn: day(5) });
  await stock(aliya, {
    productId: products["Творог"],
    quantity: "2",
    unit: "pcs",
    expiresOn: day(3),
  });
  await stock(timur, {
    productId: products["Яблоки"],
    quantity: "1.5",
    unit: "kg",
    expiresOn: day(9),
  });
  const buckwheat = await stock(aliya, {
    productId: products["Гречка"],
    quantity: "1",
    unit: "kg",
  });
  await setMinimumStock(
    db,
    aliya,
    buckwheat.productId,
    minimumSchema.parse({ minimumQuantity: "2" }),
  );
  await stock(me, { productName: "Рис", quantity: "900", unit: "g" });
  const coffee = await stock(me, {
    productId: products["Кофе"],
    quantity: "2",
    unit: "pack",
    expiresOn: day(120),
  });
  await setMinimumStock(db, aliya, coffee.productId, minimumSchema.parse({ minimumQuantity: "1" }));

  // ---------------------------------------------------------------- plan: tasks
  async function task(by: string, fields: Record<string, unknown>) {
    const { id } = await createTask(db, by, familyId, createTaskSchema.parse(fields), null);
    return id;
  }
  async function setStatus(by: string, taskId: string, status: "IN_PROGRESS" | "COMPLETED") {
    const { version } = await getTask(db, by, taskId);
    await changeTask(db, by, taskId, updateTaskSchema.parse({ version, status }));
  }
  await task(aliya, {
    title: "Оплатить интернет",
    priority: "HIGH",
    dueDate: today,
    dueTime: "20:00",
    assigneeIds: [aliya],
  });
  await task(aliya, {
    title: "Починить кран в ванной",
    priority: "URGENT",
    dueDate: day(-2),
    assigneeIds: [timur],
  });
  await task(aliya, {
    title: "Вынести мусор",
    dueDate: today,
    assigneeIds: [timur],
    recurrence: { freq: "DAILY" },
  });
  await task(aliya, {
    title: "Полить цветы",
    priority: "LOW",
    dueDate: day(1),
    assigneeIds: [amina],
    recurrence: { freq: "WEEKLY", byDay: [weekday(day(1)), weekday(day(4))] },
  });
  const gift = await task(aliya, {
    title: "Купить подарок бабушке Розе",
    description: "День рождения 20 декабря. Бюджет — до 5 000 ₽.",
    priority: "HIGH",
    dueDate: day(14),
    assigneeIds: extraUser ? [aliya, extraUser.id] : [aliya],
  });
  const choose = await addChecklistItem(
    db,
    aliya,
    gift,
    createChecklistItemSchema.parse({ title: "Выбрать подарок" }),
  );
  await changeChecklistItem(
    db,
    aliya,
    choose.id,
    updateChecklistItemSchema.parse({ isCompleted: true }),
  );
  for (const title of ["Заказать торт", "Подписать открытку"]) {
    await addChecklistItem(db, aliya, gift, createChecklistItemSchema.parse({ title }));
  }
  await addComment(db, timur, gift, commentSchema.parse({ body: "Может, тёплый плед?" }));
  await addComment(
    db,
    aliya,
    gift,
    commentSchema.parse({ body: "Хорошая идея, посмотрю в выходные." }),
  );
  const dentist = await task(aliya, {
    title: "Записать Амину к стоматологу",
    dueDate: day(2),
    dueTime: "10:00",
    assigneeIds: [aliya],
  });
  await setStatus(aliya, dentist, "IN_PROGRESS");
  await task(timur, { title: "Разобрать балкон", priority: "LOW" });
  await task(aliya, {
    title: "Подготовить документы для загранпаспорта",
    visibility: "PRIVATE",
    dueDate: day(10),
  });
  const library = await task(amina, {
    title: "Сдать книги в библиотеку",
    dueDate: day(-1),
    assigneeIds: [amina],
  });
  await setStatus(amina, library, "COMPLETED");
  if (extraUser) {
    await task(aliya, {
      title: "Забрать посылку на почте",
      dueDate: day(1),
      assigneeIds: [extraUser.id],
    });
  }

  // ---------------------------------------------------------------- plan: events
  async function event(by: string, fields: Record<string, unknown>) {
    await createEvent(db, by, familyId, createEventSchema.parse(fields));
  }
  await event(aliya, {
    title: "Родительское собрание",
    startDate: day(1),
    startTime: "19:00",
    endTime: "20:00",
    participantIds: [aliya],
    reminders: [60],
  });
  await event(aliya, {
    title: "Ужин у бабушки Розы",
    startDate: day(3),
    startTime: "18:00",
    participantIds: [aliya, timur, amina],
  });
  await event(aliya, {
    title: "Бассейн",
    startDate: day(2),
    startTime: "17:30",
    endTime: "18:30",
    participantIds: [amina],
    recurrence: { freq: "WEEKLY" },
  });
  await event(timur, {
    title: "Отпуск на море",
    allDay: true,
    startDate: day(20),
    endDate: day(27),
  });
  for (const [title, startDate] of [
    ["Тимур", "2012-12-10"],
    ["Амина", "2018-03-15"],
    ["Бабушка Роза", "1956-12-20"],
  ] as const) {
    await event(aliya, { title, kind: "BIRTHDAY", startDate, showAge: true, reminders: [0] });
  }

  // ---------------------------------------------------------------- plan: reminders
  await createReminder(
    db,
    aliya,
    familyId,
    createReminderSchema.parse({
      title: "Передать показания счётчиков",
      date: day(2),
      time: "10:00",
    }),
  );
  await createReminder(
    db,
    timur,
    familyId,
    createReminderSchema.parse({
      title: "Позвонить в управляющую компанию",
      date: day(1),
      time: "18:30",
    }),
  );

  // ---------------------------------------------------------------- finance
  await addDefaultCategories(db, aliya, familyId);
  const expenseCategories = new Map(
    (await getExpenseCategories(db, aliya, familyId)).map((c) => [c.name, c.id]),
  );
  const category = (name: string) => expenseCategories.get(name) ?? null;
  const thisMonth = today.slice(0, 7);
  const todayDay = Number(today.slice(8, 10));
  const payers = { aliya, timur, me };
  // [category, amount, day of month, payer, comment]
  const monthlyExpenses: Array<[string, string, number, keyof typeof payers, string | null]> = [
    ["Продукты", "4870.50", 1, "aliya", "Пятёрочка"],
    ["Транспорт", "1500", 1, "me", "Пополнил «Тройку»"],
    ["Дом", "6200", 2, "aliya", "Квартплата"],
    ["Продукты", "2310", 3, "timur", null],
    ["Дети", "2800", 3, "aliya", "Кружок рисования"],
    ["Здоровье", "1290", 5, "me", "Аптека"],
    ["Продукты", "3650.90", 8, "aliya", null],
    ["Развлечения", "2400", 10, "me", "Кино всей семьёй"],
    ["Одежда", "5990", 12, "aliya", "Зимние ботинки Амине"],
    ["Продукты", "5120", 15, "timur", "Закупка на неделю"],
    ["Транспорт", "2100", 18, "me", "Бензин"],
    ["Дом", "850", 21, "aliya", "Лампочки и батарейки"],
    ["Прочее", "700", 24, "timur", null],
    ["Продукты", "4380", 27, "aliya", null],
  ];
  for (const monthOffset of [-2, -1, 0]) {
    const month = addMonths(thisMonth, monthOffset);
    for (const [name, amount, dayOfMonth, payer, comment] of monthlyExpenses) {
      if (monthOffset === 0 && dayOfMonth > todayDay) continue;
      // Earlier months vary a little so the trend chart is not flat.
      const value =
        monthOffset === 0 ? amount : String(Math.round(Number(amount) * (1 + monthOffset * 0.07)));
      await createExpense(
        db,
        payers[payer],
        familyId,
        createExpenseSchema.parse({
          amount: value,
          categoryId: category(name),
          paidBy: payers[payer],
          expenseDate: `${month}-${String(dayOfMonth).padStart(2, "0")}`,
          comment,
        }),
        null,
      );
    }
  }
  for (const [name, amount] of [
    [null, "120000"],
    ["Продукты", "40000"],
    ["Транспорт", "8000"],
    ["Развлечения", "6000"],
  ] as const) {
    await setBudget(
      db,
      aliya,
      familyId,
      budgetSchema.parse({ categoryId: name ? category(name) : null, amount }),
    );
  }

  // ---------------------------------------------------------------- notes
  const notes: Array<[string, Record<string, unknown>]> = [
    [
      aliya,
      {
        title: "Wi-Fi дома",
        content: "Сеть: Demo_Home_5G\nПароль написан на наклейке под роутером.",
        isPinned: true,
        tags: ["дом"],
      },
    ],
    [
      aliya,
      {
        title: "Рецепт блинов",
        content:
          "Молоко — 500 мл\nЯйца — 2 шт\nМука — 200 г\nСахар — 1 ст. л.\nСоль — щепотка\nМасло — 2 ст. л.",
        tags: ["рецепты"],
      },
    ],
    [
      timur,
      {
        title: "Размеры одежды и обуви",
        content: "Тимур: рост 164, обувь 41\nАмина: рост 128, обувь 31",
        tags: ["дети"],
      },
    ],
    [
      me,
      {
        title: "Что взять на дачу",
        content: "Удлинитель\nСекатор\nСемена\nТёплые вещи",
        tags: ["дача"],
      },
    ],
    [
      aliya,
      {
        title: "Идеи подарков на Новый год",
        content: "Тимуру — наушники, Амине — набор для рисования.",
        visibility: "PRIVATE",
        tags: ["подарки"],
      },
    ],
  ];
  for (const [by, fields] of notes) {
    await createNote(db, by, familyId, createNoteSchema.parse(fields));
  }

  // ---------------------------------------------------------------- notifications
  // One worker pass turns the outbox (assignments, due reminders) into
  // in-app notifications, as the background worker would.
  await runNotificationJobs(db);

  console.log(
    `Created "${FAMILY_NAME}" with ${TEST_MEMBERS.map((m) => m.name).join(", ")}` +
      (extraUser ? ` and ${extraName}` : "") +
      `. Switch to it with the family switcher.`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
