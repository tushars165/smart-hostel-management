import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

// Needs a resident and a guardian account that have already accepted their
// portal invitations in the demo organization (see .env.example).
const resident = process.env.E2E_RESIDENT_EMAIL;
const guardian = process.env.E2E_GUARDIAN_EMAIL;
const password = process.env.E2E_PORTAL_PASSWORD ?? "";

test.describe("resident portal", () => {
  test.skip(!resident || !password, "Set E2E_RESIDENT_EMAIL and E2E_PORTAL_PASSWORD to run portal tests");

  test("shows the resident's own room, agreement and documents only", async ({ page }) => {
    await signIn(page, resident!, password);
    await expect(page.getByText("Your room")).toBeVisible();
    await expect(page.getByText("Your documents")).toBeVisible();
    await expect(page.getByRole("link", { name: "Residents" })).toHaveCount(0);
    await page.goto("/residents");
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
  });
});

test.describe("guardian portal", () => {
  test.skip(!guardian || !password, "Set E2E_GUARDIAN_EMAIL and E2E_PORTAL_PASSWORD to run portal tests");

  test("shows linked residents, with details only once verified", async ({ page }) => {
    await signIn(page, guardian!, password);
    await expect(page.getByRole("heading", { name: "Your residents" })).toBeVisible();
    const verified = await page.getByText("Verified", { exact: true }).isVisible();
    if (verified) await expect(page.getByText(/Room \d+ · Bed|No bed allocated|Moved out/).first()).toBeVisible();
    else await expect(page.getByText(/hasn't verified you yet|couldn't verify/)).toBeVisible();
    await page.goto("/residents");
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
  });
});
