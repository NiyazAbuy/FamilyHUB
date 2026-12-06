import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
} from "@playwright/test";

import { originHeaders } from "./helpers";

// Access-control audit (Phase 11): every API route handler is called
// anonymously and by a member of another family with real record IDs of a
// victim family. The route list is read from the file system, so a new route
// is audited automatically.

type Route = { pattern: string; methods: string[] };

const API_ROOT = path.join("src", "app", "api");
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];

function listRoutes(dir = API_ROOT): Route[] {
  const routes: Route[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      routes.push(...listRoutes(full));
    } else if (entry === "route.ts") {
      const source = readFileSync(full, "utf8");
      const methods = METHODS.filter((method) =>
        new RegExp(`export const ${method}\\b`).test(source),
      );
      const pattern = `/${path.relative(path.join("src", "app"), dir).split(path.sep).join("/")}`;
      routes.push({ pattern, methods });
    }
  }
  return routes;
}

// Routes that are public by design or authenticate the caller another way.
const PUBLIC = new Set([
  "/api/v1/health",
  "/api/v1/auth/telegram",
  "/api/v1/auth/telegram/callback",
  "/api/v1/auth/dev-login",
  "/api/v1/webhooks/telegram",
  // Signing out without a session is a harmless no-op.
  "/api/v1/auth/logout",
]);

// Routes about the caller's own account (no other family's IDs involved).
const SELF_SCOPED = [
  "/api/v1/auth/",
  "/api/v1/me/",
  "/api/v1/families",
  "/api/v1/invitations/accept",
];

// GET routes whose query string is required (validated before membership).
const REQUIRED_QUERY: Record<string, string> = {
  "/api/v1/families/[familyId]/calendar-events": "?from=2030-01-01&to=2030-01-31",
  "/api/v1/families/[familyId]/shopping-suggestions": "?query=x",
};

const RANDOM_ID = "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f";

async function signIn(baseURL: string, name: string): Promise<APIRequestContext> {
  const context = await playwrightRequest.newContext({
    baseURL,
    extraHTTPHeaders: originHeaders(baseURL),
  });
  const response = await context.post("/api/v1/auth/dev-login", { data: { name } });
  expect(response.ok()).toBe(true);
  return context;
}

async function created(response: import("@playwright/test").APIResponse): Promise<string> {
  expect(response.ok(), `${response.url()} → ${response.status()}`).toBe(true);
  const body = (await response.json()) as { data: Record<string, unknown> };
  const data = body.data;
  for (const key of ["id", "lotId", "itemId"]) {
    if (typeof data[key] === "string") return data[key] as string;
  }
  for (const value of Object.values(data)) {
    if (value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string") {
      return (value as { id: string }).id;
    }
  }
  throw new Error(`no id in ${JSON.stringify(body)}`);
}

test.describe("access-control audit", () => {
  // API-only checks: one browser project is enough.
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium");
  });

  test("every API route rejects anonymous callers", async ({ baseURL }) => {
    const anonymous = await playwrightRequest.newContext({
      baseURL,
      extraHTTPHeaders: originHeaders(baseURL),
    });
    const routes = listRoutes();
    expect(routes.length).toBeGreaterThan(60);

    const failures: string[] = [];
    for (const route of routes) {
      if (PUBLIC.has(route.pattern)) continue;
      const url = route.pattern.replace(/\[[^\]]+\]/g, RANDOM_ID);
      for (const method of route.methods) {
        const response = await anonymous.fetch(url, {
          method,
          data: method === "GET" || method === "DELETE" ? undefined : {},
          maxRedirects: 0,
        });
        // Body validation may run before authentication; both reveal nothing.
        const allowed = method === "GET" || method === "DELETE" ? [401] : [400, 401];
        if (!allowed.includes(response.status())) {
          failures.push(`${method} ${route.pattern} → ${response.status()}`);
        }
      }
    }
    expect(failures).toEqual([]);
    await anonymous.dispose();
  });

  test("a member of another family cannot reach the family's records", async ({
    baseURL,
  }, testInfo) => {
    test.setTimeout(120_000);
    const suffix = `${testInfo.workerIndex}${Math.random().toString(36).slice(2, 8)}`;
    const owner = await signIn(baseURL!, `Владелец ${suffix}`);
    const intruder = await signIn(baseURL!, `Чужой ${suffix}`);

    const familyId = await created(
      await owner.post("/api/v1/families", { data: { name: "Семья" } }),
    );
    await intruder.post("/api/v1/families", { data: { name: "Другая семья" } });
    const family = `/api/v1/families/${familyId}`;

    // One record of every kind in the victim family.
    const listId = await created(
      await owner.post(`${family}/shopping-lists`, { data: { title: "Список" } }),
    );
    const shoppingItemId = await created(
      await owner.post(`/api/v1/shopping-lists/${listId}/items`, { data: { name: "Хлеб" } }),
    );
    const templateId = await created(
      await owner.post(`${family}/shopping-templates`, {
        data: { name: "Шаблон", fromListId: listId },
      }),
    );
    const productCategoryId = await created(
      await owner.post(`${family}/product-categories`, { data: { name: "Бакалея" } }),
    );
    const productId = await created(
      await owner.post(`${family}/products`, { data: { name: "Рис" } }),
    );
    const stockIn = await owner.post(`${family}/inventory/stock-in`, {
      data: { productId, quantity: "2" },
      headers: { "Idempotency-Key": crypto.randomUUID() },
    });
    expect(stockIn.ok()).toBe(true);
    const productBody = (await (
      await owner.get(`/api/v1/inventory/products/${productId}`)
    ).json()) as {
      data: { lots: Array<{ id: string }> };
    };
    const lotId = productBody.data.lots[0]!.id;
    const taskId = await created(
      await owner.post(`${family}/tasks`, { data: { title: "Задача" } }),
    );
    const commentId = await created(
      await owner.post(`/api/v1/tasks/${taskId}/comments`, { data: { body: "Комментарий" } }),
    );
    const checklistItemId = await created(
      await owner.post(`/api/v1/tasks/${taskId}/checklist`, { data: { title: "Пункт" } }),
    );
    const eventId = await created(
      await owner.post(`${family}/calendar-events`, {
        data: { title: "Событие", startDate: "2030-01-10", allDay: true },
      }),
    );
    const reminderId = await created(
      await owner.post(`${family}/reminders`, {
        data: { title: "Напоминание", date: "2030-01-10", time: "10:00" },
      }),
    );
    const expenseCategoryId = await created(
      await owner.post(`${family}/expense-categories`, { data: { name: "Продукты" } }),
    );
    const expenseId = await created(
      await owner.post(`${family}/expenses`, {
        data: { amount: "100", expenseDate: "2030-01-10", categoryId: expenseCategoryId },
      }),
    );
    const noteId = await created(
      await owner.post(`${family}/notes`, {
        data: {
          title: "Заметка",
          content: "Текст",
          tags: [],
          visibility: "FAMILY",
          isPinned: false,
        },
      }),
    );
    const invitationId = await created(await owner.post(`${family}/invitations`, { data: {} }));
    const membersBody = (await (await owner.get(`${family}/members`)).json()) as {
      data: Array<{ userId: string }>;
    };
    const userId = membersBody.data[0]!.userId;
    const wishlistId = await created(
      await owner.post(`${family}/wishlists/members/${userId}`, { data: {} }),
    );
    const wishId = await created(
      await owner.post(`/api/v1/wishlists/${wishlistId}/items`, { data: { title: "Желание" } }),
    );

    const ids: Record<string, string> = {
      familyId,
      listId,
      templateId,
      productId,
      lotId,
      taskId,
      commentId,
      eventId,
      reminderId,
      expenseId,
      noteId,
      invitationId,
      userId,
      wishlistId,
      // A valid barcode: the lookup must still refuse other families.
      code: "4601234567890",
    };
    const resolve = (pattern: string) =>
      pattern.replace(/\[([^\]]+)\]/g, (_match, name: string) => {
        if (name === "itemId") {
          if (pattern.includes("wishlist-items")) return wishId;
          return pattern.includes("task-checklist-items") ? checklistItemId : shoppingItemId;
        }
        if (name === "categoryId") {
          return pattern.includes("expense-categories") ? expenseCategoryId : productCategoryId;
        }
        const id = ids[name];
        if (!id) throw new Error(`no fixture for [${name}] in ${pattern}`);
        return id;
      });

    // What the owner sees before the attempts. Requests run one by one and a
    // dropped keep-alive connection (ECONNRESET under load) is retried once.
    const ownerGet = async (url: string) => {
      try {
        return await owner.get(url);
      } catch {
        return owner.get(url);
      }
    };
    const snapshot = async () => {
      const parts: string[] = [];
      for (const url of [
        `${family}/shopping-lists`,
        `/api/v1/shopping-lists/${listId}`,
        `${family}/tasks`,
        `/api/v1/tasks/${taskId}`,
        `${family}/notes`,
        `${family}/finance?month=2030-01`,
        `${family}/inventory`,
        `${family}/members`,
        `/api/v1/events/${eventId}`,
        `${family}/wishlists`,
        `/api/v1/wishlists/${wishlistId}`,
      ]) {
        const body = (await (await ownerGet(url)).json()) as unknown;
        parts.push(JSON.stringify(body).replace(/"(today|now|generatedAt)":"[^"]*"/g, ""));
      }
      return parts.join("|");
    };
    const before = await snapshot();

    const failures: string[] = [];
    for (const route of listRoutes()) {
      if (PUBLIC.has(route.pattern)) continue;
      if (
        SELF_SCOPED.some((prefix) => route.pattern === prefix || route.pattern.startsWith(prefix))
      ) {
        if (!route.pattern.startsWith("/api/v1/families/")) continue;
      }
      const url = resolve(route.pattern) + (REQUIRED_QUERY[route.pattern] ?? "");
      for (const method of route.methods) {
        const attempt = () =>
          intruder.fetch(url, {
            method,
            data: method === "GET" || method === "DELETE" ? undefined : { name: "x", title: "x" },
            maxRedirects: 0,
          });
        // A dropped keep-alive connection (ECONNRESET under load) is retried once.
        const response = await attempt().catch(() => attempt());
        // GET must not leak; writes may fail validation first, but never succeed.
        const allowed = method === "GET" || method === "DELETE" ? [403, 404] : [400, 403, 404];
        if (!allowed.includes(response.status())) {
          failures.push(`${method} ${route.pattern} → ${response.status()}`);
        }
      }
    }

    // Switching the active family to someone else's is refused too.
    const switchResponse = await intruder.put("/api/v1/session/active-family", {
      data: { familyId },
    });
    if (![403, 404].includes(switchResponse.status())) {
      failures.push(`PUT /api/v1/session/active-family → ${switchResponse.status()}`);
    }
    // The family's realtime stream is refused.
    const stream = await intruder.get(`${family}/events`);
    if (![403, 404].includes(stream.status())) {
      failures.push(`SSE ${family}/events → ${stream.status()}`);
    }

    expect(failures).toEqual([]);
    expect(await snapshot()).toBe(before);

    await owner.dispose();
    await intruder.dispose();
  });
});
