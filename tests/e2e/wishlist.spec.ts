import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import ru from "../../messages/ru.json";

import { familyOfTwo } from "./helpers";

const PHOTO = path.join(__dirname, "fixtures", "wish.jpg");
const t = ru.Wishlist;

// «Ещё» on phones and the sidebar on wider screens both list the section.
async function openWishlist(page: Page) {
  await page.goto("/more");
  await page.getByRole("link", { name: ru.Nav.wishlist }).locator("visible=true").first().click();
  await expect(page.getByRole("heading", { level: 1, name: t.title })).toBeVisible();
}

async function addWish(
  page: Page,
  wish: { title: string; price?: string; url?: string; comment?: string; photo?: boolean },
) {
  await page.getByRole("button", { name: t.add }).click();
  const form = page.getByRole("dialog", { name: t.form.createTitle });
  if (wish.photo) {
    await form.locator('input[type="file"]').setInputFiles(PHOTO);
    await expect(form.getByRole("img", { name: t.form.photoAlt })).toBeVisible();
  }
  await form.getByLabel(t.form.titleLabel).fill(wish.title);
  if (wish.price) await form.getByLabel(t.form.priceLabel).fill(wish.price);
  if (wish.url) await form.getByLabel(t.form.urlLabel).fill(wish.url);
  if (wish.comment) await form.getByLabel(t.form.commentLabel).fill(wish.comment);
  await form.getByRole("button", { name: t.form.save }).click();
  return form;
}

function card(page: Page, title: string) {
  return page.getByRole("button", { name: new RegExp(title) }).first();
}

test.describe("Вишлист", () => {
  test("a wish with a photo, reserved by another member without the owner knowing", async ({
    browser,
  }, testInfo) => {
    const { anna, annaName, bob } = await familyOfTwo(browser, testInfo);

    await openWishlist(anna);
    await expect(anna.getByText(t.emptyOwnTitle)).toBeVisible();
    const form = await addWish(anna, {
      title: "Наушники",
      price: "12 000",
      url: "ozon.ru/t/abc",
      comment: "Белые",
      photo: true,
    });
    await expect(form).toBeHidden();

    const headphones = card(anna, "Наушники");
    await expect(headphones).toContainText("12 000");
    const thumb = headphones.locator("img");
    await expect(thumb).toBeVisible();
    await expect
      .poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);

    await headphones.click();
    const sheet = anna.getByRole("dialog", { name: "Наушники" });
    await expect(sheet.getByText("Белые")).toBeVisible();
    await expect(sheet.getByRole("link", { name: /ozon\.ru/ })).toHaveAttribute(
      "href",
      "https://ozon.ru/t/abc",
    );
    await expect(sheet.getByRole("button", { name: t.reserve })).toHaveCount(0);
    await anna.keyboard.press("Escape");

    // Bob opens Anna's list and reserves the wish.
    await openWishlist(bob);
    await bob.getByRole("link", { name: annaName }).click();
    await card(bob, "Наушники").click();
    const bobSheet = bob.getByRole("dialog", { name: "Наушники" });
    await bobSheet.getByRole("button", { name: t.reserve }).click();
    await expect(bobSheet.getByRole("button", { name: t.release })).toBeVisible();
    await bob.keyboard.press("Escape");
    await expect(card(bob, "Наушники")).toContainText(t.reservedByMe);

    // Anna sees nothing about it, even after a reload.
    await anna.reload();
    await expect(card(anna, "Наушники")).toBeVisible();
    await expect(anna.getByText(t.reservedByMe)).toHaveCount(0);
    await expect(anna.getByText(/Подарит/)).toHaveCount(0);
  });

  test("a list for a child kept by any adult, and received wishes", async ({
    browser,
  }, testInfo) => {
    const { anna, bob } = await familyOfTwo(browser, testInfo);

    await openWishlist(anna);
    await anna.getByRole("button", { name: t.newPersonList }).click();
    const create = anna.getByRole("dialog", { name: t.person.createTitle });
    await create.getByLabel(t.person.nameLabel).fill("Миша");
    await create.getByRole("button", { name: t.person.create }).click();
    await expect(anna.getByRole("link", { name: "Миша" })).toHaveAttribute("aria-current", "page");

    await openWishlist(bob);
    await bob.getByRole("link", { name: "Миша" }).click();
    // The previous page stays in the DOM, hidden, until the new one is shown.
    await expect(
      bob.getByRole("button", { name: t.listActions.replace("{name}", "Миша") }),
    ).toBeVisible();
    await addWish(bob, { title: "Мяч" });
    await expect(card(bob, "Мяч")).toBeVisible();

    await card(bob, "Мяч").click();
    await bob
      .getByRole("dialog", { name: "Мяч" })
      .getByRole("button", { name: t.markReceived })
      .click();
    await expect(bob.getByText(t.receivedTitle.replace("{count}", "1"))).toBeVisible();
  });

  test("long titles stay inside the screen and a failed photo upload can be retried", async ({
    browser,
  }, testInfo) => {
    const { anna } = await familyOfTwo(browser, testInfo);
    await openWishlist(anna);

    // The first photo upload fails; the wish is kept and the photo can be sent again.
    let failures = 1;
    await anna.route("**/api/v1/wishlist-items/*/image", async (route) => {
      if (route.request().method() === "PUT" && failures > 0) {
        failures -= 1;
        await route.abort();
        return;
      }
      await route.continue();
    });
    const longTitle = `Очень длинное название желания ${"с подробностями ".repeat(12)}`.trim();
    const form = await addWish(anna, { title: longTitle, photo: true });
    await expect(form.getByText(t.form.photoFailed)).toBeVisible();
    await form.getByRole("button", { name: t.form.retryPhoto }).click();
    await expect(form).toBeHidden();
    await expect(card(anna, "Очень длинное").locator("img")).toBeVisible();

    const overflow = await anna.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });
});
