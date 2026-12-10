import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDb, createUser, q, rpc, type TestUser } from "./db-harness";

let db: PGlite;
let ownerA: TestUser, ownerB: TestUser, accountant: TestUser, guardH2: TestUser;
let priyaUser: TestUser, guardianUser: TestUser;
let orgA: string, orgB: string, h1: string, h2: string;
let priya: string, guardianId: string;

async function inviteAndAccept(org: string, by: TestUser, user: TestUser, role: string, hostel?: string) {
  const inv = await rpc<{ token: string }>(db, by, "create_invitation", {
    p_org: org, p_email: user.email, p_role_key: role, ...(hostel ? { p_hostel_id: hostel } : {}),
  });
  await rpc(db, user, "accept_invitation", { p_token: inv.token });
}

async function createHostel(user: TestUser, org: string, name: string, code: string) {
  return (await q<{ id: string }>(db, user,
    `insert into public.hostels (organization_id, name, code, total_floors) values ($1, $2, $3, 1) returning id`,
    [org, name, code]))[0].id;
}

async function createRoom(user: TestUser, org: string, hostel: string, number: string) {
  const floor = (await db.query<{ id: string }>(`select id from public.floors where hostel_id = $1`, [hostel])).rows[0].id;
  return (await q<{ id: string }>(db, user,
    `insert into public.rooms (organization_id, hostel_id, floor_id, room_number, sharing, capacity, monthly_rent, security_deposit)
     values ($1, $2, $3, $4, 'double', 2, 9000, 15000) returning id`, [org, hostel, floor, number]))[0].id;
}

const bedOf = async (room: string, label = "A") =>
  (await db.query<{ id: string }>(`select id from public.beds where room_id = $1 and label = $2`, [room, label])).rows[0].id;

beforeAll(async () => {
  db = await createTestDb();
  [ownerA, ownerB, accountant, guardH2, priyaUser, guardianUser] = await Promise.all([
    "owner.a", "owner.b", "accounts", "guard.h2", "priya", "father",
  ].map((n) => createUser(db, `${n}@example.com`)));

  orgA = await rpc<string>(db, ownerA, "create_organization", { p_name: "Sunrise Hostels", p_slug: "sunrise" });
  orgB = await rpc<string>(db, ownerB, "create_organization", { p_name: "Lakeview", p_slug: "lakeview" });
  await db.query(`update public.subscriptions set plan_id = (select id from public.plans where code = 'professional') where organization_id in ($1, $2)`, [orgA, orgB]);

  h1 = await createHostel(ownerA, orgA, "Chandigarh", "CHD-1");
  h2 = await createHostel(ownerA, orgA, "Mohali", "MOH-1");
  const r101 = await createRoom(ownerA, orgA, h1, "101");
  await createRoom(ownerA, orgA, h2, "201");

  await inviteAndAccept(orgA, ownerA, accountant, "accountant");
  await inviteAndAccept(orgA, ownerA, guardH2, "security_guard", h2);

  const pRes = await rpc<any>(db, ownerA, "register_resident", {
    p_org: orgA, p_hostel_id: h1,
    p_profile: JSON.stringify({ full_name: "Priya Sharma", phone: "9000000001", email: "priya@example.com" }),
    p_bed_id: await bedOf(r101, "A"), p_start_date: new Date().toISOString().slice(0, 10),
    p_guardian: JSON.stringify({ full_name: "Rajesh Sharma", phone: "9000000099", email: "father@example.com", relationship: "Father" }),
  });
  priya = pRes.resident_id;
  guardianId = pRes.guardian_id;

  const priyaInv = await rpc<{ token: string }>(db, ownerA, "invite_resident_portal", { p_resident_id: priya });
  await rpc(db, priyaUser, "accept_invitation", { p_token: priyaInv.token });

  const guardInv = await rpc<{ token: string }>(db, ownerA, "invite_guardian_portal", { p_guardian_id: guardianId });
  await rpc(db, guardianUser, "accept_invitation", { p_token: guardInv.token });
  await rpc(db, ownerA, "set_guardian_verification", {
    p_guardian_id: guardianId, p_status: "verified", p_method: "in_person",
  });
});

describe("notifications, automations, idempotency & retries", () => {
  it("seeds automation rules and delivers event-driven & scheduled notifications idempotently", async () => {
    const rules = await q<{ event_key: string }>(db, ownerA,
      `select event_key from public.automation_rules where organization_id = $1`, [orgA]);
    expect(rules.length).toBeGreaterThanOrEqual(19);

    // Leave submission triggers verified guardian notification
    await rpc(db, priyaUser, "submit_leave_request", {
      p_resident_id: priya, p_leave_type: "home_visit", p_reason: "Weekend",
      p_destination: "Home", p_departure_time: new Date(Date.now() + 3600_000).toISOString(),
      p_expected_return: new Date(Date.now() + 24 * 3600_000).toISOString(),
      p_contact_during_leave: "9000000001",
    });

    const gNotifs = await q<{ title: string; read_at: string | null }>(db, guardianUser,
      `select title, read_at from public.notifications where user_id = $1`, [guardianUser.id]);
    expect(gNotifs.some((n) => n.title.includes("Leave approval needed"))).toBe(true);

    const marked = await rpc<number>(db, guardianUser, "mark_notifications_read");
    expect(marked).toBeGreaterThanOrEqual(1);

    // Create low-stock item + 7-day overdue invoice -> process_notifications_and_automations runs idempotently
    await q(db, ownerA,
      `insert into public.inventory_items (organization_id, hostel_id, name, category, unit, current_qty, reorder_level)
       values ($1, $2, 'Milk', 'dairy', 'l', 2, 10)`, [orgA, h1]);

    const invId = await rpc<string>(db, accountant, "create_invoice", {
      p_resident_id: priya,
      p_items: JSON.stringify([{ description: "Monthly Rent", quantity: 1, unit_price: 9000 }]),
      p_due_date: new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10),
      p_issue: true,
    });
    expect(invId).toBeTruthy();

    const r1 = await db.query<{ result: { queued_events: number } }>(`select public.process_notifications_and_automations() as result`);
    expect(r1.rows[0].result.queued_events).toBeGreaterThan(0);

    const countBefore = (await db.query<{ cnt: string }>(`select count(*) as cnt from public.notification_logs where organization_id = $1`, [orgA])).rows[0].cnt;
    await db.query(`select public.process_notifications_and_automations()`);
    const countAfter = (await db.query<{ cnt: string }>(`select count(*) as cnt from public.notification_logs where organization_id = $1`, [orgA])).rows[0].cnt;
    expect(countAfter).toBe(countBefore);
  });

  it("handles notification delivery retries and marks permanent failure at max_attempts", async () => {
    const [queued] = await db.query<{ id: string }>(
      `select id from public.notification_logs where organization_id = $1 and channel = 'email' limit 1`, [orgA],
    ).then((r) => r.rows);
    expect(queued).toBeTruthy();

    const a1 = await rpc<any>(db, ownerA, "record_notification_delivery", {
      p_log_id: queued.id, p_success: false, p_error: "SMTP timeout",
    });
    expect(a1.status).toBe("retrying");
    expect(a1.attempts).toBe(1);
    expect(a1.next_retry_at).toBeTruthy();

    await rpc(db, ownerA, "record_notification_delivery", { p_log_id: queued.id, p_success: false, p_error: "Still failing" });
    const a3 = await rpc<any>(db, ownerA, "record_notification_delivery", { p_log_id: queued.id, p_success: false, p_error: "Final fail" });
    expect(a3.status).toBe("failed");
    expect(a3.attempts).toBe(3);
  });
});

describe("Razorpay order creation, HMAC signature verification & webhook settlement", () => {
  it("verifies HMAC-SHA256 signatures and captures invoice payments idempotently via service role", async () => {
    const [inv] = await q<{ id: string; balance: string }>(db, accountant,
      `select id, balance from public.invoices where resident_id = $1 limit 1`, [priya]);

    const order = await rpc<any>(db, priyaUser, "create_razorpay_order", {
      p_org: orgA, p_purpose: "invoice", p_invoice_id: inv.id,
    });
    expect(order.provider_order_id).toMatch(/^order_hh_/);
    expect(Number(order.amount)).toBe(Number(inv.balance));

    const secret = "test_rzp_secret_123";
    const paymentId = "pay_hh_test_999";
    const sig = createHmac("sha256", secret).update(`${order.provider_order_id}|${paymentId}`).digest("hex");

    const valid = await rpc<boolean>(db, ownerA, "verify_razorpay_signature", {
      p_order_id: order.provider_order_id, p_payment_id: paymentId, p_signature: sig, p_secret: secret,
    });
    expect(valid).toBe(true);

    const invalid = await rpc<boolean>(db, ownerA, "verify_razorpay_signature", {
      p_order_id: order.provider_order_id, p_payment_id: paymentId, p_signature: "bad_sig", p_secret: secret,
    });
    expect(invalid).toBe(false);

    // Clients cannot invoke process_razorpay_capture directly
    await expect(rpc(db, priyaUser, "process_razorpay_capture", {
      p_provider_order_id: order.provider_order_id, p_provider_payment_id: paymentId, p_signature: sig,
    })).rejects.toThrow(/permission denied/i);

    // Server / webhook (service_role) settles invoice idempotently
    const cap1 = (await db.query<{ res: any }>(
      `select public.process_razorpay_capture($1, $2, $3) as res`,
      [order.provider_order_id, paymentId, sig],
    )).rows[0].res;
    expect(cap1.duplicate).toBe(false);
    expect(cap1.status).toBe("captured");

    const cap2 = (await db.query<{ res: any }>(
      `select public.process_razorpay_capture($1, $2, $3) as res`,
      [order.provider_order_id, paymentId, sig],
    )).rows[0].res;
    expect(cap2.duplicate).toBe(true);

    const [paidInv] = await q<{ status: string; balance: string }>(db, accountant,
      `select status, balance from public.invoices where id = $1`, [inv.id]);
    expect(paidInv.status).toBe("paid");
    expect(Number(paidInv.balance)).toBe(0);
  });

  it("upgrades organization subscription via Razorpay checkout when plan price is configured", async () => {
    await db.query(`update public.plans set price_monthly = 2999 where code = 'enterprise'`);
    const order = await rpc<any>(db, ownerA, "create_razorpay_order", {
      p_org: orgA, p_purpose: "subscription", p_plan_code: "enterprise", p_billing_cycle: "monthly",
    });
    expect(Number(order.amount)).toBe(2999);

    await db.query(`select public.process_razorpay_capture($1, $2, $3)`, [
      order.provider_order_id, "pay_sub_001", "sig_ok",
    ]);

    const overview = await rpc<any>(db, ownerA, "get_org_overview", { p_org: orgA });
    expect(overview.subscription.plan.code).toBe("enterprise");
    expect(overview.subscription.status).toBe("active");
  });
});

describe("reports dataset & global search", () => {
  it("generates reports and respects permissions & tenant boundaries", async () => {
    const occ = await rpc<any[]>(db, ownerA, "get_report_dataset", { p_org: orgA, p_report_key: "occupancy" });
    expect(occ.length).toBe(2);

    const col = await rpc<any[]>(db, accountant, "get_report_dataset", { p_org: orgA, p_report_key: "rent_collection" });
    expect(col.length).toBeGreaterThanOrEqual(1);

    // Guard on H2 lacks reports.view
    await expect(rpc(db, guardH2, "get_report_dataset", { p_org: orgA, p_report_key: "occupancy" }))
      .rejects.toThrow(/permission/i);

    // Org B cannot search Org A
    expect(await rpc<any[]>(db, ownerB, "global_search", { p_org: orgA, p_query: "Priya" }).catch(() => [])).toEqual([]);
    const hits = await rpc<any[]>(db, ownerA, "global_search", { p_org: orgA, p_query: "Priya" });
    expect(hits.some((h) => h.kind === "resident" && h.label.includes("Priya"))).toBe(true);
  });
});
