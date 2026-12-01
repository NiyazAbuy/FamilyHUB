import { expect, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";

import ru from "../../messages/ru.json";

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
