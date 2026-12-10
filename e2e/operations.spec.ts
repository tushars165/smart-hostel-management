import { expect, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { OWNER, pickCombo, stamp, toast, uniquePhone } from "./helpers";

const RES_NAME = `E2E Ops ${stamp}`;
const PLAN_NAME = `E2E Full Mess ${stamp}`;
const ITEM_NAME = `E2E Sugar ${stamp}`;
const MAINT_TITLE = `E2E Fan Repair ${stamp}`;
const VIS_NAME = `E2E Visitor ${stamp}`;
const STAFF_NAME = `E2E Staff ${stamp}`;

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
  if (!bed) throw new Error("No free bed in Demo Hostels for E2E operations test");

  const { data, error } = await api.rpc("register_resident", {
    p_org: org!.id,
    p_hostel_id: bed.hostel_id,
    p_bed_id: bed.id,
    p_monthly_rent: 6000,
    p_security_deposit: 2000,
    p_profile: { full_name: RES_NAME, phone: uniquePhone("92") },
  });
  if (error) throw error;
  residentId = (data as { resident_id: string }).resident_id;
});

test.afterAll(async () => {
  await api.from("inventory_items").delete().eq("name", ITEM_NAME);
  await api.from("staff_profiles").delete().eq("full_name", STAFF_NAME);
  await api.from("food_expenses").delete().like("title", `%${ITEM_NAME}%`);
  if (residentId) {
    const { data: alloc } = await api.from("bed_allocations").select("id").eq("resident_id", residentId).eq("status", "active").maybeSingle();
    if (alloc) await api.rpc("end_allocation", { p_allocation_id: alloc.id, p_mark_left: true, p_reason: "E2E operations test cleanup" });
  }
});

test.describe("kitchen, menus, inventory, facilities, maintenance, visitors & staff (phase 7)", () => {
  test("creates a meal plan, assigns subscription, marks meal attendance, and logs food expense", async ({ page }) => {
    await page.goto("/kitchen");
    await expect(page.getByRole("heading", { name: "Kitchen & Mess", level: 1 })).toBeVisible();

    await page.getByRole("tab", { name: /Meal plans/i }).click();
    await page.getByRole("button", { name: "New meal plan" }).click();
    await dialog(page).getByLabel("Plan name").fill(PLAN_NAME);
    await dialog(page).getByLabel("Monthly price").fill("3600");
    await dialog(page).getByRole("button", { name: "Create plan" }).click();
    await toast(page, "Meal plan created");

    await page.getByRole("button", { name: "Assign meal plan" }).click();
    await pickCombo(page, dialog(page), 0, new RegExp(RES_NAME));
    await pickCombo(page, dialog(page), 1, new RegExp(PLAN_NAME));
    await dialog(page).getByRole("button", { name: "Assign" }).click();
    await toast(page, "Meal plan assigned");

    await page.getByRole("tab", { name: "Meal attendance" }).click();
    const row = page.getByRole("row").filter({ hasText: RES_NAME }).first();
    await row.getByRole("button", { name: "Mark served" }).click();
    await toast(page, "Meal attendance updated");
    await expect(row.getByRole("button", { name: "Served" })).toBeVisible();

    await page.getByRole("button", { name: "Log food expense" }).click();
    await dialog(page).getByLabel("Description").fill(`E2E Dairy ${stamp}`);
    await dialog(page).getByLabel("Amount").fill("850");
    await dialog(page).getByRole("button", { name: "Save expense" }).click();
    await toast(page, "Food expense recorded");
  });

  test("sets a daily meal on the weekly food menu", async ({ page }) => {
    await page.goto("/menu");
    await expect(page.getByRole("heading", { name: "Weekly Food Menu", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Set meal" }).click();
    await dialog(page).getByLabel("Main menu items").fill(`E2E Rajma Chawal ${stamp}`);
    await dialog(page).getByLabel("Veg special (optional)").fill("Paneer Bhurji");
    await dialog(page).getByRole("button", { name: "Save menu" }).click();
    await toast(page, /menu saved/i);
    await expect(page.getByText(`E2E Rajma Chawal ${stamp}`).first()).toBeVisible();
  });

  test("tracks inventory stock, low-stock alerts, and stock ledger", async ({ page }) => {
    await page.goto("/inventory");
    await expect(page.getByRole("heading", { name: "Kitchen Inventory", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Add item" }).click();
    await dialog(page).getByLabel("Item name").fill(ITEM_NAME);
    await dialog(page).getByLabel("Opening qty").fill("5");
    await dialog(page).getByLabel("Reorder at").fill("10");
    await dialog(page).getByLabel("Unit cost").fill("45");
    await dialog(page).getByRole("button", { name: "Add item" }).click();
    await toast(page, "Item added");

    const row = page.getByRole("row").filter({ hasText: ITEM_NAME }).first();
    await expect(row).toContainText(/critical/i);

    await row.getByRole("button", { name: "Stock in" }).click();
    await dialog(page).getByLabel(/Quantity/i).fill("20");
    await dialog(page).getByRole("button", { name: "Save movement" }).click();
    await toast(page, "Stock updated");
    await expect(row).toContainText("25 kg");

    await page.getByRole("tab", { name: /Stock ledger/i }).click();
    await expect(page.getByRole("row").filter({ hasText: ITEM_NAME }).first()).toBeVisible();
  });

  test("configures facilities and amenities per branch", async ({ page }) => {
    await page.goto("/facilities");
    await expect(page.getByRole("heading", { name: "Facilities & Amenities", level: 1 })).toBeVisible();
    await page.getByRole("tab", { name: /Room amenities/i }).click();
    await expect(page.getByText("Room amenities catalogue")).toBeVisible();
    await page.getByRole("tab", { name: /Common facilities/i }).click();
    await expect(page.getByRole("table").first()).toBeVisible();
  });

  test("runs maintenance request lifecycle from open to closed", async ({ page }) => {
    await page.goto("/maintenance");
    await expect(page.getByRole("heading", { name: "Maintenance & Complaints", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "New request" }).click();
    await dialog(page).getByLabel("Title").fill(MAINT_TITLE);
    await dialog(page).getByLabel("Description").fill("Ceiling fan regulator is faulty.");
    await dialog(page).getByRole("button", { name: "Submit" }).click();
    await toast(page, "Maintenance request created");

    const row = page.getByRole("row").filter({ hasText: MAINT_TITLE }).first();
    await row.getByRole("button", { name: "View ticket" }).click();

    await dialog(page).getByRole("button", { name: "Assign" }).click();
    await toast(page, "Assigned to staff");

    // Reopen ticket to resolve & close
    await row.getByRole("button", { name: "View ticket" }).click();
    await pickCombo(page, dialog(page), 1, "Resolved");
    await dialog(page).getByPlaceholder(/Progress update/i).fill("Replaced fan regulator");
    await dialog(page).getByRole("button", { name: "Save update" }).click();
    await toast(page, "Maintenance ticket updated");

    await row.getByRole("button", { name: "View ticket" }).click();
    await dialog(page).getByPlaceholder(/Progress update/i).fill("Verified working with resident");
    await dialog(page).getByRole("button", { name: "Save update" }).click();
    await toast(page, "Maintenance ticket updated");
    await expect(row).toContainText(/closed/i);
  });

  test("registers visitor check-in, views QR pass, and checks visitor out", async ({ page }) => {
    await page.goto("/visitors");
    await expect(page.getByRole("heading", { name: "Visitor Register", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Register visitor" }).click();
    await dialog(page).getByLabel("Visitor name").fill(VIS_NAME);
    await dialog(page).getByLabel("Mobile number").fill(uniquePhone("91"));
    await dialog(page).getByLabel("Purpose").fill("Delivering parcel");
    await dialog(page).getByRole("button", { name: "Check in & issue pass" }).click();
    await toast(page, /Visitor checked in/i);

    const row = page.getByRole("row").filter({ hasText: VIS_NAME }).first();
    await row.getByRole("button", { name: "Pass" }).click();
    await expect(dialog(page).getByRole("img")).toBeVisible();
    await page.keyboard.press("Escape");

    await row.getByRole("button", { name: "Check out" }).click();
    await toast(page, "Visitor checked out");

    await page.getByRole("tab", { name: /All register/i }).click();
    await expect(page.getByRole("row").filter({ hasText: VIS_NAME }).first()).toContainText(/checked out/i);
  });

  test("creates a staff profile and schedules a shift", async ({ page }) => {
    await page.goto("/staff");
    await expect(page.getByRole("heading", { name: "Staff Management", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Add staff profile" }).click();
    await dialog(page).getByLabel("Full name").fill(STAFF_NAME);
    await dialog(page).getByLabel("Designation").fill("Night Supervisor");
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await toast(page, "Staff profile created");

    await page.getByRole("button", { name: "Schedule shift" }).click();
    await pickCombo(page, dialog(page), 1, new RegExp(STAFF_NAME));
    await dialog(page).getByRole("button", { name: "Schedule" }).click();
    await toast(page, "Shift scheduled");

    await page.getByRole("tab", { name: /Shifts & attendance/i }).click();
    await expect(page.getByRole("row").filter({ hasText: STAFF_NAME }).first()).toBeVisible();
  });
});
