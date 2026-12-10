import { expect, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { OWNER, pickCombo, stamp, toast, uniquePhone } from "./helpers";

const NAME = `E2E Attendance ${stamp}`;
const DEV_CODE = `E2EGATE-${stamp.slice(-4)}`;
let api: SupabaseClient;
let residentId = "";
let qrToken = "";

test.describe.configure({ mode: "serial" });

const dialog = (page: Page) => page.getByRole("dialog");

test.beforeAll(async () => {
  api = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { error: signInErr } = await api.auth.signInWithPassword(OWNER);
  if (signInErr) throw signInErr;
  const { data: org } = await api.from("organizations").select("id").eq("name", "Demo Hostels").single();
  const { data: bed } = await api.from("beds").select("id, hostel_id").eq("organization_id", org!.id).eq("status", "available").limit(1).single();
  if (!bed) throw new Error("No free bed in Demo Hostels for E2E attendance test");

  const { data, error } = await api.rpc("register_resident", {
    p_org: org!.id,
    p_hostel_id: bed.hostel_id,
    p_bed_id: bed.id,
    p_monthly_rent: 6000,
    p_security_deposit: 2000,
    p_profile: { full_name: NAME, phone: uniquePhone("94") },
  });
  if (error) throw error;
  residentId = (data as { resident_id: string }).resident_id;

  const { data: qr } = await api
    .from("resident_qr_codes")
    .select("token")
    .eq("resident_id", residentId)
    .eq("is_active", true)
    .single();
  qrToken = qr!.token;
});

test.afterAll(async () => {
  if (residentId) {
    const { data: alloc } = await api.from("bed_allocations").select("id").eq("resident_id", residentId).eq("status", "active").maybeSingle();
    if (alloc) await api.rpc("end_allocation", { p_allocation_id: alloc.id, p_mark_left: true, p_reason: "E2E attendance test cleanup" });
  }
  await api.from("entry_exit_devices").delete().eq("device_code", DEV_CODE);
});

test.describe("attendance, gate QR scanner, live presence & leave (phase 5)", () => {
  test("adds a gate device and scans resident QR to toggle outside and inside", async ({ page }) => {
    await page.goto("/attendance");
    await expect(page.getByRole("heading", { name: "Attendance & Gate Register", level: 1 })).toBeVisible();

    // Add gate device
    await page.getByRole("tab", { name: "Gate devices" }).click();
    await page.getByRole("button", { name: "Add gate device" }).click();
    await dialog(page).getByLabel("Device name").fill(`E2E Gate ${stamp}`);
    await dialog(page).getByLabel("Device code").fill(DEV_CODE);
    await dialog(page).getByRole("button", { name: "Add device" }).click();
    await toast(page, "Gate device added");

    // Scan resident QR -> check out (outside)
    await page.getByLabel("QR Token (scanner or manual entry)").fill(qrToken);
    await page.getByRole("button", { name: "Verify" }).click();
    await toast(page, /Checked out/i);
    await expect(page.getByText(NAME).first()).toBeVisible();

    // Scan again -> check in (inside)
    await page.getByLabel("QR Token (scanner or manual entry)").fill(qrToken);
    await page.getByRole("button", { name: "Verify" }).click();
    await toast(page, /Checked in/i);

    // Trying Check-in only while already inside shows validation error
    await pickCombo(page, page.locator("form").first(), 0, "Check-in only");
    await page.getByLabel("QR Token (scanner or manual entry)").fill(qrToken);
    await page.getByRole("button", { name: "Verify" }).click();
    await toast(page, /already checked in/i);
  });

  test("records manual entry and filters the movement register", async ({ page }) => {
    await page.goto("/attendance");
    await page.getByRole("button", { name: "Manual entry" }).click();
    await pickCombo(page, dialog(page), 0, new RegExp(NAME));
    await pickCombo(page, dialog(page), 1, /Check-out/);
    await dialog(page).getByLabel("Remarks").fill("E2E manual walk");
    await dialog(page).getByRole("button", { name: "Record event" }).click();
    await toast(page, "Attendance recorded");

    await page.getByPlaceholder("Search resident, code or remarks…").fill(NAME);
    await expect(page.getByRole("row").filter({ hasText: NAME }).first()).toContainText("E2E manual walk");
  });

  test("live inside/outside tracks presence in real time and supports warden corrections", async ({ page }) => {
    await page.goto("/presence");
    await expect(page.getByRole("heading", { name: "Live Inside / Outside", level: 1 })).toBeVisible();
    await expect(page.getByText("Realtime")).toBeVisible();

    await page.getByPlaceholder(/Search name/i).fill(NAME);
    const row = page.getByRole("row").filter({ hasText: NAME }).first();
    await expect(row).toContainText(/outside/i);

    // Correct presence back to inside
    await row.getByRole("button", { name: "Correct presence" }).click();
    await dialog(page).getByLabel("Reason for correction").fill("E2E scanner sync check");
    await dialog(page).getByRole("button", { name: /Mark inside/i }).click();
    await toast(page, /Presence corrected to inside/i);
    await expect(row).toContainText(/inside/i);
  });

  test("logs and resolves an attendance exception", async ({ page }) => {
    await page.goto("/attendance");
    await page.getByRole("button", { name: "Log exception" }).click();
    await pickCombo(page, dialog(page), 0, new RegExp(NAME));
    await dialog(page).getByLabel("Details").fill(`E2E curfew notice ${stamp}`);
    await dialog(page).getByRole("button", { name: "Log exception" }).click();
    await toast(page, "Attendance exception logged");

    await page.getByRole("tab", { name: /Exceptions/i }).click();
    const row = page.getByRole("row").filter({ hasText: `E2E curfew notice ${stamp}` }).first();
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "Update" }).click();
    await dialog(page).getByLabel("Notes").fill("Resolved in E2E");
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await toast(page, "Exception updated");
  });

  test("resident profile attendance tab displays and rotates QR code", async ({ page }) => {
    await page.goto(`/residents/${residentId}`);
    await page.getByRole("tab", { name: "Attendance & Leave" }).click();
    await expect(page.getByRole("img", { name: new RegExp(qrToken) })).toBeVisible();
    await page.getByRole("button", { name: "Rotate" }).click();
    await toast(page, "Resident QR rotated");
  });

  test("leave & outpass management loads all workflow tabs", async ({ page }) => {
    await page.goto("/leave");
    await expect(page.getByRole("heading", { name: "Leave & Outpass", level: 1 })).toBeVisible();
    await page.getByRole("tab", { name: /Outpasses/i }).click();
    await page.getByRole("tab", { name: /Return records/i }).click();
    await page.getByRole("tab", { name: /Leave requests/i }).click();
  });
});
