import { expect, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { OWNER, choose, stamp, toast, uniquePhone } from "./helpers";

// Phase 4 money flow against the demo organization. A throw-away resident
// ("E2E Finance …") is given a free bed through the API, then billed, paid,
// voided and has a deposit collected through the UI. At the end they move
// out and the deposit is settled, which clears what they still owe.
const NAME = `E2E Finance ${stamp}`;
const UTR = `E2EUTR${stamp}`;
let api: SupabaseClient;
let residentId = "";
let invoiceNumber = "";
let invoiceUrl = "";

test.describe.configure({ mode: "serial" });

const dialog = (page: Page) => page.getByRole("dialog");
const financeTab = async (page: Page) => {
  await page.goto(`/residents/${residentId}`);
  await page.getByRole("tab", { name: "Finance" }).click();
};
const recordPayment = async (page: Page, amount: string, method?: string, reference?: string) => {
  await page.getByRole("button", { name: "Record payment" }).first().click();
  await dialog(page).getByLabel("Amount").fill(amount);
  if (method) await choose(page, "Method", method);
  if (reference) await dialog(page).getByLabel(/reference/i).fill(reference);
  await dialog(page).getByRole("button", { name: "Record payment" }).click();
};

test.beforeAll(async () => {
  api = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { error: signInError } = await api.auth.signInWithPassword(OWNER);
  if (signInError) throw signInError;
  const { data: org } = await api.from("organizations").select("id").eq("name", "Demo Hostels").single();
  const { data: bed } = await api.from("beds").select("id, hostel_id").eq("organization_id", org!.id).eq("status", "available").limit(1).single();
  if (!bed) throw new Error("The demo organization has no free bed for the finance test");
  const { data, error } = await api.rpc("register_resident", {
    p_org: org!.id, p_hostel_id: bed.hostel_id, p_bed_id: bed.id, p_monthly_rent: 6000, p_security_deposit: 3000,
    p_profile: { full_name: NAME, phone: uniquePhone("95") },
  });
  if (error) throw error;
  residentId = (data as { resident_id: string }).resident_id;
});

test.afterAll(async () => {
  if (!residentId) return;
  const { data: alloc } = await api.from("bed_allocations").select("id").eq("resident_id", residentId).eq("status", "active").maybeSingle();
  if (alloc) await api.rpc("end_allocation", { p_allocation_id: alloc.id, p_mark_left: true, p_reason: "E2E finance test finished" });
  const { data: dep } = await api.from("security_deposits").select("id").eq("resident_id", residentId).neq("status", "settled").maybeSingle();
  if (dep) await api.rpc("settle_deposit", { p_deposit_id: dep.id, p_adjust_dues: true, p_refund_method: "cash" });
});

test.describe("rent, invoices and payments (phase 4)", () => {
  test("rent management shows billing figures and the charts", async ({ page }) => {
    await page.goto("/finance");
    await expect(page.getByRole("heading", { name: "Rent Management", level: 1 })).toBeVisible();
    await expect(page.getByText("Billed this month")).toBeVisible();
    await expect(page.getByText("Collected this month")).toBeVisible();
    await expect(page.getByText("Last 12 months")).toBeVisible();
    await expect(page.getByRole("button", { name: "Generate monthly invoices" })).toBeVisible();
  });

  test("an invoice is issued from the resident's finance tab", async ({ page }) => {
    await financeTab(page);
    await expect(page.getByText("No invoices yet.")).toBeVisible();
    await page.getByRole("button", { name: "New invoice" }).click();
    await expect(dialog(page).getByRole("button", { name: "Issue invoice" })).toBeDisabled();
    await choose(page, "Charge", "Electricity");
    await dialog(page).getByLabel("Description").fill("Electricity · E2E meter reading");
    await dialog(page).getByLabel("Amount").fill("1200");
    await expect(dialog(page).getByText("₹1,200.00")).toBeVisible();
    await dialog(page).getByRole("button", { name: "Issue invoice" }).click();
    await toast(page, "Invoice issued");
    const row = page.getByRole("row").filter({ hasText: /INV-\d{4}-\d{5}/ }).first();
    await expect(row).toContainText(/issued/i);
    invoiceNumber = (await row.getByRole("link").first().textContent())!.trim();
  });

  test("a part payment marks the invoice partially paid", async ({ page }) => {
    await financeTab(page);
    await recordPayment(page, "500");
    await toast(page, /Receipt .* recorded/);
    await expect(page.getByRole("row").filter({ hasText: invoiceNumber })).toContainText(/partially paid/i);
  });

  test("UPI needs a reference, pays the rest, and the same reference can't be used twice", async ({ page }) => {
    await financeTab(page);
    await page.getByRole("button", { name: "Record payment" }).first().click();
    await dialog(page).getByLabel("Amount").fill("700");
    await choose(page, "Method", "UPI");
    await expect(dialog(page).getByRole("button", { name: "Record payment" })).toBeDisabled();
    await dialog(page).getByLabel(/reference/i).fill(UTR);
    await dialog(page).getByRole("button", { name: "Record payment" }).click();
    await toast(page, /Receipt .* recorded/);
    await expect(page.getByRole("row").filter({ hasText: invoiceNumber }).getByText("paid", { exact: true })).toBeVisible();

    await recordPayment(page, "10", "UPI", UTR.toLowerCase());
    await toast(page, "already recorded");
  });

  test("the invoice page lists both payments and prints", async ({ page }) => {
    await financeTab(page);
    await page.getByRole("link", { name: invoiceNumber }).click();
    await expect(page.getByRole("heading", { name: invoiceNumber, level: 1 })).toBeVisible();
    invoiceUrl = page.url();
    await expect(page.getByText(/RCPT-\d{4}-\d{5}/)).toHaveCount(2);
    await expect(page.getByText("Paid in full.")).toBeVisible();
    await page.goto(`${invoiceUrl}/print`);
    await expect(page.getByText("Invoice", { exact: true })).toBeVisible();
    await expect(page.getByText(NAME)).toBeVisible();
    await expect(page.getByText("Electricity · E2E meter reading")).toBeVisible();
  });

  test("voiding the cash payment keeps it on record and reopens the invoice", async ({ page }) => {
    await page.goto("/payments");
    await page.getByPlaceholder("Receipt, reference or resident").fill(NAME);
    const cash = page.getByRole("row").filter({ hasText: "Cash" }).filter({ hasText: "₹500.00" });
    await expect(cash).toHaveCount(1);
    await cash.getByRole("button", { name: "Payment actions" }).click();
    await page.getByRole("menuitem", { name: "Void payment" }).click();
    await expect(dialog(page).getByRole("button", { name: "Void payment" })).toBeDisabled();
    await dialog(page).getByLabel("Reason").fill("E2E: recorded by mistake");
    await dialog(page).getByRole("button", { name: "Void payment" }).click();
    await toast(page, "Payment voided");
    await expect(cash).toContainText(/voided/i);
    await page.goto(invoiceUrl);
    await expect(page.getByText(/partially paid/i).first()).toBeVisible();
  });

  test("the deposit opened with the bed is collected", async ({ page }) => {
    await page.goto("/deposits");
    await page.getByPlaceholder("Resident").fill(NAME);
    const row = page.getByRole("row").filter({ hasText: NAME });
    await expect(row).toContainText(/pending/i);
    await expect(row).toContainText("₹3,000.00");
    await row.getByRole("button", { name: "Collect" }).click();
    await expect(dialog(page).getByLabel("Amount")).toHaveValue("3000");
    await dialog(page).getByRole("button", { name: "Record" }).click();
    await toast(page, /Receipt .* recorded/);
    await expect(row).toContainText(/held/i);
  });

  test("defaulters, billing settings and expenses pages load", async ({ page }) => {
    await page.goto("/defaulters");
    await expect(page.getByRole("heading", { name: "Defaulter Management", level: 1 })).toBeVisible();
    await expect(page.getByText("Overdue amount")).toBeVisible();

    await page.goto("/finance/settings");
    await expect(page.getByRole("heading", { name: "Billing settings", level: 1 })).toBeVisible();
    await expect(page.getByRole("cell", { name: /^Rent/ }).first()).toBeVisible();
    await expect(page.getByText("Recurring monthly charges")).toBeVisible();

    await page.goto("/expenses");
    await expect(page.getByRole("heading", { name: "Expenses", level: 1 })).toBeVisible();
  });

  test("an expense can be recorded and removed", async ({ page }) => {
    await page.goto("/expenses");
    await page.getByRole("button", { name: "Add expense" }).click();
    await choose(page, "Category", /Electricity|Repairs|Maintenance/);
    await dialog(page).getByLabel("Amount").fill("250");
    await dialog(page).getByLabel("Description").fill(`E2E expense ${stamp}`);
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await toast(page, "Expense saved");
    const row = page.getByRole("row").filter({ hasText: `E2E expense ${stamp}` });
    await expect(row).toContainText("₹250.00");
    await row.getByRole("button", { name: "Remove expense" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
    await toast(page, "Expense removed");
    await expect(row).toHaveCount(0);
  });
});
