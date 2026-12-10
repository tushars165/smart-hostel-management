import { expect, test } from "@playwright/test";

test.describe("app shell", () => {
  test("sidebar shows all live modules across Phases 1–8", async ({ page }) => {
    await page.goto("/");
    const nav = page.locator("[data-sidebar=sidebar], aside").first();
    await expect(nav.getByRole("link", { name: "Residents" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Guardians" })).toBeVisible();
    for (const name of ["Rent Management", "Invoices", "Payments", "Security Deposits", "Defaulter Management", "Expenses"]) {
      await expect(nav.getByRole("link", { name })).toBeVisible();
    }
    for (const name of [
      "Attendance", "Live Inside / Outside", "Leave & Outpass", "Visitors",
      "Hostel Rules", "Rule Violations", "Disciplinary Actions", "Announcements",
      "Kitchen & Mess", "Food Menu", "Inventory", "Facilities & Amenities", "Maintenance", "Staff Management",
      "Notifications", "Reports & Analytics",
    ]) {
      await expect(nav.getByRole("link", { name })).toBeVisible();
    }
    await expect(nav.getByText(/Multi-tenant hostel platform/)).toBeVisible();
    await expect(nav.getByText("Soon")).toHaveCount(0);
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
