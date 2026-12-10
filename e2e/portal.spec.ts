import { expect, test } from "@playwright/test";
import { OWNER, signIn, stamp, toast } from "./helpers";

// Needs a resident and a verified guardian account that have already accepted
// their portal invitations in the demo organization (see .env.example).
const resident = process.env.E2E_RESIDENT_EMAIL;
const guardian = process.env.E2E_GUARDIAN_EMAIL;
const password = process.env.E2E_PORTAL_PASSWORD ?? "";

test.describe("resident portal", () => {
  test.skip(!resident || !password, "Set E2E_RESIDENT_EMAIL and E2E_PORTAL_PASSWORD to run portal tests");

  test("shows the resident's own room, QR pass, mess menu, agreements and documents only", async ({ page }) => {
    await signIn(page, resident!, password);
    await expect(page.getByText("Your room")).toBeVisible();
    await expect(page.getByText("Gate QR pass")).toBeVisible();
    await expect(page.getByText("Leave & outpasses")).toBeVisible();
    await expect(page.getByText("Today's food menu")).toBeVisible();
    await expect(page.getByText("Maintenance complaints")).toBeVisible();
    await expect(page.getByText("Hostel rules", { exact: true })).toBeVisible();
    await expect(page.getByText("Your documents")).toBeVisible();
    await expect(page.getByRole("link", { name: "Residents" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "My Rent & Payments" })).toBeVisible();
    await page.getByRole("link", { name: "My Rent & Payments" }).click();
    await expect(page).toHaveURL(/\/portal\/my-finance$/);
    await expect(page.getByRole("heading", { name: "My Rent & Payments", level: 1 })).toBeVisible();
    await page.goto("/residents");
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
  });

  test("resident updates food preferences and submits a maintenance complaint", async ({ page }) => {
    await signIn(page, resident!, password);

    await page.getByRole("button", { name: "Update diet" }).click();
    await page.getByRole("dialog").getByLabel(/Allergies/i).fill(`None (${stamp})`);
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await toast(page, "Dietary preferences saved");

    await page.getByRole("button", { name: "Report issue" }).click();
    await page.getByRole("dialog").getByLabel("Issue title").fill(`E2E Portal Bulb ${stamp}`);
    await page.getByRole("dialog").getByLabel("Details").fill("Study lamp bulb flickering.");
    await page.getByRole("dialog").getByRole("button", { name: "Submit" }).click();
    await toast(page, "Maintenance complaint submitted");
    await expect(page.getByText(`E2E Portal Bulb ${stamp}`)).toBeVisible();
  });
});

test.describe("guardian portal", () => {
  test.skip(!guardian || !password, "Set E2E_GUARDIAN_EMAIL and E2E_PORTAL_PASSWORD to run portal tests");

  test("shows linked residents, attendance, leave approvals & announcements", async ({ page }) => {
    await signIn(page, guardian!, password);
    await expect(page.getByRole("heading", { name: "Your residents" })).toBeVisible();
    const verified = await page.getByText("Verified", { exact: true }).isVisible();
    if (verified) {
      await expect(page.getByText(/Room \d+ · Bed|No bed allocated|Moved out/).first()).toBeVisible();
      await expect(page.getByText("Dues, late fees & fee statements")).toBeVisible();
      await expect(page.getByText("Leave & out-request approvals")).toBeVisible();
      await expect(page.getByText("Gate attendance register").first()).toBeVisible();
      await expect(page.getByText("Hostel announcements")).toBeVisible();
      await expect(page.getByRole("link", { name: "Dues & Defaulter Alerts" })).toBeVisible();
      await page.getByRole("link", { name: "Dues & Defaulter Alerts" }).click();
      await expect(page).toHaveURL(/\/portal\/guardian-finance$/);
      await expect(page.getByRole("heading", { name: "Dues & Defaulter Alerts", level: 1 })).toBeVisible();
      await page.getByRole("link", { name: "Attendance & Movements" }).click();
      await expect(page).toHaveURL(/\/portal\/guardian-attendance$/);
      await page.getByRole("link", { name: "Out & Leave Approvals" }).click();
      await expect(page).toHaveURL(/\/portal\/guardian-leave$/);
    } else {
      await expect(page.getByText(/hasn't verified you yet|couldn't verify/)).toBeVisible();
    }
    await page.goto("/residents");
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
  });
});

test.describe("end-to-end leave -> guardian -> warden -> security outpass workflow", () => {
  test.skip(
    !resident || !guardian || !password || !OWNER.email || !OWNER.password,
    "Set portal and owner credentials in .env to run the multi-role leave/outpass workflow",
  );

  test("resident applies -> verified guardian approves -> warden approves -> security scans outpass exit & return", async ({ page }) => {
    const destination = `E2E Home ${stamp}`;

    // 1. Resident applies for leave
    await signIn(page, resident!, password);
    await page.getByRole("button", { name: "Apply for leave" }).click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel("Contact phone during leave").fill("9876543210");
    await dlg.getByLabel("Destination").fill(destination);
    await dlg.getByLabel("Reason").fill("Weekend family visit");
    await dlg.getByRole("button", { name: "Submit request" }).click();
    await toast(page, /submitted for guardian approval/i);
    await expect(page.getByRole("row").filter({ hasText: destination }).first()).toContainText(/pending guardian/i);

    // 2. Guardian signs in and approves
    await page.getByRole("button", { name: /sign out/i }).or(page.locator("header button").last()).click();
    await page.getByRole("menuitem", { name: /Sign out/i }).click();
    await signIn(page, guardian!, password);

    await expect(page.getByRole("heading", { name: "Your residents" })).toBeVisible();
    const verified = await page.getByText("Verified", { exact: true }).isVisible();
    test.skip(!verified, "Guardian account must be verified to approve leave");

    const card = page.locator("div").filter({ hasText: destination }).filter({ has: page.getByRole("button", { name: "Approve" }) }).last();
    await card.getByRole("button", { name: "Approve" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm approval" }).click();
    await toast(page, /forwarded to warden/i);

    // 3. Warden / Owner signs in, approves -> generates outpass
    await page.locator("header button").last().click();
    await page.getByRole("menuitem", { name: /Sign out/i }).click();
    await signIn(page, OWNER.email, OWNER.password);

    await page.goto("/leave");
    const leaveRow = page.getByRole("row").filter({ hasText: destination }).first();
    await expect(leaveRow).toContainText(/pending warden/i);
    await leaveRow.getByRole("button", { name: "Approve" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Approve & issue outpass/i }).click();
    await toast(page, /Outpass OP-/i);

    // 4. Security verifies exit & return from Outpasses tab
    await page.getByRole("tab", { name: /Outpasses/i }).click();
    const opRow = page.getByRole("row").filter({ hasText: /OP-\d{5}/ }).first();
    await opRow.getByRole("button", { name: "Verify exit" }).click();
    await toast(page, "Gate exit verified");

    await opRow.getByRole("button", { name: "Record return" }).click();
    await toast(page, "Return recorded");
    await expect(opRow).toContainText(/completed/i);
  });

  test("guardian approves an after-hours hostel out request outside default timings", async ({ page }) => {
    const dest = `E2E Night Out ${stamp}`;
    const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
    const dayAfter = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);

    await signIn(page, resident!, password);
    await page.getByRole("button", { name: "Apply for leave" }).click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel("Contact phone during leave").fill("9876543210");
    await dlg.getByLabel("Destination").fill(dest);
    await dlg.getByLabel("Departure time").fill(`${tomorrow}T23:30`);
    await dlg.getByLabel("Expected return").fill(`${dayAfter}T05:30`);
    await dlg.getByLabel("Reason").fill("Late train departure");
    await dlg.getByRole("button", { name: "Submit request" }).click();
    await toast(page, /submitted for guardian approval/i);

    await page.locator("header button").last().click();
    await page.getByRole("menuitem", { name: /Sign out/i }).click();
    await signIn(page, guardian!, password);

    await expect(page.getByRole("heading", { name: "Your residents" })).toBeVisible();
    const card = page.locator("div").filter({ hasText: dest }).filter({ has: page.getByRole("button", { name: "Approve" }) }).last();
    await expect(card).toContainText("Outside default timings");
    await card.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByRole("dialog")).toContainText("Authorize resident exit/return outside default hostel timings");
    await page.getByRole("dialog").getByRole("button", { name: "Confirm approval" }).click();
    await toast(page, /forwarded to warden/i);

    await page.locator("header button").last().click();
    await page.getByRole("menuitem", { name: /Sign out/i }).click();
    await signIn(page, OWNER.email, OWNER.password);

    await page.goto("/leave");
    await expect(page.getByRole("row").filter({ hasText: dest }).first()).toContainText(/Outside default timings · Guardian OK/i);
  });
});
