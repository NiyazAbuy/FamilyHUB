import { expect, test } from "@playwright/test";

import ru from "../../messages/ru.json";

test.describe("PWA and browser security", () => {
  test("the app is installable: manifest and icons are served", async ({ request }) => {
    const response = await request.get("/manifest.webmanifest");
    expect(response.ok()).toBe(true);
    const manifest = await response.json();
    expect(manifest).toMatchObject({
      name: "Family Hub",
      lang: "ru",
      start_url: "/",
      display: "standalone",
    });
    const purposes = (manifest.icons as Array<{ src: string; sizes: string; purpose: string }>).map(
      (icon) => `${icon.sizes}:${icon.purpose}`,
    );
    expect(purposes).toEqual(
      expect.arrayContaining(["192x192:any", "512x512:any", "512x512:maskable"]),
    );
    for (const icon of manifest.icons as Array<{ src: string }>) {
      const image = await request.get(icon.src);
      expect(image.headers()["content-type"]).toBe("image/png");
    }
    expect((await request.get("/apple-icon.png")).ok()).toBe(true);
    // Long press on the icon: add a purchase or a task.
    expect((manifest.shortcuts as Array<{ url: string }>).map((shortcut) => shortcut.url)).toEqual([
      "/shopping?add=item",
      "/plan?add=task",
    ]);
  });

  test("pages send the security headers", async ({ request }) => {
    const headers = (await request.get("/login")).headers();
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"]).toContain("object-src 'none'");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["x-powered-by"]).toBeUndefined();
  });

  test("without a network, page navigations show the offline page", async ({ page, context }) => {
    const problems: string[] = [];
    page.on("console", (message) => {
      // Requests failing because the network is off are expected here.
      if (message.type() === "error" && !message.text().includes("ERR_INTERNET_DISCONNECTED")) {
        problems.push(message.text());
      }
    });

    await page.goto("/login");
    await expect(page.getByRole("heading", { name: ru.Login.title })).toBeVisible();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });

    await context.setOffline(true);
    await page.goto("/plan");
    await expect(page.getByRole("heading", { name: ru.Offline.title })).toBeVisible();
    await expect(page.getByRole("button", { name: ru.Offline.retry })).toBeVisible();
    await context.setOffline(false);

    // No Content Security Policy violations or script errors on the way.
    expect(problems).toEqual([]);
  });
});
