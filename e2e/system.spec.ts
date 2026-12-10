import { expect, test } from "@playwright/test";
import { pickCombo, toast } from "./helpers";

test.describe("notifications, reports, search, billing & admin (phase 8)", () => {
  test("dashboard displays analytics cards and topbar search + notification bell work", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Hostel branches")).toBeVisible();
    await expect(page.getByText("Attendance trends")).toBeVisible();
    await expect(page.getByText("Rule violations").first()).toBeVisible();

    // Global search
    const search = page.getByPlaceholder(/Search residents, invoices, branches/i);
    await search.fill("Demo");
    await expect(page.getByRole("button").filter({ hasText: /Demo/i }).first()).toBeVisible();

    // Notification bell popover
    await page.getByRole("button", { name: "Notifications" }).click();
    await expect(page.getByRole("link", { name: "View all notifications" })).toBeVisible();
  });

  test("notifications page manages inbox, automation rules, templates, and delivery logs", async ({ page }) => {
    await page.goto("/notifications");
    await expect(page.getByRole("heading", { name: "Notifications & Automation", level: 1 })).toBeVisible();

    await page.getByRole("tab", { name: /Automation rules/i }).click();
    const firstSwitch = page.getByRole("switch").first();
    await expect(firstSwitch).toBeVisible();
    await firstSwitch.click();
    await toast(page, "Automation rule updated");
    await firstSwitch.click();
    await toast(page, "Automation rule updated");

    await page.getByRole("tab", { name: /Templates/i }).click();
    await expect(page.getByText("rent_due_5d").first()).toBeVisible();

    await page.getByRole("tab", { name: /Delivery logs/i }).click();
  });

  test("reports & analytics switches reports and downloads CSV and Excel exports", async ({ page }) => {
    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: "Reports & Analytics", level: 1 })).toBeVisible();

    // Default report: Hostel occupancy
    await expect(page.getByRole("table")).toBeVisible();

    const csvPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "CSV" }).click();
    const csv = await csvPromise;
    expect(csv.suggestedFilename()).toBe("hostelhub-occupancy.csv");

    const xlsPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Excel" }).click();
    const xls = await xlsPromise;
    expect(xls.suggestedFilename()).toBe("hostelhub-occupancy.xls");

    // Switch to another report
    await pickCombo(page, page.locator("main"), 0, "Resident directory");
    await expect(page.getByText(/record\(s\) found/)).toBeVisible();
  });

  test("subscription, user management, roles, settings, and audit logs load cleanly", async ({ page }) => {
    await page.goto("/subscription");
    await expect(page.getByRole("heading", { name: "Subscription", level: 1 })).toBeVisible();
    await expect(page.getByText("Billing history")).toBeVisible();

    await page.goto("/users");
    await expect(page.getByRole("heading", { name: /User Management/i, level: 1 })).toBeVisible();

    await page.goto("/roles");
    await expect(page.getByRole("heading", { name: /Roles/i, level: 1 })).toBeVisible();

    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: /Organization Settings/i, level: 1 })).toBeVisible();

    await page.goto("/audit");
    await expect(page.getByRole("heading", { name: /Audit Logs/i, level: 1 })).toBeVisible();
  });
});
