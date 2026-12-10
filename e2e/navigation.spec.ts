import { expect, test } from "@playwright/test";

test.describe("app shell", () => {
  test("sidebar shows the live Phase 4 modules and marks later ones as Soon", async ({ page }) => {
    await page.goto("/");
    const nav = page.locator("[data-sidebar=sidebar], aside").first();
    await expect(nav.getByRole("link", { name: "Residents" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Guardians" })).toBeVisible();
    for (const name of ["Rent Management", "Invoices", "Payments", "Security Deposits", "Defaulter Management", "Expenses"]) {
      await expect(nav.getByRole("link", { name })).toBeVisible();
    }
    await expect(nav.getByText(/Phase 4 of 8 is live/)).toBeVisible();
    // Later modules are not links.
    await expect(nav.getByRole("link", { name: "Attendance" })).toHaveCount(0);
    await expect(nav.getByText("Attendance")).toBeVisible();
  });

  test("the active page is highlighted and navigation works", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Residents" }).click();
    await expect(page).toHaveURL(/\/residents$/);
    await expect(page.getByRole("heading", { name: "Residents", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "Residents" })).toHaveAttribute("data-active", "true");
  });

  test("unknown routes show a not-found page", async ({ page }) => {
    await page.goto("/no-such-page");
    await expect(page.getByText("Page not found")).toBeVisible();
  });
});
