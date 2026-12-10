import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { choose, stamp, toast, uniquePhone } from "./helpers";

// One resident goes through the whole Phase 3 lifecycle against the demo
// organization: register → profile → documents → agreements → guardian
// verification → portal invites → move out. Test data is named "E2E …"
// and the resident is moved out at the end so beds are freed again.
const fixture = (f: string) => fileURLToPath(new URL(`./fixtures/${f}`, import.meta.url));

const R = {
  name: `E2E Resident ${stamp}`,
  phone: uniquePhone("97"),
  guardian: `E2E Guardian ${stamp}`,
  guardianPhone: uniquePhone("96"),
  idNumber: "5555 6666 7777",
  masked: "XXXXXXXX7777",
};
let profileUrl = "";
let hasBed = false;

test.describe.configure({ mode: "serial" });

const nextStep = (page: Page) => page.getByRole("button", { name: "Next" }).click();
const tab = (page: Page, name: RegExp) => page.getByRole("tab", { name }).click();

test.describe("resident registration and profile (phase 3)", () => {
  test("the wizard blocks the next step until required fields are valid", async ({ page }) => {
    await page.goto("/residents/new");
    await expect(page.getByRole("heading", { name: "Register resident" })).toBeVisible();
    await nextStep(page);
    await expect(page.getByText("At least 2 characters")).toBeVisible();
    await expect(page.getByText("Enter a valid phone number")).toBeVisible();
    await expect(page.getByText("Name, contact and address").first()).toBeVisible();
    await page.getByLabel("PIN code").fill("12");
    await page.getByLabel("Full name *").fill(R.name);
    await page.getByLabel("Phone *").fill(R.phone);
    await nextStep(page);
    await expect(page.getByText("PIN code has 6 digits")).toBeVisible();
  });

  test("registers a resident with photo, guardian, bed, document and signed agreement", async ({ page }) => {
    await page.goto("/residents/new");

    // 1. Personal
    await page.locator("input[type=file][accept^='image']").setInputFiles(fixture("photo.png"));
    await page.getByLabel("Full name *").fill(R.name);
    await page.getByLabel("Phone *").fill(R.phone);
    await choose(page, "Gender", "Female");
    await page.getByLabel("Date of birth").fill("2004-08-21");
    await choose(page, "Blood group", "B+");
    await page.getByLabel("Permanent address").fill("12 Test Lane");
    await page.getByLabel("City").fill("Mohali");
    await page.getByLabel("State").fill("Punjab");
    await page.getByLabel("PIN code").fill("160062");
    await nextStep(page);

    // 2. Identity & work: the ID number is masked as it's typed.
    await choose(page, "ID type", "Aadhaar");
    await page.getByLabel("ID number").fill(R.idNumber);
    await expect(page.getByText(R.masked)).toBeVisible();
    await choose(page, "Occupation", "Student");
    await page.getByLabel("College / institution").fill("E2E Institute");
    await nextStep(page);

    // 3. Guardian & emergency contact (guardian fields are required while "Add a guardian" is on)
    await nextStep(page);
    await expect(page.getByText("Enter the guardian's name")).toBeVisible();
    await page.getByLabel("Guardian name *").fill(R.guardian);
    await choose(page, "Relationship *", "Mother");
    await page.getByLabel("Guardian phone *").fill(R.guardianPhone);
    await page.getByLabel("Name", { exact: true }).fill("E2E Emergency");
    await page.getByLabel("Phone", { exact: true }).fill(uniquePhone("95"));
    await nextStep(page);

    // 4. Room & rent: take a free bed if there is one.
    await page.getByLabel("Bed").click();
    const beds = page.getByRole("option");
    await expect(beds.first()).toBeVisible();
    hasBed = (await beds.count()) > 1;
    await (hasBed ? beds.nth(1) : beds.first()).click();
    if (hasBed) await expect(page.getByLabel("Monthly rent (₹)")).not.toHaveValue("");
    else await page.getByLabel("Monthly rent (₹)").fill("7000");
    await nextStep(page);

    // 5. Documents & agreement
    await page.locator("input[type=file][accept^='application/pdf']").setInputFiles(fixture("id-proof.pdf"));
    await expect(page.getByText("id-proof.pdf")).toBeVisible();
    await page.getByLabel("Already signed").click();
    await nextStep(page);

    // 6. Review
    await expect(page.getByText(`Aadhaar · ${R.masked}`)).toBeVisible();
    await expect(page.getByText(R.guardian, { exact: false })).toBeVisible();
    await expect(page.getByText(/Active, signed/)).toBeVisible();
    await page.getByRole("button", { name: "Register resident" }).click();

    await expect(page).toHaveURL(/\/residents\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    await toast(page, /registered as RES-\d{5}/);
    profileUrl = page.url();
    await expect(page.getByRole("heading", { name: R.name })).toBeVisible();
    await expect(page.getByText(/^RES-\d{5}$/)).toBeVisible();
  });

  test("the profile shows the masked ID, never the full number", async ({ page }) => {
    await page.goto(profileUrl);
    await expect(page.getByText(R.masked)).toBeVisible();
    await expect(page.getByText(R.idNumber)).toHaveCount(0);
    await expect(page.getByText("5555")).toHaveCount(0);
    await expect(page.locator("main img").first()).toHaveAttribute("src", /\/storage\/v1\/object\/sign\/resident-documents\/.+token=/);
  });

  test("edits the profile and manages emergency contacts", async ({ page }) => {
    await page.goto(profileUrl);
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("City").fill("Zirakpur");
    await page.getByRole("button", { name: "Save" }).click();
    await toast(page, "Profile updated");
    await expect(page.getByText(/12 Test Lane, Zirakpur/)).toBeVisible();

    await page.getByRole("button", { name: "Add" }).click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel("Name").fill("E2E Second Contact");
    await dlg.getByLabel("Phone", { exact: true }).fill("9000012345");
    await dlg.getByRole("button", { name: "Save" }).click();
    await toast(page, "Contact added");
    await expect(page.getByText("E2E Second Contact")).toBeVisible();
    await page.getByRole("button", { name: "Remove contact" }).last().click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
    await expect(page.getByText("E2E Second Contact")).toHaveCount(0);
  });

  test("documents open through short-lived signed links and can be verified", async ({ page, context }) => {
    await page.goto(profileUrl);
    await tab(page, /Documents/);
    await expect(page.getByRole("cell", { name: /id-proof/ })).toBeVisible();
    const popup = context.waitForEvent("page");
    await page.getByRole("button", { name: "id-proof", exact: true }).click();
    const opened = await popup;
    expect(opened.url()).toMatch(/\/storage\/v1\/object\/sign\/resident-documents\/.+\.pdf\?token=/);
    await opened.close();

    await page.getByRole("button", { name: "Document actions" }).click();
    await page.getByRole("menuitem", { name: "Mark verified" }).click();
    await toast(page, "Marked verified");

    await page.getByRole("button", { name: "Upload" }).click();
    const dlg = page.getByRole("dialog");
    await dlg.locator("input[type=file]").setInputFiles(fixture("id-proof.pdf"));
    await dlg.getByLabel("Title").fill("E2E Address proof");
    await dlg.getByRole("button", { name: "Upload", exact: true }).click();
    await toast(page, "Document uploaded");
    await expect(page.getByRole("button", { name: "E2E Address proof" })).toBeVisible();
  });

  test("agreements: the signed one is active, drafts can be created and cancelled, and it prints", async ({ page }) => {
    await page.goto(profileUrl);
    await tab(page, /Stay/);
    const agreements = page.locator("table").last();
    await expect(agreements.getByText(/AGR-\d{4}-\d{5}/).first()).toBeVisible();
    await expect(agreements.getByText("active", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "New agreement" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Save draft" }).click();
    await toast(page, "Draft agreement created");
    await expect(agreements.getByText("draft", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Agreement actions" }).first().click();
    await page.getByRole("menuitem", { name: "Cancel draft" }).click();
    await toast(page, "Draft cancelled");
    await expect(agreements.getByText("cancelled", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Agreement actions" }).last().click();
    const href = await page.getByRole("menuitem", { name: "Print" }).getAttribute("href");
    await page.keyboard.press("Escape");
    await page.goto(href!);
    await expect(page.getByRole("heading", { name: /Hostel accommodation agreement/i })).toBeVisible();
    await expect(page.getByText(R.name).first()).toBeVisible();
    await expect(page.getByText(R.masked)).toBeVisible();
  });

  test("guardian verification needs a method and unlocks the verified badge", async ({ page }) => {
    await page.goto(profileUrl);
    await tab(page, /Guardians/);
    const card = page.getByRole("tabpanel");
    await expect(card.getByText(R.guardian)).toBeVisible();
    await expect(card.getByText("Not verified")).toBeVisible();
    await expect(card.getByText("Primary")).toBeVisible();

    await card.getByRole("button", { name: "Guardian actions" }).click();
    await page.getByRole("menuitem", { name: "Verification" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await toast(page, /Record how the guardian was verified/);
    await page.getByLabel("How was this checked?").fill("E2E: ID seen at the desk");
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await toast(page, `${R.guardian} verified`);
    await expect(card.getByText("Verified", { exact: true })).toBeVisible();
  });

  test("creates one-time portal invite links for the resident and the guardian", async ({ page }) => {
    await page.goto(profileUrl);
    await page.getByRole("button", { name: "Invite", exact: true }).click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel("Email").fill(`e2e.resident.${stamp}@hostelhub-demo.com`);
    await dlg.getByRole("button", { name: "Create invite link" }).click();
    await expect(dlg.locator("#invite-link")).toHaveValue(/\/invite\/[0-9a-f]{48}$/);
    await dlg.getByRole("button", { name: "Done" }).click();
    await expect(page.getByText(/Invited e2e\.resident\./)).toBeVisible();

    await tab(page, /Guardians/);
    await page.getByRole("button", { name: "Guardian actions" }).first().click();
    await page.getByRole("menuitem", { name: "Invite to guardian portal" }).click();
    await page.getByRole("dialog").getByLabel("Email").fill(`e2e.guardian.${stamp}@hostelhub-demo.com`);
    await page.getByRole("dialog").getByRole("button", { name: "Create invite link" }).click();
    await expect(page.locator("#invite-link")).toHaveValue(/\/invite\/[0-9a-f]{48}$/);
    await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();

    // A new email for a verified guardian has not been checked: verification resets.
    const panel = page.getByRole("tabpanel");
    await expect(panel.getByText("Not verified")).toBeVisible();
    await panel.getByRole("button", { name: "Guardian actions" }).click();
    await page.getByRole("menuitem", { name: "Verification" }).click();
    await page.getByLabel("How was this checked?").fill("E2E: called the new email's owner");
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expect(panel.getByText("Verified", { exact: true })).toBeVisible();
  });

  test("the residents list finds the resident by code and phone", async ({ page }) => {
    await page.goto(profileUrl);
    const code = (await page.getByText(/^RES-\d{5}$/).textContent())!;
    await page.goto("/residents");
    const search = page.getByPlaceholder(/Search name, code/);
    await search.fill(code);
    await expect(page.getByRole("link", { name: R.name })).toBeVisible();
    await search.fill(R.phone);
    await expect(page.getByRole("link", { name: R.name })).toBeVisible();
    await search.fill("zz-no-such-resident");
    await expect(page.getByText("No residents match")).toBeVisible();
  });

  test("moving out ends the bed and agreement and is recorded in history", async ({ page }) => {
    await page.goto(profileUrl);
    if (hasBed) {
      await tab(page, /Stay/);
      await page.getByRole("button", { name: "Move out" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "End allocation" }).click();
      await toast(page, /checked out/);
    } else {
      await page.getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: "Change status" }).click();
      await choose(page, "Status", "Left");
      await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    }
    await expect(page.locator("main").getByText("left", { exact: true }).first()).toBeVisible();
    await tab(page, /Stay/);
    await expect(page.locator("table").last().getByText("ended", { exact: true })).toBeVisible();
    await tab(page, /History/);
    await expect(page.getByText("Registered")).toBeVisible();
    await expect(page.locator("ol").first().getByText("left", { exact: true })).toBeVisible();
  });
});
