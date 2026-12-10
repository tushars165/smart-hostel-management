import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDb, createUser, q, rpc, type TestUser } from "./db-harness";

let db: PGlite;
let ownerA: TestUser, ownerB: TestUser, accountant: TestUser, adminH1: TestUser, adminH2: TestUser, warden: TestUser;
let residentUser: TestUser, guardianUser: TestUser;
let orgA: string, h1: string, h2: string, room101: string, room201: string;
let priya: string, rahul: string, guardianId: string;
let rentCat: string, elecCat: string, foodCat: string, discountCat: string, gst: string;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 86400000));
const monthStart = () => { const d = new Date(); return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))); };

async function inviteAndAccept(org: string, by: TestUser, user: TestUser, role: string, hostel?: string) {
  const inv = await rpc<{ token: string }>(db, by, "create_invitation", {
    p_org: org, p_email: user.email, p_role_key: role, ...(hostel ? { p_hostel_id: hostel } : {}),
  });
  await rpc(db, user, "accept_invitation", { p_token: inv.token });
}
async function createHostel(user: TestUser, org: string, name: string, code: string) {
  return (await q<{ id: string }>(db, user,
    `insert into public.hostels (organization_id, name, code, total_floors) values ($1, $2, $3, 1) returning id`, [org, name, code]))[0].id;
}
async function createRoom(user: TestUser, org: string, hostel: string, number: string) {
  const floor = (await db.query<{ id: string }>(`select id from public.floors where hostel_id = $1`, [hostel])).rows[0].id;
  return (await q<{ id: string }>(db, user,
    `insert into public.rooms (organization_id, hostel_id, floor_id, room_number, sharing, capacity, monthly_rent, security_deposit)
     values ($1, $2, $3, $4, 'double', 2, 9300, 15000) returning id`, [org, hostel, floor, number]))[0].id;
}
const bedOf = async (room: string, label = "A") =>
  (await db.query<{ id: string }>(`select id from public.beds where room_id = $1 and label = $2`, [room, label])).rows[0].id;
const cat = async (kind: string) =>
  (await db.query<{ id: string }>(`select id from public.fee_categories where organization_id = $1 and kind = $2 and is_system`, [orgA, kind])).rows[0].id;
const invoice = async (id: string) => (await db.query<any>(
  `select invoice_number, status, subtotal::float, discount_total::float, tax_total::float, late_fee_total::float, total::float,
          amount_paid::float, balance::float, escalation from public.invoices where id = $1`, [id])).rows[0];

beforeAll(async () => {
  db = await createTestDb();
  [ownerA, ownerB, accountant, adminH1, adminH2, warden, residentUser, guardianUser] = await Promise.all([
    "owner.a", "owner.b", "accounts", "admin.h1", "admin.h2", "warden", "priya", "father",
  ].map((n) => createUser(db, `${n}@example.com`)));
  orgA = await rpc<string>(db, ownerA, "create_organization", { p_name: "Sunrise Hostels", p_slug: "sunrise" });
  await rpc<string>(db, ownerB, "create_organization", { p_name: "Lakeview", p_slug: "lakeview" });
  await db.query(`update public.subscriptions set plan_id = (select id from public.plans where code = 'professional') where organization_id = $1`, [orgA]);
  h1 = await createHostel(ownerA, orgA, "Chandigarh", "CHD-1");
  h2 = await createHostel(ownerA, orgA, "Mohali", "MOH-1");
  room101 = await createRoom(ownerA, orgA, h1, "101");
  room201 = await createRoom(ownerA, orgA, h2, "201");
  await inviteAndAccept(orgA, ownerA, accountant, "accountant");
  await inviteAndAccept(orgA, ownerA, adminH1, "hostel_admin", h1);
  await inviteAndAccept(orgA, ownerA, adminH2, "hostel_admin", h2);
  await inviteAndAccept(orgA, ownerA, warden, "warden", h1);

  // Priya moved in on the 1st of this month; Rahul mid-month (prorated) unless today is the 1st.
  const reg = (name: string, phone: string, bed: string, start: string, guardian?: object) => rpc<any>(db, adminH1, "register_resident", {
    p_org: orgA, p_hostel_id: h1, p_profile: JSON.stringify({ full_name: name, phone, email: `${name.split(" ")[0].toLowerCase()}@example.com` }),
    p_bed_id: bed, p_start_date: start, ...(guardian ? { p_guardian: JSON.stringify(guardian) } : {}),
  });
  const p = await reg("Priya Sharma", "9000000001", await bedOf(room101, "A"), monthStart(),
    { full_name: "Rajesh Sharma", phone: "9000000099", email: "father@example.com", relationship: "Father" });
  priya = p.resident_id; guardianId = p.guardian_id;
  rahul = (await reg("Rahul Verma", "9000000002", await bedOf(room101, "B"), monthStart())).resident_id;

  [rentCat, elecCat, foodCat, discountCat] = await Promise.all(["rent", "electricity", "food", "discount"].map(cat));
});

describe("configuration", () => {
  it("every organization starts with charge categories and billing settings, but no tax rates", async () => {
    const cats = await q<{ kind: string }>(db, accountant, `select kind from public.fee_categories where organization_id = $1 order by kind`, [orgA]);
    expect(cats.map((c) => c.kind).sort()).toEqual(["rent", "electricity", "water", "food", "laundry", "maintenance", "misc", "late_fee", "discount"].sort());
    expect(await q(db, accountant, `select 1 from public.tax_rates where organization_id = $1`, [orgA])).toHaveLength(0);
    expect(await q(db, accountant, `select invoice_day, due_in_days from public.billing_settings where organization_id = $1`, [orgA]))
      .toEqual([{ invoice_day: 1, due_in_days: 5 }]);
  });

  it("tax rates and categories are set by organization-wide finance staff only", async () => {
    gst = (await q<{ id: string }>(db, accountant,
      `insert into public.tax_rates (organization_id, name, rate_percent) values ($1, 'GST 18%', 18) returning id`, [orgA]))[0].id;
    await expect(q(db, adminH1, `insert into public.tax_rates (organization_id, name, rate_percent) values ($1, 'X', 5)`, [orgA]))
      .rejects.toThrow(/row-level security/);
    await q(db, accountant, `update public.fee_categories set tax_rate_id = $1 where id = $2`, [gst, elecCat]);
    await expect(q(db, ownerB, `update public.fee_categories set default_amount = 1 where id = $1 returning id`, [elecCat])).resolves.toEqual([]);
  });

  it("branch admins set recurring charges for their own branch only", async () => {
    await q(db, adminH1, `insert into public.rent_structures (organization_id, hostel_id, fee_category_id, amount) values ($1, $2, $3, 2500)`, [orgA, h1, foodCat]);
    await expect(q(db, adminH2, `insert into public.rent_structures (organization_id, hostel_id, fee_category_id, amount) values ($1, $2, $3, 1)`, [orgA, h1, foodCat]))
      .rejects.toThrow(/row-level security/);
  });
});

describe("invoices", () => {
  let monthly: { id: string }[];

  it("generates one monthly invoice per resident with rent and recurring charges, and never twice", async () => {
    const r = await rpc<any>(db, adminH1, "generate_monthly_invoices", { p_org: orgA, p_hostel_id: h1 });
    expect(r).toMatchObject({ created: 2, skipped: 0 });
    monthly = await q(db, adminH1, `select id from public.invoices where resident_id = $1 and kind = 'monthly'`, [priya]);
    const inv = await invoice(monthly[0].id);
    expect(inv.invoice_number).toMatch(/^INV-\d{4}-\d{5}$/);
    expect(inv).toMatchObject({ status: "issued", subtotal: 11800, total: 11800 });
    const again = await rpc<any>(db, adminH1, "generate_monthly_invoices", { p_org: orgA, p_hostel_id: h1 });
    expect(again).toMatchObject({ created: 0, skipped: 2 });
    await expect(rpc(db, adminH2, "generate_monthly_invoices", { p_org: orgA, p_hostel_id: h1 })).rejects.toThrow(/cannot bill/);
  });

  it("computes line discounts, taxes and discount lines", async () => {
    const id = await rpc<string>(db, adminH1, "create_invoice", {
      p_resident_id: priya, p_due_date: daysAgo(-10),
      p_items: JSON.stringify([
        { fee_category_id: elecCat, description: "Electricity Nov", unit_price: 1000, discount: 100 },
        { fee_category_id: discountCat, description: "Festival discount", unit_price: 50 },
      ]),
    });
    const draft = await invoice(id);
    expect(draft).toMatchObject({ status: "draft", subtotal: 1000, discount_total: 150, tax_total: 162, total: 1012 });
    expect(draft.invoice_number).toMatch(/^DRAFT-/);
    // Residents never see drafts.
    const number = await rpc<string>(db, adminH1, "issue_invoice", { p_invoice_id: id });
    expect(number).toMatch(/^INV-\d{4}-00003$/);
  });

  it("invoices can't be written directly, only through functions", async () => {
    await expect(q(db, ownerA, `insert into public.invoices (organization_id, hostel_id, resident_id, invoice_number, due_date) values ($1, $2, $3, 'X', current_date)`, [orgA, h1, priya]))
      .rejects.toThrow(/permission denied/);
    await expect(q(db, ownerA, `update public.invoices set total = 0 where resident_id = $1`, [priya])).rejects.toThrow(/permission denied/);
    await expect(q(db, ownerA, `delete from public.payments`)).rejects.toThrow(/permission denied/);
  });

  it("a cancelled invoice needs a reason and can't have payments", async () => {
    const id = await rpc<string>(db, adminH1, "create_invoice", {
      p_resident_id: rahul, p_due_date: daysAgo(-5), p_issue: true, p_items: JSON.stringify([{ fee_category_id: foodCat, unit_price: 300 }]),
    });
    await expect(rpc(db, adminH1, "cancel_invoice", { p_invoice_id: id, p_reason: "" })).rejects.toThrow(/reason/);
    await rpc(db, adminH1, "cancel_invoice", { p_invoice_id: id, p_reason: "Raised by mistake" });
    expect((await invoice(id)).status).toBe("cancelled");
  });
});

describe("payments", () => {
  let inv1: string;
  beforeAll(async () => {
    inv1 = (await q<{ id: string }>(db, ownerA, `select id from public.invoices where resident_id = $1 and kind = 'monthly'`, [priya]))[0].id;
  });

  it("partial then full payment moves the invoice to partially paid and paid", async () => {
    const p1 = await rpc<any>(db, adminH1, "record_payment", {
      p_resident_id: priya, p_amount: 5000, p_method: "cash", p_invoice_ids: `{${inv1}}`,
    });
    expect(p1.receipt_number).toMatch(/^RCPT-\d{4}-00001$/);
    expect(await invoice(inv1)).toMatchObject({ status: "partially_paid", amount_paid: 5000, balance: 6800 });
    await rpc(db, adminH1, "record_payment", { p_resident_id: priya, p_amount: 6800, p_method: "upi", p_reference: "UPI123", p_invoice_ids: `{${inv1}}` });
    expect(await invoice(inv1)).toMatchObject({ status: "paid", balance: 0 });
  });

  it("refuses duplicates: a retried request returns the same payment, a reused UPI reference is rejected", async () => {
    const args = { p_resident_id: priya, p_amount: 100, p_method: "cash", p_idempotency_key: "form-123" };
    const a = await rpc<any>(db, adminH1, "record_payment", args);
    const b = await rpc<any>(db, adminH1, "record_payment", args);
    expect(b).toMatchObject({ payment_id: a.payment_id, duplicate: true });
    await expect(rpc(db, adminH1, "record_payment", { p_resident_id: priya, p_amount: 50, p_method: "upi", p_reference: "upi123" }))
      .rejects.toThrow(/payments_unique_reference/);
    await expect(rpc(db, adminH1, "record_payment", { p_resident_id: priya, p_amount: 50, p_method: "upi" }))
      .rejects.toThrow(/transaction reference/);
  });

  it("overpayment becomes credit that pays the next invoice when it is issued", async () => {
    // Priya's open electricity invoice (1012) takes 100 from the retried cash payment above.
    const open = await q<any>(db, ownerA, `select id, balance::float from public.invoices where resident_id = $1 and status in ('issued','partially_paid')`, [priya]);
    expect(open).toHaveLength(1);
    expect(open[0].balance).toBe(912);
    const p = await rpc<any>(db, adminH1, "record_payment", { p_resident_id: priya, p_amount: 1500, p_method: "cash" });
    expect(p.credit).toBe(588);
    const next = await rpc<string>(db, adminH1, "create_invoice", {
      p_resident_id: priya, p_due_date: daysAgo(-10), p_issue: true, p_items: JSON.stringify([{ fee_category_id: foodCat, unit_price: 400 }]),
    });
    expect(await invoice(next)).toMatchObject({ status: "paid", amount_paid: 400 });
    expect((await q<any>(db, ownerA, `select unallocated::float from public.payments where id = $1`, [p.payment_id]))[0].unallocated).toBe(188);
  });

  it("only refund managers void payments; voiding reopens the invoice and keeps history", async () => {
    const pay = (await q<any>(db, ownerA, `select id from public.payments where reference = 'UPI123'`))[0].id;
    await expect(rpc(db, adminH1, "void_payment", { p_payment_id: pay, p_reason: "x" })).rejects.toThrow(/cannot void/);
    await rpc(db, accountant, "void_payment", { p_payment_id: pay, p_reason: "Bounced UPI" });
    expect(await invoice(inv1)).toMatchObject({ status: "partially_paid", amount_paid: 5000 });
    expect(await q(db, ownerA, `select status from public.payments where id = $1`, [pay])).toEqual([{ status: "voided" }]);
    await expect(rpc(db, adminH1, "cancel_invoice", { p_invoice_id: inv1, p_reason: "x" })).rejects.toThrow(/Void those payments/);
  });

  it("unused credit can be refunded, up to what is left", async () => {
    const pay = (await q<any>(db, ownerA, `select id from public.payments where unallocated > 0 and status = 'completed'`))[0].id;
    await expect(rpc(db, accountant, "refund_payment_credit", { p_payment_id: pay, p_amount: 1000, p_method: "cash", p_reason: "x" }))
      .rejects.toThrow(/up to/);
    const no = await rpc<string>(db, accountant, "refund_payment_credit", { p_payment_id: pay, p_amount: 188, p_method: "cash", p_reason: "Returned at desk" });
    expect(no).toMatch(/^RFD-\d{4}-00001$/);
  });

  it("branch staff can't take payments for another branch", async () => {
    await expect(rpc(db, adminH2, "record_payment", { p_resident_id: priya, p_amount: 10, p_method: "cash" })).rejects.toThrow(/cannot do this/);
    await expect(rpc(db, warden, "record_payment", { p_resident_id: priya, p_amount: 10, p_method: "cash" })).rejects.toThrow(/cannot do this/);
  });
});

describe("overdue, late fees and defaulters", () => {
  let late: string;

  it("past-due invoices are overdue; the daily job adds the late fee once and escalates", async () => {
    await q(db, ownerA, `update public.billing_settings set late_fee_type = 'fixed', late_fee_value = 200, late_fee_grace_days = 2 where organization_id = $1`, [orgA]);
    late = await rpc<string>(db, adminH1, "create_invoice", {
      p_resident_id: rahul, p_due_date: daysAgo(16), p_issue: true, p_items: JSON.stringify([{ fee_category_id: rentCat, unit_price: 9300 }]),
    });
    expect((await invoice(late)).status).toBe("overdue");
    await db.query(`select public.process_billing()`);
    await db.query(`select public.process_billing()`);
    expect(await invoice(late)).toMatchObject({ late_fee_total: 200, total: 9500, escalation: "admin" });
    await expect(q(db, ownerA, `select public.process_billing()`)).rejects.toThrow(/permission denied/);
  });

  it("lists defaulters with branch, room, guardian and reminders", async () => {
    await rpc(db, adminH1, "record_invoice_reminder", { p_invoice_id: late, p_channel: "call", p_note: "Promised Friday" });
    const list = await rpc<any[]>(db, accountant, "get_defaulters", { p_org: orgA });
    const rahulRow = list.find((d) => d.full_name === "Rahul Verma");
    expect(rahulRow).toMatchObject({ hostel_name: "Chandigarh", room: "Room 101 · Bed B", pending: 9500, days_overdue: 16, reminders: 1, escalation: "admin" });
    expect(await rpc<any[]>(db, adminH2, "get_defaulters", { p_org: orgA, p_hostel_id: h2 })).toEqual([]);
    await expect(rpc(db, warden, "get_defaulters", { p_org: orgA })).rejects.toThrow(/cannot view finance/);
  });

  it("waiving the late fee needs a reason; paying in full removes the resident from defaulters", async () => {
    const fee = (await q<any>(db, ownerA, `select id from public.late_fees where invoice_id = $1`, [late]))[0].id;
    await expect(rpc(db, adminH1, "waive_late_fee", { p_late_fee_id: fee, p_reason: "" })).rejects.toThrow(/reason/);
    await rpc(db, adminH1, "waive_late_fee", { p_late_fee_id: fee, p_reason: "First delay" });
    expect(await invoice(late)).toMatchObject({ late_fee_total: 0, total: 9300 });
    await db.query(`select public.process_billing()`);
    expect((await invoice(late)).late_fee_total).toBe(0);  // not re-applied after waiving

    const rahulOpen = await q<any>(db, ownerA, `select coalesce(sum(balance), 0)::float s from public.invoices where resident_id = $1 and status in ('issued','partially_paid','overdue')`, [rahul]);
    await rpc(db, adminH1, "record_payment", { p_resident_id: rahul, p_amount: rahulOpen[0].s, p_method: "cash" });
    const list = await rpc<any[]>(db, accountant, "get_defaulters", { p_org: orgA });
    expect(list.find((d) => d.full_name === "Rahul Verma")).toBeUndefined();
    expect((await invoice(late)).escalation).toBe("none");
  });
});

describe("security deposits", () => {
  let dep: string;

  it("each new stay opens a deposit for the room's amount", async () => {
    const rows = await q<any>(db, accountant, `select id, amount_required::float, status from public.security_deposits where resident_id = $1`, [priya]);
    expect(rows).toEqual([{ id: expect.any(String), amount_required: 15000, status: "pending" }]);
    dep = rows[0].id;
  });

  it("collects the deposit, never more than required", async () => {
    await rpc(db, adminH1, "record_deposit_payment", { p_deposit_id: dep, p_amount: 15000, p_method: "bank_transfer", p_reference: "NEFT77" });
    await expect(rpc(db, adminH1, "record_deposit_payment", { p_deposit_id: dep, p_amount: 1, p_method: "cash" })).rejects.toThrow(/still due/);
    expect(await q(db, ownerA, `select status, amount_collected::float from public.security_deposits where id = $1`, [dep]))
      .toEqual([{ status: "held", amount_collected: 15000 }]);
  });

  it("transfers keep the same deposit", async () => {
    const alloc = (await q<any>(db, ownerA, `select id from public.bed_allocations where resident_id = $1 and status = 'active'`, [priya]))[0].id;
    await rpc(db, ownerA, "transfer_allocation", { p_allocation_id: alloc, p_new_bed_id: await bedOf(room201, "A") });
    const rows = await q<any>(db, ownerA, `select hostel_id from public.security_deposits where resident_id = $1`, [priya]);
    expect(rows).toEqual([{ hostel_id: h2 }]);
  });

  it("settles at move-out: deductions, unpaid dues from the deposit, refund of the rest", async () => {
    await expect(rpc(db, ownerA, "settle_deposit", { p_deposit_id: dep })).rejects.toThrow(/End the bed allocation/);
    const alloc = (await q<any>(db, ownerA, `select id from public.bed_allocations where resident_id = $1 and status = 'active'`, [priya]))[0].id;
    await rpc(db, ownerA, "end_allocation", { p_allocation_id: alloc, p_mark_left: true });
    const due = (await q<any>(db, ownerA, `select coalesce(sum(balance),0)::float s from public.invoices where resident_id = $1 and status in ('issued','partially_paid','overdue')`, [priya]))[0].s;
    expect(due).toBeGreaterThan(0);
    await expect(rpc(db, ownerA, "settle_deposit", { p_deposit_id: dep, p_deduction: 500 })).rejects.toThrow(/Explain/);
    await expect(rpc(db, ownerA, "settle_deposit", { p_deposit_id: dep, p_deduction: 500, p_deduction_notes: "Broken chair" })).rejects.toThrow(/refund/);
    const r = await rpc<any>(db, ownerA, "settle_deposit", {
      p_deposit_id: dep, p_deduction: 500, p_deduction_notes: "Broken chair", p_refund_method: "upi", p_refund_reference: "UPIREF9",
    });
    expect(r).toMatchObject({ deducted: 500, adjusted: due, refunded: 15000 - 500 - due });
    const open = await q(db, ownerA, `select 1 from public.invoices where resident_id = $1 and status in ('issued','partially_paid','overdue')`, [priya]);
    expect(open).toHaveLength(0);
    await expect(rpc(db, ownerA, "settle_deposit", { p_deposit_id: dep })).rejects.toThrow(/already settled/);
  });
});

describe("who sees finance", () => {
  it("other organizations and staff without finance access see nothing", async () => {
    expect(await q(db, ownerB, `select 1 from public.invoices`)).toHaveLength(0);
    expect(await q(db, ownerB, `select 1 from public.payments`)).toHaveLength(0);
    expect(await q(db, warden, `select 1 from public.invoices`)).toHaveLength(0);
    expect(await q(db, adminH2, `select distinct hostel_id from public.invoices`)).toEqual([]);
  });

  it("a resident sees their own issued invoices and payments; a verified guardian sees rent status", async () => {
    const r = (await q<any>(db, ownerA, `select id from public.residents where id = $1`, [rahul]))[0].id;
    const tok = await rpc<{ token: string }>(db, adminH1, "invite_resident_portal", { p_resident_id: r, p_email: residentUser.email });
    await rpc(db, residentUser, "accept_invitation", { p_token: tok.token });
    const mine = await q<any>(db, residentUser, `select distinct resident_id from public.invoices`);
    expect(mine).toEqual([{ resident_id: rahul }]);
    const fin = await rpc<any[]>(db, residentUser, "get_resident_finance");
    expect(fin[0].outstanding).toBeGreaterThanOrEqual(0);
    expect(fin[0].payments.length).toBeGreaterThan(0);

    const gtok = await rpc<{ token: string }>(db, ownerA, "invite_guardian_portal", { p_guardian_id: guardianId });
    await rpc(db, guardianUser, "accept_invitation", { p_token: gtok.token });
    // Rahul has no guardian; Priya (the guardian's ward) has left, so nothing is shown.
    expect(await rpc(db, guardianUser, "get_guardian_finance")).toEqual([]);
    await rpc(db, adminH1, "link_guardian", { p_resident_id: rahul, p_guardian_id: guardianId, p_relationship: "Uncle" });
    expect(await rpc(db, guardianUser, "get_guardian_finance")).toEqual([]);  // not verified yet
    await rpc(db, adminH1, "set_guardian_verification", { p_guardian_id: guardianId, p_status: "verified", p_method: "ID at desk" });
    const g = await rpc<any[]>(db, guardianUser, "get_guardian_finance");
    expect(g.map((x) => x.full_name)).toEqual(["Rahul Verma"]);
    expect(await q(db, guardianUser, `select 1 from public.invoices`)).toHaveLength(0);
  });

  it("the finance summary is scoped to branches the caller can see", async () => {
    const all = await rpc<any>(db, accountant, "get_finance_summary", { p_org: orgA });
    expect(all.monthly).toHaveLength(12);
    expect(all.month_collected).toBeGreaterThan(0);
    await expect(rpc(db, warden, "get_finance_summary", { p_org: orgA })).rejects.toThrow(/cannot view finance/);
    const h2only = await rpc<any>(db, adminH2, "get_finance_summary", { p_org: orgA });
    expect(h2only.month_billed).toBe(0);
  });
});

describe("resident directory for finance staff", () => {
  it("gives accountants names and rooms without opening the residents table", async () => {
    expect(await q(db, accountant, `select 1 from public.residents`)).toHaveLength(0);
    const dir = await q<any>(db, accountant, `select * from public.get_resident_directory($1)`, [orgA]);
    expect(dir.map((r) => r.full_name).sort()).toEqual(["Priya Sharma", "Rahul Verma"]);
    expect(Object.keys(dir[0])).not.toContain("medical_notes");
    expect(dir.find((r) => r.full_name === "Rahul Verma")).toMatchObject({ room: "Room 101 · Bed B", has_active_bed: true });
    expect(await q(db, adminH2, `select * from public.get_resident_directory($1)`, [orgA])).toHaveLength(1); // Priya moved to Mohali
    expect(await q(db, ownerB, `select * from public.get_resident_directory($1)`, [orgA])).toHaveLength(0);
    expect(await q(db, warden, `select full_name from public.get_resident_directory($1, null, null, false)`, [orgA])).toEqual([{ full_name: "Rahul Verma" }]);
  });
});
