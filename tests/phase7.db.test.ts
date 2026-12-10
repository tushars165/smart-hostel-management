import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDb, createUser, q, rpc, type TestUser } from "./db-harness";

let db: PGlite;
let ownerA: TestUser, ownerB: TestUser, adminH1: TestUser, kitchenH1: TestUser, maintH1: TestUser, guardH1: TestUser, guardH2: TestUser;
let priyaUser: TestUser;
let orgA: string, orgB: string, h1: string, h2: string, hB: string;
let priya: string, room101: string;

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
  [ownerA, ownerB, adminH1, kitchenH1, maintH1, guardH1, guardH2, priyaUser] = await Promise.all([
    "owner.a", "owner.b", "admin.h1", "kitchen.h1", "maint.h1", "guard.h1", "guard.h2", "priya",
  ].map((n) => createUser(db, `${n}@example.com`)));

  orgA = await rpc<string>(db, ownerA, "create_organization", { p_name: "Sunrise Hostels", p_slug: "sunrise" });
  orgB = await rpc<string>(db, ownerB, "create_organization", { p_name: "Lakeview", p_slug: "lakeview" });
  await db.query(`update public.subscriptions set plan_id = (select id from public.plans where code = 'professional') where organization_id in ($1, $2)`, [orgA, orgB]);

  h1 = await createHostel(ownerA, orgA, "Chandigarh", "CHD-1");
  h2 = await createHostel(ownerA, orgA, "Mohali", "MOH-1");
  hB = await createHostel(ownerB, orgB, "Delhi", "DEL-1");

  room101 = await createRoom(ownerA, orgA, h1, "101");
  await createRoom(ownerA, orgA, h2, "201");
  const rB01 = await createRoom(ownerB, orgB, hB, "101");

  await inviteAndAccept(orgA, ownerA, adminH1, "hostel_admin", h1);
  await inviteAndAccept(orgA, ownerA, kitchenH1, "kitchen_manager", h1);
  await inviteAndAccept(orgA, ownerA, maintH1, "maintenance_staff", h1);
  await inviteAndAccept(orgA, ownerA, guardH1, "security_guard", h1);
  await inviteAndAccept(orgA, ownerA, guardH2, "security_guard", h2);

  priya = (await rpc<any>(db, ownerA, "register_resident", {
    p_org: orgA, p_hostel_id: h1,
    p_profile: JSON.stringify({ full_name: "Priya Sharma", phone: "9000000001", email: "priya@example.com" }),
    p_bed_id: await bedOf(room101, "A"), p_start_date: new Date().toISOString().slice(0, 10),
  })).resident_id;

  await rpc<any>(db, ownerB, "register_resident", {
    p_org: orgB, p_hostel_id: hB,
    p_profile: JSON.stringify({ full_name: "Other Org Resident", phone: "9000000004", email: "other@example.com" }),
    p_bed_id: await bedOf(rB01, "A"), p_start_date: new Date().toISOString().slice(0, 10),
  });

  const inv = await rpc<{ token: string }>(db, ownerA, "invite_resident_portal", { p_resident_id: priya });
  await rpc(db, priyaUser, "accept_invitation", { p_token: inv.token });
});

describe("kitchen, menus, inventory & food expenses", () => {
  it("manages menus, meal subscriptions, preferences, feedback and atomic inventory stock", async () => {
    const planId = (await q<{ id: string }>(db, kitchenH1,
      `insert into public.meal_plans (organization_id, hostel_id, name, monthly_price) values ($1, $2, 'Full Mess', 3500) returning id`,
      [orgA, h1]))[0].id;

    await q(db, kitchenH1,
      `insert into public.resident_meal_subscriptions (organization_id, hostel_id, resident_id, meal_plan_id, monthly_charge)
       values ($1, $2, $3, $4, 3500)`, [orgA, h1, priya, planId]);

    const today = new Date().toISOString().slice(0, 10);
    await q(db, kitchenH1,
      `insert into public.food_menus (organization_id, hostel_id, menu_date, meal_slot, items, veg_items)
       values ($1, $2, $3, 'lunch', 'Dal, Rice, Roti, Salad', 'Paneer Butter Masala')`, [orgA, h1, today]);

    await rpc(db, priyaUser, "save_food_preference", {
      p_resident_id: priya, p_diet_type: "veg", p_allergies: "Peanuts", p_spice_level: "mild",
    });
    await rpc(db, priyaUser, "submit_meal_feedback", {
      p_resident_id: priya, p_meal_date: today, p_meal_slot: "lunch", p_rating: 5, p_comments: "Great food!",
    });
    await rpc(db, kitchenH1, "mark_meal_attendance", {
      p_org: orgA, p_resident_id: priya, p_meal_date: today, p_meal_slot: "lunch", p_attended: true,
    });

    const portal = await rpc<any[]>(db, priyaUser, "get_resident_operations");
    expect(portal[0].meal_subscription.plan_name).toBe("Full Mess");
    expect(portal[0].food_preference.allergies).toBe("Peanuts");
    expect(portal[0].menus).toHaveLength(1);

    // Inventory transactions update stock atomically, block negative stock, and are immutable
    const itemId = (await q<{ id: string }>(db, kitchenH1,
      `insert into public.inventory_items (organization_id, hostel_id, name, category, unit, current_qty, reorder_level, unit_cost)
       values ($1, $2, 'Basmati Rice', 'grains', 'kg', 10, 15, 80) returning id`, [orgA, h1]))[0].id;

    const inRes = await rpc<any>(db, kitchenH1, "record_inventory_transaction", {
      p_item_id: itemId, p_txn_type: "stock_in", p_quantity: 20, p_unit_cost: 85, p_record_food_expense: true,
    });
    expect(Number(inRes.current_qty)).toBe(30);
    expect(inRes.low_stock).toBe(false);

    // Food expense was automatically recorded
    const exps = await q<{ amount: string }>(db, kitchenH1, `select amount from public.food_expenses where hostel_id = $1`, [h1]);
    expect(Number(exps[0].amount)).toBe(1700);

    // Cannot consume more than available
    await expect(rpc(db, kitchenH1, "record_inventory_transaction", {
      p_item_id: itemId, p_txn_type: "stock_out", p_quantity: 50,
    })).rejects.toThrow(/insufficient stock/i);

    const outRes = await rpc<any>(db, kitchenH1, "record_inventory_transaction", {
      p_item_id: itemId, p_txn_type: "stock_out", p_quantity: 20,
    });
    expect(Number(outRes.current_qty)).toBe(10);
    expect(outRes.low_stock).toBe(true);

    const txns = await q<{ id: string }>(db, kitchenH1, `select id from public.inventory_transactions where item_id = $1 limit 1`, [itemId]);
    await expect(db.query(`delete from public.inventory_transactions where id = $1`, [txns[0].id])).rejects.toThrow(/append-only/i);
  });
});

describe("maintenance workflow & permissions", () => {
  it("runs Resident submit -> Admin assign -> Maintenance staff work -> Admin close", async () => {
    const sub = await rpc<any>(db, priyaUser, "submit_maintenance_request", {
      p_org: orgA, p_hostel_id: h1, p_category: "electrical", p_title: "Ceiling fan noisy",
      p_description: "Fan rattles at high speed", p_priority: "high", p_resident_id: priya, p_room_id: room101,
    });
    expect(sub.request_number).toMatch(/^MNT-/);
    expect(sub.status).toBe("open");

    // Maintenance staff cannot assign requests (needs maintenance.manage)
    await expect(rpc(db, maintH1, "assign_maintenance_request", {
      p_request_id: sub.id, p_assigned_to: maintH1.id,
    })).rejects.toThrow(/permission/i);

    // Admin assigns to maintenance staff
    await rpc(db, adminH1, "assign_maintenance_request", {
      p_request_id: sub.id, p_assigned_to: maintH1.id, p_notes: "Check bearing today",
    });

    // Maintenance staff updates progress & resolves, but cannot close
    await rpc(db, maintH1, "update_maintenance_work", {
      p_request_id: sub.id, p_new_status: "in_progress", p_notes: "Inspecting motor",
    });
    await rpc(db, maintH1, "update_maintenance_work", {
      p_request_id: sub.id, p_new_status: "resolved", p_notes: "Replaced capacitor and oiled bearing",
    });
    await expect(rpc(db, maintH1, "update_maintenance_work", {
      p_request_id: sub.id, p_new_status: "closed", p_notes: "Trying to close",
    })).rejects.toThrow(/only maintenance managers/i);

    // Admin closes request
    await rpc(db, adminH1, "update_maintenance_work", {
      p_request_id: sub.id, p_new_status: "closed", p_notes: "Confirmed fixed with resident",
    });

    const updates = await q<{ status_to: string }>(db, adminH1,
      `select status_to from public.maintenance_updates where request_id = $1 order by created_at`, [sub.id]);
    expect(updates.map((u) => u.status_to)).toEqual(["open", "assigned", "in_progress", "resolved", "closed"]);

    await expect(db.query(`update public.maintenance_updates set notes = 'edit' where request_id = $1`, [sub.id]))
      .rejects.toThrow(/append-only/i);
  });
});

describe("visitors, staff & cross-branch/tenant isolation", () => {
  it("registers visitor entry/exit, manages staff shifts, and blocks cross-branch access", async () => {
    const vis = await rpc<any>(db, guardH1, "register_visitor_entry", {
      p_org: orgA, p_hostel_id: h1, p_full_name: "Suresh Kumar", p_phone: "9888888888",
      p_purpose: "Delivering textbooks", p_resident_id: priya, p_company_or_relation: "Uncle",
    });
    expect(vis.pass_code).toMatch(/^VIS-/);

    // Branch H2 guard cannot see or check out H1 visitor
    expect(await q(db, guardH2, `select 1 from public.visitor_logs where id = $1`, [vis.log_id])).toHaveLength(0);
    await expect(rpc(db, guardH2, "checkout_visitor", { p_visitor_log_id: vis.log_id })).rejects.toThrow(/forbidden|permission/i);

    await rpc(db, guardH1, "checkout_visitor", { p_visitor_log_id: vis.log_id });
    const [vl] = await q<{ status: string }>(db, guardH1, `select status from public.visitor_logs where id = $1`, [vis.log_id]);
    expect(vl.status).toBe("checked_out");

    // Staff profile & shift
    const staffId = (await q<{ id: string }>(db, adminH1,
      `insert into public.staff_profiles (organization_id, hostel_id, full_name, designation, department)
       values ($1, $2, 'Ramesh Guard', 'Senior Guard', 'security') returning id`, [orgA, h1]))[0].id;
    await q(db, adminH1,
      `insert into public.staff_shifts (organization_id, hostel_id, staff_id, shift_name, attendance_status)
       values ($1, $2, $3, 'night', 'present')`, [orgA, h1, staffId]);

    const summary = await rpc<any>(db, ownerA, "get_operations_summary", { p_org: orgA, p_hostel_id: h1 });
    expect(summary.today_visitors).toBe(1);
    expect(summary.visitors_inside).toBe(0);
    expect(summary.today_shifts).toBe(1);

    // Org B sees zero Org A records
    expect(await q(db, ownerB, `select 1 from public.maintenance_requests where organization_id = $1`, [orgA])).toHaveLength(0);
    expect(await q(db, ownerB, `select 1 from public.staff_profiles where organization_id = $1`, [orgA])).toHaveLength(0);
  });
});
