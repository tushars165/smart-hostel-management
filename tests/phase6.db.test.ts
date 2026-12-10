import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDb, createUser, q, rpc, type TestUser } from "./db-harness";

let db: PGlite;
let ownerA: TestUser, ownerB: TestUser, adminH1: TestUser, adminH2: TestUser, wardenH1: TestUser, accountant: TestUser;
let priyaUser: TestUser, guardianUser: TestUser, outsider: TestUser;
let orgA: string, orgB: string, h1: string, h2: string, hB: string;
let priya: string, rahul: string, guardianId: string;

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
  [ownerA, ownerB, adminH1, adminH2, wardenH1, accountant, priyaUser, guardianUser, outsider] = await Promise.all([
    "owner.a", "owner.b", "admin.h1", "admin.h2", "warden.h1", "accounts", "priya", "father", "outsider",
  ].map((n) => createUser(db, `${n}@example.com`)));

  orgA = await rpc<string>(db, ownerA, "create_organization", { p_name: "Sunrise Hostels", p_slug: "sunrise" });
  orgB = await rpc<string>(db, ownerB, "create_organization", { p_name: "Lakeview", p_slug: "lakeview" });
  await db.query(`update public.subscriptions set plan_id = (select id from public.plans where code = 'professional') where organization_id in ($1, $2)`, [orgA, orgB]);

  h1 = await createHostel(ownerA, orgA, "Chandigarh", "CHD-1");
  h2 = await createHostel(ownerA, orgA, "Mohali", "MOH-1");
  hB = await createHostel(ownerB, orgB, "Delhi", "DEL-1");

  const r101 = await createRoom(ownerA, orgA, h1, "101");
  await createRoom(ownerA, orgA, h2, "201");
  const rB01 = await createRoom(ownerB, orgB, hB, "101");

  await inviteAndAccept(orgA, ownerA, adminH1, "hostel_admin", h1);
  await inviteAndAccept(orgA, ownerA, adminH2, "hostel_admin", h2);
  await inviteAndAccept(orgA, ownerA, wardenH1, "warden", h1);
  await inviteAndAccept(orgA, ownerA, accountant, "accountant");

  const pRes = await rpc<any>(db, ownerA, "register_resident", {
    p_org: orgA, p_hostel_id: h1,
    p_profile: JSON.stringify({ full_name: "Priya Sharma", phone: "9000000001", email: "priya@example.com" }),
    p_bed_id: await bedOf(r101, "A"), p_start_date: new Date().toISOString().slice(0, 10),
    p_guardian: JSON.stringify({ full_name: "Rajesh Sharma", phone: "9000000099", email: "father@example.com", relationship: "Father" }),
  });
  priya = pRes.resident_id;
  guardianId = pRes.guardian_id;

  rahul = (await rpc<any>(db, ownerA, "register_resident", {
    p_org: orgA, p_hostel_id: h1,
    p_profile: JSON.stringify({ full_name: "Rahul Verma", phone: "9000000002", email: "rahul@example.com" }),
    p_bed_id: await bedOf(r101, "B"), p_start_date: new Date().toISOString().slice(0, 10),
  })).resident_id;

  await rpc<any>(db, ownerB, "register_resident", {
    p_org: orgB, p_hostel_id: hB,
    p_profile: JSON.stringify({ full_name: "Other Org Resident", phone: "9000000004", email: "other@example.com" }),
    p_bed_id: await bedOf(rB01, "A"), p_start_date: new Date().toISOString().slice(0, 10),
  });

  const priyaInv = await rpc<{ token: string }>(db, ownerA, "invite_resident_portal", { p_resident_id: priya });
  await rpc(db, priyaUser, "accept_invitation", { p_token: priyaInv.token });

  const guardInv = await rpc<{ token: string }>(db, ownerA, "invite_guardian_portal", { p_guardian_id: guardianId });
  await rpc(db, guardianUser, "accept_invitation", { p_token: guardInv.token });
});

describe("hostel rules & acknowledgements", () => {
  let orgRuleId: string;
  let h1RuleId: string;
  let h2RuleId: string;

  it("enforces org/branch permissions on rule creation and lets residents acknowledge applicable rules", async () => {
    // Warden cannot create rules (no rules.manage)
    await expect(q(db, wardenH1,
      `insert into public.hostel_rules (organization_id, hostel_id, category, title, description)
       values ($1, $2, 'curfew', 'Curfew 10pm', 'Return before 10pm')`, [orgA, h1]))
      .rejects.toThrow(/row-level security/i);

    // Branch H2 admin cannot create org-wide rule or Branch H1 rule
    await expect(q(db, adminH2,
      `insert into public.hostel_rules (organization_id, hostel_id, category, title, description)
       values ($1, null, 'curfew', 'Org curfew', 'All branches')`, [orgA]))
      .rejects.toThrow(/row-level security/i);
    await expect(q(db, adminH2,
      `insert into public.hostel_rules (organization_id, hostel_id, category, title, description)
       values ($1, $2, 'curfew', 'H1 curfew', 'H1 only')`, [orgA, h1]))
      .rejects.toThrow(/row-level security/i);

    orgRuleId = (await q<{ id: string }>(db, ownerA,
      `insert into public.hostel_rules (organization_id, hostel_id, category, title, description, severity, default_fine_amount)
       values ($1, null, 'smoking', 'No smoking indoors', 'Smoking is strictly prohibited in all hostel rooms and corridors.', 'major', 1000) returning id`,
      [orgA]))[0].id;

    h1RuleId = (await q<{ id: string }>(db, adminH1,
      `insert into public.hostel_rules (organization_id, hostel_id, category, title, description, severity, default_fine_amount)
       values ($1, $2, 'curfew', 'Main gate curfew 10:30 PM', 'All residents must be inside before 10:30 PM.', 'moderate', 500) returning id`,
      [orgA, h1]))[0].id;

    h2RuleId = (await q<{ id: string }>(db, adminH2,
      `insert into public.hostel_rules (organization_id, hostel_id, category, title, description)
       values ($1, $2, 'noise', 'Quiet hours in Mohali', 'No loud music after 10 PM.') returning id`,
      [orgA, h2]))[0].id;

    // Priya (in H1) can acknowledge org-wide & H1 rule, but NOT H2 rule
    await rpc(db, priyaUser, "acknowledge_hostel_rule", { p_rule_id: orgRuleId });
    await rpc(db, priyaUser, "acknowledge_hostel_rule", { p_rule_id: h1RuleId });
    await expect(rpc(db, priyaUser, "acknowledge_hostel_rule", { p_rule_id: h2RuleId }))
      .rejects.toThrow(/another hostel branch/i);

    const compliance = await rpc<any[]>(db, priyaUser, "get_resident_compliance");
    expect(compliance[0].rules).toHaveLength(2);
    expect(compliance[0].rules.every((r: any) => !!r.acknowledged_at)).toBe(true);
  });
});

describe("rule violations, repeat escalation, discipline, fines & appeals", () => {
  let v1Id: string;
  let v2Id: string;
  let act1Id: string;
  let act2Id: string;

  it("tracks repeat offenses and auto-escalates repeat or high-severity violations", async () => {
    // First minor violation: not repeat, not auto-escalated
    const r1 = await rpc<any>(db, wardenH1, "report_rule_violation", {
      p_org: orgA, p_resident_id: priya, p_title: "Late return after curfew",
      p_description: "Returned at 11:15 PM without prior outpass.", p_severity: "minor",
    });
    v1Id = r1.id;
    expect(r1.violation_number).toMatch(/^VIO-/);
    expect(r1.is_repeat_offense).toBe(false);
    expect(r1.repeat_count).toBe(1);
    expect(r1.escalated).toBe(false);

    // Second violation for same resident -> repeat_count = 2, auto-escalated!
    const r2 = await rpc<any>(db, wardenH1, "report_rule_violation", {
      p_org: orgA, p_resident_id: priya, p_title: "Unauthorized guest in room",
      p_description: "Visitor stayed past 9 PM.", p_severity: "moderate", p_alert_guardian: true,
    });
    v2Id = r2.id;
    expect(r2.is_repeat_offense).toBe(true);
    expect(r2.repeat_count).toBe(2);
    expect(r2.escalated).toBe(true);

    // violation_history is strictly append-only
    const hist = await q<{ id: string }>(db, wardenH1, `select id from public.violation_history where violation_id = $1`, [v2Id]);
    expect(hist.length).toBeGreaterThanOrEqual(1);
    await expect(db.query(`delete from public.violation_history where id = $1`, [hist[0].id]))
      .rejects.toThrow(/append-only/i);

    // Compliance summary shows Priya in repeat_register
    const summary = await rpc<any>(db, wardenH1, "get_compliance_summary", { p_org: orgA, p_hostel_id: h1 });
    expect(summary.repeat_offenders).toBe(1);
    expect(summary.repeat_register).toHaveLength(1);
    expect(summary.repeat_register[0].violation_count).toBe(2);
  });

  it("issues disciplinary actions, bills fines into Finance, and handles resident/guardian appeals", async () => {
    // Issue a warning on v1 and let resident appeal -> then overturn
    const a1 = await rpc<any>(db, wardenH1, "issue_disciplinary_action", {
      p_violation_id: v1Id, p_action_type: "written_warning", p_summary: "First written warning for curfew",
    });
    act1Id = a1.id;
    expect(a1.action_number).toMatch(/^ACT-/);
    expect(a1.fine_status).toBe("none");

    await rpc(db, priyaUser, "appeal_disciplinary_action", {
      p_action_id: act1Id, p_appeal_notes: "Bus broke down on highway; attached ticket.",
    });

    // Outsider / random resident cannot appeal Priya's action
    await expect(rpc(db, outsider, "appeal_disciplinary_action", {
      p_action_id: act1Id, p_appeal_notes: "Spam",
    })).rejects.toThrow();

    await rpc(db, wardenH1, "decide_disciplinary_appeal", {
      p_action_id: act1Id, p_decision: "overturned", p_notes: "Verified transit delay",
    });
    const [act1] = await q<{ status: string }>(db, wardenH1, `select status from public.disciplinary_actions where id = $1`, [act1Id]);
    expect(act1.status).toBe("overturned");

    // Issue a fine on v2 -> warden cannot bill invoice, accountant CAN bill invoice, and paying invoice marks fine paid!
    const a2 = await rpc<any>(db, wardenH1, "issue_disciplinary_action", {
      p_violation_id: v2Id, p_action_type: "fine", p_summary: "Fine for repeat guest policy breach", p_fine_amount: 500,
    });
    act2Id = a2.id;
    expect(a2.fine_status).toBe("pending");

    await expect(rpc(db, wardenH1, "bill_disciplinary_fine", { p_action_id: act2Id }))
      .rejects.toThrow(/permission/i);

    const invId = await rpc<string>(db, accountant, "bill_disciplinary_fine", { p_action_id: act2Id });
    expect(invId).toBeTruthy();

    // Pay the fine invoice -> trigger updates fine_status = 'paid'
    await rpc(db, accountant, "record_payment", {
      p_resident_id: priya, p_amount: 500, p_method: "cash", p_invoice_ids: [invId],
    });
    const [act2] = await q<{ fine_status: string }>(db, wardenH1, `select fine_status from public.disciplinary_actions where id = $1`, [act2Id]);
    expect(act2.fine_status).toBe("paid");
  });

  it("blocks unverified guardians and cross-org/cross-branch staff", async () => {
    // Guardian starts unverified -> gets empty compliance feed
    expect(await rpc<any[]>(db, guardianUser, "get_guardian_compliance")).toEqual([]);
    expect(await q(db, guardianUser, `select 1 from public.rule_violations`)).toHaveLength(0);

    // Once verified, guardian sees Priya's violations & actions
    await rpc(db, ownerA, "set_guardian_verification", {
      p_guardian_id: guardianId, p_status: "verified", p_method: "in_person",
    });
    const gComp = await rpc<any[]>(db, guardianUser, "get_guardian_compliance");
    expect(gComp).toHaveLength(1);
    expect(gComp[0].violations).toHaveLength(2);

    // Org B cannot see Org A violations; Branch H2 admin cannot report violation on H1 resident
    expect(await q(db, ownerB, `select 1 from public.rule_violations where organization_id = $1`, [orgA])).toHaveLength(0);
    await expect(rpc(db, adminH2, "report_rule_violation", {
      p_org: orgA, p_resident_id: rahul, p_title: "Cross-branch test", p_description: "Should fail",
    })).rejects.toThrow(/permission/i);
  });
});

describe("announcements audience & branch targeting", () => {
  it("delivers announcements only to matching branches and audiences", async () => {
    // Staff-only announcement
    await q(db, ownerA,
      `insert into public.announcements (organization_id, hostel_id, title, body, target_audience)
       values ($1, null, 'Staff Meeting', 'Friday 4 PM in office', 'staff')`, [orgA]);

    // Resident-only announcement in H1
    await q(db, wardenH1,
      `insert into public.announcements (organization_id, hostel_id, title, body, target_audience, priority, is_pinned)
       values ($1, $2, 'Water Tank Cleaning', 'Water off 2-4 PM tomorrow.', 'residents', 'important', true)`, [orgA, h1]);

    // Guardian-only announcement
    await q(db, ownerA,
      `insert into public.announcements (organization_id, hostel_id, title, body, target_audience)
       values ($1, null, 'Parent Portal Guide', 'Verify your account to approve leaves.', 'guardians')`, [orgA]);

    const priyaAnns = await q<{ title: string }>(db, priyaUser, `select title from public.announcements`);
    expect(priyaAnns.map((a) => a.title)).toEqual(["Water Tank Cleaning"]);

    const guardAnns = await q<{ title: string }>(db, guardianUser, `select title from public.announcements`);
    expect(guardAnns.map((a) => a.title)).toEqual(["Parent Portal Guide"]);

    // Org B sees zero Org A announcements
    expect(await q(db, ownerB, `select 1 from public.announcements where organization_id = $1`, [orgA])).toHaveLength(0);
  });
});
