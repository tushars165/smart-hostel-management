import { expect, test } from "@playwright/test";
import { OWNER, signIn, toast } from "./helpers";

test.describe("authentication", () => {
  test("protected pages send signed-out visitors to sign in", async ({ page }) => {
    await page.goto("/residents");
    await expect(page).toHaveURL(/\/auth\/sign-in\?next=%2Fresidents/);
  });

  test("sign-in form validates input", async ({ page }) => {
    await page.goto("/auth/sign-in");
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page.locator("[data-slot=form-message], p.text-destructive, [id$=-form-item-message]").first()).toBeVisible();
  });

  test("a wrong password is rejected", async ({ page }) => {
    test.skip(!OWNER.email, "E2E_OWNER_EMAIL not set");
    await page.goto("/auth/sign-in");
    await page.getByLabel("Email").fill(OWNER.email);
    await page.getByLabel("Password").fill("definitely-wrong-password");
    await page.getByRole("button", { name: /sign in/i }).click();
    await toast(page, /invalid|credentials/i);
    await expect(page).toHaveURL(/\/auth\/sign-in/);
  });

  test("the owner signs in, lands on the dashboard and signs out", async ({ page }) => {
    test.skip(!OWNER.email, "E2E_OWNER_EMAIL not set");
    await signIn(page, OWNER.email, OWNER.password);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.locator("header").getByRole("button").last().click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/auth\/sign-in/);
    await page.goto("/");
    await expect(page).toHaveURL(/\/auth\/sign-in/);
  });
});
