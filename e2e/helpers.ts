import { expect, type Page } from "@playwright/test";

export const OWNER = { email: process.env.E2E_OWNER_EMAIL ?? "", password: process.env.E2E_OWNER_PASSWORD ?? "" };

export async function signIn(page: Page, email: string, password: string) {
  await page.goto("/auth/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 20_000 });
}

/** Radix select: open by its label and pick an option. */
export async function choose(page: Page, label: string | RegExp, option: string | RegExp) {
  await page.getByLabel(label, { exact: typeof label === "string" }).click();
  await page.getByRole("option", { name: option }).first().click();
}

/** Radix select by combobox index within a container (page or dialog). */
export async function pickCombo(page: Page, container: ReturnType<Page["locator"]>, index: number, option: string | RegExp) {
  await container.getByRole("combobox").nth(index).click();
  await page.getByRole("option", { name: option }).first().click();
}

/** Unique, clearly-labelled test values for each run. */
export const stamp = Date.now().toString().slice(-7);
export const uniquePhone = (prefix: string) => `${prefix}${Date.now().toString().slice(-8)}`.slice(0, 10);

export const toast = (page: Page, text: string | RegExp) => expect(page.locator("[data-sonner-toast]").filter({ hasText: text }).first()).toBeVisible();
