import { expect, test } from "@playwright/test";

// Phase 2 pages load against the demo organization without errors.
const pages: [string, string][] = [
  ["/hostels", "Hostel locations"],
  ["/hostels/manage", "Hostel management"],
  ["/floors", "Floors"],
  ["/rooms", "Rooms & beds"],
  ["/allocations", "Bed allocation"],
];

test.describe("hostel operations (phase 2)", () => {
  for (const [path, title] of pages) {
    test(`${title} page loads`, async ({ page }) => {
      const failed: string[] = [];
      page.on("pageerror", (e) => failed.push(e.message));
      page.on("response", (r) => { if (r.status() >= 400 && r.url().includes("/rest/v1/")) failed.push(`${r.status()} ${r.url()}`); });
      await page.goto(path);
      await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      expect(failed).toEqual([]);
    });
  }

  test("a branch detail page opens from the locations list", async ({ page }) => {
    await page.goto("/hostels");
    await page.locator("main a[href^='/hostels/']:not([href='/hostels/manage'])").first().click();
    await expect(page).toHaveURL(/\/hostels\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("tab", { name: "Photos" })).toBeVisible();
  });
});
