import { expect, test } from "@playwright/test";

test.describe("guardians page (phase 3)", () => {
  test("lists guardians with their linked residents and filters by verification", async ({ page }) => {
    await page.goto("/guardians");
    await expect(page.getByRole("heading", { name: "Guardians", level: 1 })).toBeVisible();
    const rows = page.locator("tbody tr");
    await expect(rows.first()).toBeVisible();
    await expect(rows.first().locator("a[href^='/residents/']").first()).toBeVisible();

    await page.getByRole("tab", { name: "Verified", exact: true }).click();
    for (const row of await rows.all()) await expect(row.getByText("Verified", { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Not verified" }).click();
    for (const row of await rows.all()) await expect(row.getByText("Not verified")).toBeVisible();
  });

  test("editing a guardian warns that a new phone resets verification", async ({ page }) => {
    await page.goto("/guardians");
    await expect(page.locator("tbody tr").first()).toBeVisible();
    await page.getByRole("tab", { name: "Verified", exact: true }).click();
    const row = page.locator("tbody tr").first();
    await expect(row.or(page.getByText("No guardians match"))).toBeVisible();
    test.skip(!(await row.isVisible()), "No verified guardian in the demo data");
    await row.getByRole("button", { name: "Guardian actions" }).click();
    await page.getByRole("menuitem", { name: "Edit details" }).click();
    await page.getByRole("dialog").getByLabel("Phone").fill("9000000001");
    await expect(page.getByText(/removes the verification/)).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  });
});
