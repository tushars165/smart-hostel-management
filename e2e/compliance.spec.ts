import { expect, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { fileURLToPath } from "node:url";
import { OWNER, pickCombo, stamp, toast, uniquePhone } from "./helpers";

const fixture = (f: string) => fileURLToPath(new URL(`./fixtures/${f}`, import.meta.url));
const NAME = `E2E Compliance ${stamp}`;
const RULE_TITLE = `E2E Quiet Hours ${stamp}`;
const ANN_TITLE = `E2E Maintenance Notice ${stamp}`;
let api: SupabaseClient;
let residentId = "";

test.describe.configure({ mode: "serial" });

const dialog = (page: Page) => page.getByRole("dialog");

test.beforeAll(async () => {
  api = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { error: signInErr } = await api.auth.signInWithPassword(OWNER);
  if (signInErr) throw signInErr;
  const { data: org } = await api.from("organizations").select("id").eq("name", "Demo Hostels").single();
  const { data: bed } = await api.from("beds").select("id, hostel_id").eq("organization_id", org!.id).eq("status", "available").limit(1).single();
  if (!bed) throw new Error("No free bed in Demo Hostels for E2E compliance test");

  const { data, error } = await api.rpc("register_resident", {
    p_org: org!.id,
    p_hostel_id: bed.hostel_id,
    p_bed_id: bed.id,
    p_monthly_rent: 6000,
    p_security_deposit: 2000,
    p_profile: { full_name: NAME, phone: uniquePhone("93") },
  });
  if (error) throw error;
  residentId = (data as { resident_id: string }).resident_id;
});

test.afterAll(async () => {
  await api.from("announcements").delete().eq("title", ANN_TITLE);
  await api.from("hostel_rules").delete().eq("title", RULE_TITLE);
  if (residentId) {
    const { data: alloc } = await api.from("bed_allocations").select("id").eq("resident_id", residentId).eq("status", "active").maybeSingle();
    if (alloc) await api.rpc("end_allocation", { p_allocation_id: alloc.id, p_mark_left: true, p_reason: "E2E compliance test cleanup" });
  }
});

test.describe("rules, violations, discipline & announcements (phase 6)", () => {
  test("creates and toggles a hostel rule", async ({ page }) => {
    await page.goto("/rules");
    await expect(page.getByRole("heading", { name: "Hostel Rules", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "New rule" }).click();
    await dialog(page).getByLabel("Rule title").fill(RULE_TITLE);
    await dialog(page).getByLabel("Description").fill("Keep corridor noise minimal after 10 PM.");
    await dialog(page).getByLabel("Default fine amount").fill("250");
    await dialog(page).getByRole("button", { name: "Create rule" }).click();
    await toast(page, "Rule created");

    const row = page.getByRole("row").filter({ hasText: RULE_TITLE }).first();
    await expect(row).toBeVisible();
    await row.getByRole("switch").click();
    await toast(page, "Rule updated");
    await row.getByRole("switch").click();
    await toast(page, "Rule updated");
  });

  test("reports violations with evidence, tracks repeat offenders, and issues a fine", async ({ page }) => {
    await page.goto("/violations");
    await expect(page.getByRole("heading", { name: "Rule Violations & Compliance", level: 1 })).toBeVisible();

    // First violation
    await page.getByRole("button", { name: "Report violation" }).click();
    await pickCombo(page, dialog(page), 0, new RegExp(NAME));
    await dialog(page).getByLabel("Title").fill(`First noise complaint ${stamp}`);
    await dialog(page).getByLabel("Details").fill("Loud music past curfew.");
    await dialog(page).locator("input[type=file]").setInputFiles(fixture("photo.png"));
    await dialog(page).getByRole("button", { name: "Report violation" }).click();
    await toast(page, /VIO-\d{5} logged/i);

    // Second violation -> triggers repeat offense & auto-escalation
    await page.getByRole("button", { name: "Report violation" }).click();
    await pickCombo(page, dialog(page), 0, new RegExp(NAME));
    await dialog(page).getByLabel("Title").fill(`Repeat noise complaint ${stamp}`);
    await dialog(page).getByLabel("Details").fill("Second breach in same week.");
    await dialog(page).getByRole("button", { name: "Report violation" }).click();
    await toast(page, /repeat offense auto-escalated/i);

    // Repeat offender register lists the resident
    await page.getByRole("tab", { name: /Repeat offender register/i }).click();
    await expect(page.getByRole("row").filter({ hasText: NAME })).toBeVisible();

    // Return to violations tab, open detail & issue fine action
    await page.getByRole("tab", { name: /^Violations/i }).click();
    const row = page.getByRole("row").filter({ hasText: `Repeat noise complaint ${stamp}` }).first();
    await expect(row).toContainText(/Repeat #2/i);
    await row.getByRole("button", { name: "View violation" }).click();
    await expect(dialog(page).getByText("Timeline")).toBeVisible();
    await dialog(page).getByRole("button", { name: "Issue action" }).click();

    await pickCombo(page, dialog(page), 0, "Monetary fine");
    await dialog(page).getByLabel("Fine amount").fill("300");
    await dialog(page).getByLabel("Summary & instructions").fill(`E2E noise fine ${stamp}`);
    await dialog(page).getByRole("button", { name: "Issue action" }).click();
    await toast(page, "Disciplinary action issued");
  });

  test("bills the fine into Finance and displays on resident profile", async ({ page }) => {
    await page.goto("/discipline");
    await expect(page.getByRole("heading", { name: "Disciplinary Actions", level: 1 })).toBeVisible();

    const row = page.getByRole("row").filter({ hasText: `E2E noise fine ${stamp}` }).first();
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "Bill fine" }).click();
    await toast(page, "Fine billed to resident invoice");
    await expect(row).toContainText(/billed/i);

    // Resident profile compliance tab shows the violation & action
    await page.goto(`/residents/${residentId}`);
    await page.getByRole("tab", { name: "Compliance" }).click();
    await expect(page.getByText(`Repeat noise complaint ${stamp}`)).toBeVisible();
    await expect(page.getByText(`E2E noise fine ${stamp}`)).toBeVisible();
  });

  test("publishes and deletes an announcement", async ({ page }) => {
    await page.goto("/announcements");
    await expect(page.getByRole("heading", { name: "Announcements", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "New announcement" }).click();
    await dialog(page).getByLabel("Title").fill(ANN_TITLE);
    await dialog(page).getByLabel("Message").fill("Water tanks will be cleaned tomorrow between 2 PM and 4 PM.");
    await dialog(page).getByRole("button", { name: "Post announcement" }).click();
    await toast(page, "Announcement saved");

    await expect(page.getByText(ANN_TITLE)).toBeVisible();
    await page.getByRole("button", { name: "Delete announcement" }).first().click();
    await dialog(page).getByRole("button", { name: "Delete" }).click();
    await toast(page, "Announcement deleted");
  });
});
