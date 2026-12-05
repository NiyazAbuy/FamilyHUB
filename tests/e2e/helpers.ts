import { execFileSync } from "node:child_process";

import {
  expect,
  type APIRequestContext,
  type Browser,
  type Page,
  type TestInfo,
} from "@playwright/test";

import ru from "../../messages/ru.json";

import { E2E_SERVER_ENV } from "./server-env";

// Unique per test, project, and run, so tests never share users or families.
export function uniqueName(testInfo: TestInfo, label: string): string {
  const project = testInfo.project.name === "mobile-320" ? "m" : "d";
  const random = Math.random().toString(36).slice(2, 8);
  return `${label} ${project}${testInfo.workerIndex}${random}`;
}

export async function devLogin(page: Page, name: string, path = "/login") {
  await page.goto(path);
  await page.getByLabel(ru.Login.devNameLabel).fill(name);
  await page.getByRole("button", { name: ru.Login.devSubmit }).click();
}

export async function createFamilyViaUi(page: Page, familyName: string) {
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel(ru.Onboarding.nameLabel).fill(familyName);
  await page.getByRole("button", { name: ru.Onboarding.submit }).click();
  await expect(page).toHaveURL(/\/family$/);
  await expect(page.getByRole("heading", { name: ru.Family.membersTitle })).toBeVisible();
}

export async function createInvitationLink(page: Page): Promise<string> {
  await page.getByRole("button", { name: ru.Family.createInvitation }).click();
  const field = page.getByLabel(ru.Family.invitationLinkLabel);
  await expect(field).toHaveValue(/\/invite\//);
  return field.inputValue();
}

// API calls made outside the browser must send the Origin header (CSRF check).
export function originHeaders(baseURL: string | undefined) {
  return { origin: new URL(baseURL ?? "http://localhost:3100").origin };
}

export async function familyIdOf(request: APIRequestContext): Promise<string> {
  const response = await request.get("/api/v1/families");
  expect(response.ok()).toBe(true);
  const body = await response.json();
  return body.data[0].id as string;
}

// Anna's new family with Bob as a second member, in separate browser contexts.
export async function familyOfTwo(browser: Browser, testInfo: TestInfo) {
  const anna = await (await browser.newContext()).newPage();
  const annaName = uniqueName(testInfo, "Анна");
  await devLogin(anna, annaName);
  await createFamilyViaUi(anna, uniqueName(testInfo, "Семья"));
  const link = await createInvitationLink(anna);

  const bob = await (await browser.newContext()).newPage();
  const bobName = uniqueName(testInfo, "Борис");
  await bob.goto(link);
  await bob.getByRole("link", { name: ru.Invite.login }).click();
  await bob.getByLabel(ru.Login.devNameLabel).fill(bobName);
  await bob.getByRole("button", { name: ru.Login.devSubmit }).click();
  await bob.getByRole("button", { name: ru.Invite.accept }).click();
  await expect(bob.getByText(ru.Invite.acceptedTitle)).toBeVisible();
  return { anna, annaName, bob, bobName };
}

// One worker pass (reminders and the notification outbox) against the same
// database as the E2E server.
export function runWorkerOnce() {
  execFileSync(
    process.execPath,
    [
      "node_modules/tsx/dist/cli.mjs",
      "--conditions=react-server",
      "--env-file-if-exists=.env.local",
      "src/worker/index.ts",
      "--once",
    ],
    // .env.local supplies DATABASE_URL locally (CI sets it); the rest matches
    // the E2E server, which CI cannot read from a file.
    { stdio: "pipe", timeout: 60_000, env: { ...process.env, ...E2E_SERVER_ENV } },
  );
}

type QuickAddKind = keyof typeof ru.QuickAdd.kinds;

// Opens the «＋» sheet (the round button on phones, «Добавить» in the
// sidebar on wider screens) and picks what to add.
export async function openQuickAdd(page: Page, kind: QuickAddKind) {
  await page
    .getByRole("button", { name: ru.Nav.add, exact: true })
    .locator("visible=true")
    .first()
    .click();
  const sheet = page.getByRole("dialog", { name: ru.QuickAdd.title });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("radio", { name: ru.QuickAdd.kinds[kind] }).click();
  return sheet;
}

// The full task form, opened through «＋» → «Задача» → «Все поля».
export async function openTaskForm(page: Page) {
  const sheet = await openQuickAdd(page, "task");
  await sheet.getByRole("button", { name: ru.QuickAdd.allFields }).click();
  const dialog = page.getByRole("dialog", { name: ru.Tasks.form.createTitle });
  await expect(dialog).toBeVisible();
  return dialog;
}

// The full event form, opened through «＋» → «Событие» → «Все поля».
export async function openEventForm(page: Page) {
  const sheet = await openQuickAdd(page, "event");
  await sheet.getByRole("button", { name: ru.QuickAdd.allFields }).click();
  const dialog = page.getByRole("dialog", { name: ru.Calendar.form.createTitle });
  await expect(dialog).toBeVisible();
  return dialog;
}

// Creates a shopping list and opens it.
export async function createShoppingList(page: Page, title: string) {
  await page.goto("/shopping/lists");
  await page.getByLabel(ru.Shopping.lists.newListLabel).fill(title);
  await page.getByRole("button", { name: ru.Shopping.lists.create }).click();
  await page
    .getByRole("link", { name: new RegExp(title) })
    .first()
    .click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(title) })).toBeAttached();
}

// Adds an item through the field at the bottom of an open list.
export async function addShoppingItem(page: Page, text: string) {
  await page.getByLabel(ru.Shopping.add.nameLabel).fill(text);
  await page.getByRole("button", { name: ru.Shopping.add.submitLabel, exact: true }).click();
}
