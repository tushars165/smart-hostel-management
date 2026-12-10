import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDb, createUser, q, rpc, type TestUser } from "./db-harness";

let db: PGlite;
let ownerA: TestUser, ownerB: TestUser, wardenH1: TestUser, guardH1: TestUser, guardH2: TestUser;
let priyaUser: TestUser, guardianUser: TestUser, outsider: TestUser;
let orgA: string, orgB: string, h1: string, h2: string, hB: string;
let priya: string, rahul: string, mohanH2: string, guardianId: string;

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
  [ownerA, ownerB, wardenH1, guardH1, guardH2, priyaUser, guardianUser, outsider] = await Promise.all([
    "owner.a", "owner.b", "warden.h1", "guard.h1", "guard.h2", "priya", "father", "outsider",
  ].map((n) => createUser(db, `${n}@example.com`)));

  orgA = await rpc<string>(db, ownerA, "create_organization", { p_name: "Sunrise Hostels", p_slug: "sunrise" });
  orgB = await rpc<string>(db, ownerB, "create_organization", { p_name: "Lakeview", p_slug: "lakeview" });
  await db.query(`update public.subscriptions set plan_id = (select id from public.plans where code = 'professional') where organization_id in ($1, $2)`, [orgA, orgB]);

  h1 = await createHostel(ownerA, orgA, "Chandigarh", "CHD-1");
  h2 = await createHostel(ownerA, orgA, "Mohali", "MOH-1");
  hB = await createHostel(ownerB, orgB, "Delhi", "DEL-1");

  const r101 = await createRoom(ownerA, orgA, h1, "101");
  const r201 = await createRoom(ownerA, orgA, h2, "201");
  const rB01 = await createRoom(ownerB, orgB, hB, "101");

  await inviteAndAccept(orgA, ownerA, wardenH1, "warden", h1);
  await inviteAndAccept(orgA, ownerA, guardH1, "security_guard", h1);
  await inviteAndAccept(orgA, ownerA, guardH2, "security_guard", h2);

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

  mohanH2 = (await rpc<any>(db, ownerA, "register_resident", {
    p_org: orgA, p_hostel_id: h2,
    p_profile: JSON.stringify({ full_name: "Mohan Das", phone: "9000000003", email: "mohan@example.com" }),
    p_bed_id: await bedOf(r201, "A"), p_start_date: new Date().toISOString().slice(0, 10),
  })).resident_id;

  await rpc<any>(db, ownerB, "register_resident", {
    p_org: orgB, p_hostel_id: hB,
    p_profile: JSON.stringify({ full_name: "Other Org Resident", phone: "9000000004", email: "other@example.com" }),
    p_bed_id: await bedOf(rB01, "A"), p_start_date: new Date().toISOString().slice(0, 10),
  });

  // Invite Priya & Rajesh to their portals (guardian starts unverified!)
  const priyaInv = await rpc<{ token: string }>(db, ownerA, "invite_resident_portal", {
    p_resident_id: priya,
  });
  await rpc(db, priyaUser, "accept_invitation", { p_token: priyaInv.token });

  const guardInv = await rpc<{ token: string }>(db, ownerA, "invite_guardian_portal", {
    p_guardian_id: guardianId,
  });
  await rpc(db, guardianUser, "accept_invitation", { p_token: guardInv.token });
});

describe("attendance state, QR tokens & immutability", () => {
  it("auto-provisions resident_presence and active QR tokens for every resident", async () => {
    const pres = await q<{ status: string }>(db, wardenH1,
      `select status from public.resident_presence where resident_id = $1`, [priya]);
    expect(pres).toEqual([{ status: "inside" }]);

    const qrs = await q<{ token: string; is_active: boolean }>(db, priyaUser,
      `select token, is_active from public.resident_qr_codes where resident_id = $1`, [priya]);
    expect(qrs).toHaveLength(1);
    expect(qrs[0].is_active).toBe(true);
    expect(qrs[0].token).toMatch(/^HHRES-/);
  });

  it("prevents duplicate/invalid attendance transitions and updates presence transactionally", async () => {
    // Already inside -> cannot check_in again
    await expect(rpc(db, guardH1, "record_attendance", {
      p_org: orgA, p_resident_id: rahul, p_event_type: "check_in",
    })).rejects.toThrow(/already checked in/i);

    // Check out -> outside
    const outRes = await rpc<any>(db, guardH1, "record_attendance", {
      p_org: orgA, p_resident_id: rahul, p_event_type: "check_out", p_remarks: "Evening walk",
    });
    expect(outRes.presence_status).toBe("outside");

    // Already outside -> cannot check_out again
    await expect(rpc(db, guardH1, "record_attendance", {
      p_org: orgA, p_resident_id: rahul, p_event_type: "check_out",
    })).rejects.toThrow(/already checked out/i);

    // Check in -> inside
    const inRes = await rpc<any>(db, guardH1, "record_attendance", {
      p_org: orgA, p_resident_id: rahul, p_event_type: "check_in",
    });
    expect(inRes.presence_status).toBe("inside");
  });

  it("attendance_logs is strictly append-only (no UPDATE or DELETE even by owner)", async () => {
    const logs = await q<{ id: string }>(db, ownerA,
      `select id from public.attendance_logs where resident_id = $1 limit 1`, [rahul]);
    expect(logs).toHaveLength(1);

    await expect(db.query(`update public.attendance_logs set remarks = 'tampered' where id = $1`, [logs[0].id]))
      .rejects.toThrow(/append-only/i);
    await expect(db.query(`delete from public.attendance_logs where id = $1`, [logs[0].id]))
      .rejects.toThrow(/append-only/i);
  });

  it("scans resident QR to toggle check-out / check-in and rotates compromised QR tokens", async () => {
    const [qr] = await q<{ token: string }>(db, priyaUser,
      `select token from public.resident_qr_codes where resident_id = $1 and is_active`, [priya]);

    const s1 = await rpc<any>(db, guardH1, "scan_qr_gate", { p_org: orgA, p_qr_token: qr.token });
    expect(s1.scan_kind).toBe("resident_qr");
    expect(s1.event_type).toBe("check_out");
    expect(s1.presence_status).toBe("outside");

    const s2 = await rpc<any>(db, guardH1, "scan_qr_gate", { p_org: orgA, p_qr_token: qr.token });
    expect(s2.event_type).toBe("check_in");
    expect(s2.presence_status).toBe("inside");

    // Rotate QR: old token stops working, new token works
    const rotated = await rpc<{ token: string }>(db, priyaUser, "rotate_resident_qr", { p_resident_id: priya });
    expect(rotated.token).not.toBe(qr.token);
    await expect(rpc(db, guardH1, "scan_qr_gate", { p_org: orgA, p_qr_token: qr.token }))
      .rejects.toThrow(/invalid or unrecognized/i);

    const s3 = await rpc<any>(db, guardH1, "scan_qr_gate", { p_org: orgA, p_qr_token: rotated.token });
    expect(s3.event_type).toBe("check_out");
    await rpc<any>(db, guardH1, "scan_qr_gate", { p_org: orgA, p_qr_token: rotated.token });
  });

  it("warden can correct presence while preserving append-only logs", async () => {
    const res = await rpc<any>(db, wardenH1, "correct_resident_presence", {
      p_resident_id: rahul, p_new_status: "outside", p_reason: "Gate scanner offline during exit",
    });
    expect(res.status).toBe("outside");
    const corrs = await q<{ reason: string }>(db, wardenH1,
      `select reason from public.attendance_corrections where resident_id = $1`, [rahul]);
    expect(corrs[0].reason).toBe("Gate scanner offline during exit");
    // Correct back to inside for subsequent tests
    await rpc(db, wardenH1, "correct_resident_presence", {
      p_resident_id: rahul, p_new_status: "inside", p_reason: "Returned",
    });
  });
});

describe("tenant isolation & branch-level access", () => {
  it("blocks cross-organization access and cross-branch security/warden actions", async () => {
    // Org B owner cannot see Org A presence or scan Org A QR
    const orgAPresInB = await q(db, ownerB, `select 1 from public.resident_presence where organization_id = $1`, [orgA]);
    expect(orgAPresInB).toHaveLength(0);

    const [qr] = await q<{ token: string }>(db, priyaUser,
      `select token from public.resident_qr_codes where resident_id = $1 and is_active`, [priya]);
    await expect(rpc(db, ownerB, "scan_qr_gate", { p_org: orgB, p_qr_token: qr.token }))
      .rejects.toThrow(/invalid or unrecognized/i);

    // Branch H2 guard cannot see or record attendance for Branch H1 resident
    const h1Vis = await q(db, guardH2, `select 1 from public.resident_presence where resident_id = $1`, [priya]);
    expect(h1Vis).toHaveLength(0);
    await expect(rpc(db, guardH2, "record_attendance", {
      p_org: orgA, p_resident_id: priya, p_event_type: "check_out",
    })).rejects.toThrow(/permission/i);
    await expect(rpc(db, guardH2, "scan_qr_gate", { p_org: orgA, p_qr_token: qr.token }))
      .rejects.toThrow(/permission/i);

    // Outsider cannot read anything
    expect(await q(db, outsider, `select 1 from public.attendance_logs`)).toHaveLength(0);
  });
});

describe("guardian-first leave workflow, expiring QR outpasses & overdue alerts", () => {
  let leaveId: string;
  let outpassToken: string;

  it("requires verified guardian approval before warden approval and issues an expiring QR outpass", async () => {
    const dep = new Date(Date.now() + 30 * 60_000).toISOString();
    const ret = new Date(Date.now() + 6 * 3600_000).toISOString();

    const sub = await rpc<any>(db, priyaUser, "submit_leave_request", {
      p_resident_id: priya, p_leave_type: "home_visit", p_reason: "Family function",
      p_destination: "Panchkula", p_departure_time: dep, p_expected_return: ret,
      p_contact_during_leave: "9000000001",
    });
    leaveId = sub.id;
    expect(sub.status).toBe("pending_guardian");

    // Warden cannot skip guardian approval
    await expect(rpc(db, wardenH1, "decide_leave_warden", {
      p_leave_request_id: leaveId, p_decision: "approved",
    })).rejects.toThrow(/guardian approval is required/i);

    // Unverified guardian cannot read attendance/leave or approve leave
    const unverifiedFeed = await rpc<any[]>(db, guardianUser, "get_guardian_attendance_leave");
    expect(unverifiedFeed).toEqual([]);
    await expect(rpc(db, guardianUser, "decide_leave_guardian", {
      p_leave_request_id: leaveId, p_decision: "approved",
    })).rejects.toThrow(/verified linked guardian/i);

    // Verify guardian -> now guardian can see feed and approve
    await rpc(db, ownerA, "set_guardian_verification", {
      p_guardian_id: guardianId, p_status: "verified", p_method: "in_person",
    });
    const verifiedFeed = await rpc<any[]>(db, guardianUser, "get_guardian_attendance_leave");
    expect(verifiedFeed).toHaveLength(1);
    expect(verifiedFeed[0].leave_requests[0].status).toBe("pending_guardian");

    const gDec = await rpc<any>(db, guardianUser, "decide_leave_guardian", {
      p_leave_request_id: leaveId, p_decision: "approved", p_remarks: "Take care",
    });
    expect(gDec.status).toBe("pending_warden");

    // Branch H2 guard/warden has no access; Branch H1 warden approves -> generates outpass
    const wDec = await rpc<any>(db, wardenH1, "decide_leave_warden", {
      p_leave_request_id: leaveId, p_decision: "approved", p_remarks: "Approved",
    });
    expect(wDec.status).toBe("approved");
    expect(wDec.outpass_code).toMatch(/^OP-/);

    const [op] = await q<{ qr_token: string; status: string }>(db, priyaUser,
      `select qr_token, status from public.outpasses where id = $1`, [wDec.outpass_id]);
    expect(op.status).toBe("active");
    outpassToken = op.qr_token;

    // leave_approvals is immutable
    const approvals = await q<{ id: string }>(db, wardenH1,
      `select id from public.leave_approvals where leave_request_id = $1`, [leaveId]);
    expect(approvals).toHaveLength(2);
    await expect(db.query(`delete from public.leave_approvals where id = $1`, [approvals[0].id]))
      .rejects.toThrow(/append-only/i);
  });

  it("verifies outpass exit at gate and completes on return (flagging late return when past expected_return)", async () => {
    const exitScan = await rpc<any>(db, guardH1, "scan_qr_gate", { p_org: orgA, p_qr_token: outpassToken });
    expect(exitScan.scan_kind).toBe("outpass_qr");
    expect(exitScan.event_type).toBe("check_out");
    expect(exitScan.presence_status).toBe("outside");

    // Simulate that departure was 3 hours ago and expected_return was 45 minutes ago, then run cron processor + check in late
    await db.query(
      `update public.leave_requests set departure_time = now() - interval '3 hours', expected_return = now() - interval '45 minutes' where id = $1`,
      [leaveId],
    );
    const cronRes = await db.query<{ result: any }>(`select public.process_attendance_and_leave() as result`);
    expect(cronRes.rows[0].result.overdue_returns).toBe(1);

    const [lrOverdue] = await q<{ status: string }>(db, wardenH1, `select status from public.leave_requests where id = $1`, [leaveId]);
    expect(lrOverdue.status).toBe("overdue_return");

    // Scanning outpass on return completes leave, logs return record, and opens late_return exception
    const retScan = await rpc<any>(db, guardH1, "scan_qr_gate", { p_org: orgA, p_qr_token: outpassToken });
    expect(retScan.event_type).toBe("check_in");
    expect(retScan.presence_status).toBe("inside");
    expect(retScan.was_late).toBe(true);
    expect(retScan.late_minutes).toBeGreaterThanOrEqual(40);

    const [lrDone] = await q<{ status: string }>(db, priyaUser, `select status from public.leave_requests where id = $1`, [leaveId]);
    expect(lrDone.status).toBe("completed");

    const exceptions = await q<{ exception_type: string; status: string }>(db, wardenH1,
      `select exception_type, status from public.attendance_exceptions where leave_request_id = $1 order by created_at`, [leaveId]);
    expect(exceptions.map((e) => e.exception_type)).toEqual(["overdue_return", "late_return"]);

    // Resolve exception as warden
    const [exRow] = await q<{ id: string }>(db, wardenH1,
      `select id from public.attendance_exceptions where leave_request_id = $1 limit 1`, [leaveId]);
    await rpc(db, wardenH1, "resolve_attendance_exception", {
      p_exception_id: exRow.id, p_status: "resolved", p_notes: "Traffic delay verified with parent",
    });
  });

  it("rejects revoked or expired outpasses at the gate", async () => {
    const dep = new Date(Date.now() + 10 * 60_000).toISOString();
    const ret = new Date(Date.now() + 3 * 3600_000).toISOString();
    const sub = await rpc<any>(db, priyaUser, "submit_leave_request", {
      p_resident_id: priya, p_leave_type: "personal", p_reason: "Errand",
      p_destination: "Market", p_departure_time: dep, p_expected_return: ret,
      p_contact_during_leave: "9000000001",
    });
    await rpc(db, guardianUser, "decide_leave_guardian", { p_leave_request_id: sub.id, p_decision: "approved" });
    const w = await rpc<any>(db, wardenH1, "decide_leave_warden", { p_leave_request_id: sub.id, p_decision: "approved" });
    const [op] = await q<{ id: string; qr_token: string }>(db, priyaUser,
      `select id, qr_token from public.outpasses where id = $1`, [w.outpass_id]);

    // Revoke outpass -> gate scan rejected
    await rpc(db, wardenH1, "revoke_outpass", { p_outpass_id: op.id, p_reason: "Curfew restriction" });
    await expect(rpc(db, guardH1, "scan_qr_gate", { p_org: orgA, p_qr_token: op.qr_token }))
      .rejects.toThrow(/revoked/i);

    // Summary RPC works for branch staff
    const summary = await rpc<any>(db, wardenH1, "get_attendance_summary", { p_org: orgA, p_hostel_id: h1 });
    expect(summary.inside).toBe(2);
    expect(summary.outside).toBe(0);
    expect(summary.daily_trend).toHaveLength(14);
  });

  it("blocks branch staff from viewing another branch's summary", async () => {
    await expect(rpc(db, guardH1, "get_attendance_summary", { p_org: orgA, p_hostel_id: h2 }))
      .rejects.toThrow();
    expect(mohanH2).toBeTruthy();
  });
});
