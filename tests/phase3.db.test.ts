import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDb, createUser, q, rpc, type TestUser } from "./db-harness";

let db: PGlite;
let ownerA: TestUser, ownerB: TestUser, adminH1: TestUser, adminH2: TestUser, wardenH1: TestUser, accountantA: TestUser;
let residentUser: TestUser, guardianUser: TestUser, strangerUser: TestUser;
let orgA: string, orgB: string, h1: string, h2: string;
let room101: string, room201: string;
let priya: string, rahul: string, guardianId: string;

type Registered = { resident_id: string; resident_code: string; guardian_id: string | null; allocation_id: string | null; agreement_id: string | null };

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

async function bedOf(room: string, label = "A") {
  return (await db.query<{ id: string }>(`select id from public.beds where room_id = $1 and label = $2`, [room, label])).rows[0].id;
}

function register(user: TestUser, args: Record<string, unknown>) {
  return rpc<Registered>(db, user, "register_resident", {
    p_org: orgA, p_hostel_id: h1, ...args,
    ...(args.p_profile ? { p_profile: JSON.stringify(args.p_profile) } : {}),
    ...(args.p_guardian ? { p_guardian: JSON.stringify(args.p_guardian) } : {}),
    ...(args.p_emergency_contacts ? { p_emergency_contacts: JSON.stringify(args.p_emergency_contacts) } : {}),
    ...(args.p_agreement ? { p_agreement: JSON.stringify(args.p_agreement) } : {}),
  });
}

beforeAll(async () => {
  db = await createTestDb();
  ownerA = await createUser(db, "owner.a@example.com");
  ownerB = await createUser(db, "owner.b@example.com");
  adminH1 = await createUser(db, "admin.h1@example.com");
  adminH2 = await createUser(db, "admin.h2@example.com");
  wardenH1 = await createUser(db, "warden.h1@example.com");
  accountantA = await createUser(db, "accounts.a@example.com");
  residentUser = await createUser(db, "priya@example.com");
  guardianUser = await createUser(db, "father@example.com");
  strangerUser = await createUser(db, "stranger@example.com");

  orgA = await rpc<string>(db, ownerA, "create_organization", { p_name: "Sunrise Hostels", p_slug: "sunrise" });
  orgB = await rpc<string>(db, ownerB, "create_organization", { p_name: "Lakeview Stays", p_slug: "lakeview" });
  await db.query(`update public.subscriptions set plan_id = (select id from public.plans where code = 'professional')
                  where organization_id = $1`, [orgA]);
  h1 = await createHostel(ownerA, orgA, "Chandigarh Hostel", "CHD-1");
  h2 = await createHostel(ownerA, orgA, "Mohali Hostel", "MOH-1");
  room101 = await createRoom(ownerA, orgA, h1, "101");
  room201 = await createRoom(ownerA, orgA, h2, "201");

  await inviteAndAccept(orgA, ownerA, adminH1, "hostel_admin", h1);
  await inviteAndAccept(orgA, ownerA, adminH2, "hostel_admin", h2);
  await inviteAndAccept(orgA, ownerA, wardenH1, "warden", h1);
  await inviteAndAccept(orgA, ownerA, accountantA, "accountant");
});

describe("resident registration", () => {
  it("registers a resident with guardian, contacts, bed and agreement in one step", async () => {
    const r = await register(adminH1, {
      p_profile: {
        full_name: "Priya Sharma", phone: "9876500001", email: "Priya@Example.com", gender: "female",
        date_of_birth: "2004-05-10", address_line: "12 Model Town", city: "Ludhiana", state: "Punjab", pin_code: "141002",
        id_type: "aadhaar", id_number: "1234 5678 9012", occupation: "student", institution_name: "PU",
        blood_group: "B+",
      },
      p_guardian: { full_name: "Rajesh Sharma", phone: "9876511111", email: "father@example.com", relationship: "Father" },
      p_emergency_contacts: [{ name: "Anita Sharma", relationship: "Mother", phone: "9876522222" }],
      p_bed_id: await bedOf(room101, "A"),
      p_agreement: { notice_period_days: 30, lock_in_months: 3, terms: "House rules apply.", signed_on: "2026-12-01" },
    });
    priya = r.resident_id;
    guardianId = r.guardian_id!;
    expect(r.resident_code).toMatch(/^RES-\d{5}$/);
    expect(r.allocation_id).toBeTruthy();

    const [res] = await q<any>(db, adminH1, `select email, id_number_masked, hostel_id from public.residents where id = $1`, [priya]);
    expect(res).toEqual({ email: "priya@example.com", id_number_masked: "XXXXXXXX9012", hostel_id: h1 });

    const [ag] = await q<any>(db, adminH1,
      `select agreement_number, status, monthly_rent::float as rent, security_deposit::float as dep, allocation_id
       from public.resident_agreements where id = $1`, [r.agreement_id]);
    expect(ag.agreement_number).toMatch(/^AGR-\d{4}-00001$/);
    expect(ag).toMatchObject({ status: "active", rent: 9000, dep: 15000, allocation_id: r.allocation_id });

    const links = await q<any>(db, adminH1, `select relationship, is_primary from public.resident_guardians where resident_id = $1`, [priya]);
    expect(links).toEqual([{ relationship: "Father", is_primary: true }]);
    expect(await q(db, adminH1, `select name from public.resident_emergency_contacts where resident_id = $1`, [priya]))
      .toEqual([{ name: "Anita Sharma" }]);
    const hist = await q<any>(db, adminH1, `select from_status, to_status, reason from public.resident_status_history where resident_id = $1`, [priya]);
    expect(hist).toEqual([{ from_status: null, to_status: "active", reason: "Registered" }]);
  });

  it("is all-or-nothing: a failed bed allocation leaves no resident behind", async () => {
    const before = (await db.query(`select count(*)::int n from public.residents`)).rows[0];
    await expect(register(adminH1, {
      p_profile: { full_name: "Rohit Kumar", phone: "9876500009" },
      p_bed_id: await bedOf(room101, "A"),   // already taken by Priya
    })).rejects.toThrow(/occupied/);
    expect((await db.query(`select count(*)::int n from public.residents`)).rows[0]).toEqual(before);
  });

  it("never stores a full ID number and rejects bad input", async () => {
    await expect(q(db, adminH1, `update public.residents set id_number_masked = '123456789012' where id = $1`, [priya]))
      .rejects.toThrow(/check constraint/);
    await expect(register(adminH1, { p_profile: { full_name: "Short Id", id_type: "pan", id_number: "AB1" } }))
      .rejects.toThrow(/too short/);
    await expect(register(adminH1, { p_profile: { full_name: "Bad Mail", email: "not-an-email" } }))
      .rejects.toThrow(/valid email/);
  });

  it("only staff who manage residents in that branch can register", async () => {
    await expect(register(wardenH1, { p_profile: { full_name: "Warden Try" } })).rejects.toThrow(/cannot register/);
    await expect(register(adminH2, { p_profile: { full_name: "Other Branch" } })).rejects.toThrow(/cannot register/);
    await expect(register(accountantA, { p_profile: { full_name: "Accounts Try" } })).rejects.toThrow(/cannot register/);
    await expect(rpc(db, ownerB, "register_resident", {
      p_org: orgA, p_hostel_id: h1, p_profile: JSON.stringify({ full_name: "Cross Org" }),
    })).rejects.toThrow(/cannot register/);
    await expect(register(adminH1, { p_profile: { full_name: "Wrong Bed" }, p_bed_id: await bedOf(room201, "A") }))
      .rejects.toThrow(/not in the selected branch/);
  });

  it("an unsigned agreement starts as a draft and only drafts can be edited", async () => {
    const r = await register(adminH1, {
      p_profile: { full_name: "Rahul Verma", phone: "9876500002" },
      p_guardian: { full_name: "Rajesh Sharma", phone: "9876511111", relationship: "Uncle" },  // same guardian phone
      p_bed_id: await bedOf(room101, "B"),
      p_agreement: { terms: "Draft terms" },
    });
    rahul = r.resident_id;
    expect(r.guardian_id).toBe(guardianId);   // one guardian, many residents
    const [ag] = await q<any>(db, adminH1, `select status, agreement_number from public.resident_agreements where id = $1`, [r.agreement_id]);
    expect(ag.status).toBe("draft");
    expect(ag.agreement_number).toMatch(/-00002$/);

    await q(db, adminH1, `update public.resident_agreements set terms = 'Edited draft', signed_on = current_date, status = 'active' where id = $1`, [r.agreement_id]);
    await expect(q(db, adminH1, `update public.resident_agreements set monthly_rent = 1 where id = $1`, [r.agreement_id]))
      .rejects.toThrow(/Only draft agreements/);
    await expect(q(db, adminH1, `update public.resident_agreements set agreement_number = 'X' where id = $1`, [r.agreement_id]))
      .rejects.toThrow(/permission denied/);
  });

  it("records transfers and moves the active agreement with the resident", async () => {
    const [alloc] = await q<{ id: string }>(db, ownerA, `select id from public.bed_allocations where resident_id = $1 and status = 'active'`, [rahul]);
    const newAlloc = await rpc<string>(db, ownerA, "transfer_allocation", {
      p_allocation_id: alloc.id, p_new_bed_id: await bedOf(room201, "A"), p_reason: "Closer to college",
    });
    const [t] = await q<any>(db, ownerA, `select from_hostel_id, to_hostel_id, reason from public.resident_transfers where resident_id = $1`, [rahul]);
    expect(t).toEqual({ from_hostel_id: h1, to_hostel_id: h2, reason: "Closer to college" });
    const [ag] = await q<any>(db, ownerA, `select allocation_id, hostel_id from public.resident_agreements where resident_id = $1 and status = 'active'`, [rahul]);
    expect(ag).toEqual({ allocation_id: newAlloc, hostel_id: h2 });
    await expect(q(db, ownerA, `delete from public.resident_transfers where resident_id = $1`, [rahul])).rejects.toThrow(/permission denied|append-only/);
    // The first branch's admin no longer sees Rahul; the new branch's admin does.
    expect(await q(db, adminH1, `select id from public.residents where id = $1`, [rahul])).toHaveLength(0);
    expect(await q(db, adminH2, `select id from public.residents where id = $1`, [rahul])).toHaveLength(1);
  });
});

describe("resident status", () => {
  it("cannot mark a resident as left while they still have a bed", async () => {
    await expect(rpc(db, adminH2, "set_resident_status", { p_resident_id: rahul, p_status: "left" }))
      .rejects.toThrow(/End the allocation first/);
  });

  it("records status changes with reasons and closes agreements on leaving", async () => {
    await rpc(db, adminH2, "set_resident_status", { p_resident_id: rahul, p_status: "inactive", p_reason: "On semester break" });
    const [alloc] = await q<{ id: string }>(db, adminH2, `select id from public.bed_allocations where resident_id = $1 and status = 'active'`, [rahul]);
    await rpc(db, adminH2, "end_allocation", { p_allocation_id: alloc.id, p_reason: "Course finished" });
    await rpc(db, adminH2, "set_resident_status", { p_resident_id: rahul, p_status: "left", p_reason: "Course finished" });

    const hist = await q<any>(db, adminH2,
      `select from_status, to_status, reason from public.resident_status_history where resident_id = $1 order by id`, [rahul]);
    expect(hist.slice(1)).toEqual([
      { from_status: "active", to_status: "inactive", reason: "On semester break" },
      { from_status: "inactive", to_status: "left", reason: "Course finished" },
    ]);
    const [r] = await q<any>(db, adminH2, `select left_on is not null as has_left_on from public.residents where id = $1`, [rahul]);
    expect(r.has_left_on).toBe(true);
    expect(await q(db, adminH2, `select status from public.resident_agreements where resident_id = $1`, [rahul]))
      .toEqual([{ status: "ended" }]);
    await expect(q(db, ownerA, `update public.residents set status = 'active' where id = $1`, [rahul])).rejects.toThrow(/permission denied/);
    await expect(q(db, ownerA, `update public.resident_status_history set reason = 'x' where resident_id = $1`, [rahul])).rejects.toThrow(/permission denied/);
  });

  it("moving out through end_allocation records the bed's last day as the leaving date", async () => {
    const r = await rpc<Registered>(db, adminH2, "register_resident", {
      p_org: orgA, p_hostel_id: h2, p_profile: JSON.stringify({ full_name: "Late Checkout", phone: "9876500077" }),
      p_bed_id: await bedOf(room201, "B"), p_start_date: "2026-11-01",
    });
    await rpc(db, adminH2, "end_allocation", { p_allocation_id: r.allocation_id, p_end_date: "2026-11-30", p_mark_left: true });
    const [row] = await q<any>(db, adminH2, `select status, left_on::text from public.residents where id = $1`, [r.resident_id]);
    expect(row).toEqual({ status: "left", left_on: "2026-11-30" });
  });

  it("a warden can view but not change residents", async () => {
    expect(await q(db, wardenH1, `select id from public.residents where id = $1`, [priya])).toHaveLength(1);
    await expect(rpc(db, wardenH1, "set_resident_status", { p_resident_id: priya, p_status: "inactive" })).rejects.toThrow(/cannot change/);
  });
});

describe("guardians", () => {
  it("links one guardian to many residents and keeps one primary per resident", async () => {
    const links = await q<any>(db, ownerA, `select resident_id from public.resident_guardians where guardian_id = $1`, [guardianId]);
    expect(links).toHaveLength(2);
    const mother = await rpc<string>(db, adminH1, "save_guardian", { p_org: orgA, p_guardian_id: null, p_full_name: "Anita Sharma", p_phone: "9876522222" });
    await rpc(db, adminH1, "link_guardian", { p_resident_id: priya, p_guardian_id: mother, p_relationship: "Mother", p_is_primary: true });
    const rows = await q<any>(db, adminH1,
      `select g.full_name, rg.is_primary from public.resident_guardians rg join public.guardians g on g.id = rg.guardian_id
       where rg.resident_id = $1 order by g.full_name`, [priya]);
    expect(rows).toEqual([{ full_name: "Anita Sharma", is_primary: true }, { full_name: "Rajesh Sharma", is_primary: false }]);
    await rpc(db, adminH1, "unlink_guardian", { p_resident_id: priya, p_guardian_id: mother });
    expect(await q(db, adminH1, `select is_primary from public.resident_guardians where resident_id = $1`, [priya]))
      .toEqual([{ is_primary: true }]);
  });

  it("guardian records can only change through functions, by permitted staff", async () => {
    await expect(q(db, ownerA, `update public.guardians set verification_status = 'verified' where id = $1`, [guardianId]))
      .rejects.toThrow(/permission denied/);
    await expect(rpc(db, wardenH1, "set_guardian_verification", { p_guardian_id: guardianId, p_status: "verified", p_method: "ID" }))
      .rejects.toThrow(/cannot verify/);
    await expect(rpc(db, adminH1, "set_guardian_verification", { p_guardian_id: guardianId, p_status: "verified" }))
      .rejects.toThrow(/how the guardian was verified/);
    await expect(rpc(db, ownerB, "link_guardian", { p_resident_id: priya, p_guardian_id: guardianId, p_relationship: "X" }))
      .rejects.toThrow(/cannot manage/);
  });
});

describe("portals", () => {
  let residentToken: string, guardianToken: string;

  it("staff invite the resident and the guardian to their portals", async () => {
    residentToken = (await rpc<{ token: string }>(db, adminH1, "invite_resident_portal", { p_resident_id: priya })).token;
    guardianToken = (await rpc<{ token: string }>(db, adminH1, "invite_guardian_portal", { p_guardian_id: guardianId })).token;
    const access = await rpc<any>(db, adminH1, "get_portal_access", { p_resident_id: priya });
    expect(access.resident.invitation.email).toBe("priya@example.com");
    expect(access.guardians[0].invitation.email).toBe("father@example.com");
    // Staff can't hand out resident roles through the staff invitation flow.
    await expect(rpc(db, ownerA, "create_invitation", { p_org: orgA, p_email: "x@example.com", p_role_key: "resident" }))
      .rejects.toThrow(/resident registration/);
  });

  it("a portal invitation only works for the invited email", async () => {
    await expect(rpc(db, strangerUser, "accept_invitation", { p_token: residentToken })).rejects.toThrow(/different email/);
  });

  it("the resident sees only their own records", async () => {
    await rpc(db, residentUser, "accept_invitation", { p_token: residentToken });
    const portal = await rpc<any[]>(db, residentUser, "get_resident_portal");
    expect(portal).toHaveLength(1);
    expect(portal[0].resident.full_name).toBe("Priya Sharma");
    expect(portal[0].placement).toMatchObject({ room_number: "101", bed_label: "A" });
    expect(portal[0].agreement.status).toBe("active");
    expect(portal[0].guardians[0]).toMatchObject({ full_name: "Rajesh Sharma", relationship: "Father" });

    const residents = await q<any>(db, residentUser, `select full_name from public.residents`);
    expect(residents).toEqual([{ full_name: "Priya Sharma" }]);
    expect(await q(db, residentUser, `select 1 from public.resident_agreements where resident_id <> $1`, [priya])).toHaveLength(0);
    expect(await q(db, residentUser, `select 1 from public.resident_agreements where resident_id = $1`, [priya])).toHaveLength(1);
    await expect(q(db, residentUser, `update public.residents set full_name = 'Hacked' where id = $1`, [priya]).then((r) => r))
      .resolves.toEqual([]);
    expect((await db.query<any>(`select full_name from public.residents where id = $1`, [priya])).rows[0].full_name).toBe("Priya Sharma");
    expect(await rpc(db, residentUser, "get_guardian_portal")).toEqual([]);
  });

  it("an unverified guardian sees only the names of linked residents", async () => {
    await rpc(db, guardianUser, "accept_invitation", { p_token: guardianToken });
    const [g] = await rpc<any[]>(db, guardianUser, "get_guardian_portal");
    expect(g.verification_status).toBe("unverified");
    expect(g.residents).toHaveLength(2);
    for (const r of g.residents) expect(Object.keys(r).sort()).toEqual(["full_name", "id", "relationship"]);
    expect(await q(db, guardianUser, `select 1 from public.residents`)).toHaveLength(0);
    expect(await q(db, guardianUser, `select 1 from public.resident_emergency_contacts`)).toHaveLength(0);
  });

  it("a guardian cannot verify themself; once staff verify, details appear", async () => {
    await expect(rpc(db, guardianUser, "set_guardian_verification", { p_guardian_id: guardianId, p_status: "verified", p_method: "self" }))
      .rejects.toThrow(/cannot verify/);
    await rpc(db, adminH1, "set_guardian_verification", { p_guardian_id: guardianId, p_status: "verified", p_method: "Aadhaar checked at desk" });
    const [g] = await rpc<any[]>(db, guardianUser, "get_guardian_portal");
    const p = g.residents.find((r: any) => r.full_name === "Priya Sharma");
    expect(p.placement).toMatchObject({ room_number: "101", bed_label: "A" });
    expect(p.resident_code).toMatch(/^RES-/);
    const left = g.residents.find((r: any) => r.full_name === "Rahul Verma");
    expect(left.placement).toBeNull();
    // Still no direct table access, and no documents.
    expect(await q(db, guardianUser, `select 1 from public.residents`)).toHaveLength(0);
    expect(await q(db, guardianUser, `select 1 from public.resident_documents`)).toHaveLength(0);
    expect(await q(db, guardianUser, `select 1 from public.resident_emergency_contacts where resident_id = $1`, [priya])).toHaveLength(1);
  });

  it("changing a verified guardian's phone resets verification", async () => {
    await rpc(db, adminH1, "save_guardian", { p_org: orgA, p_guardian_id: guardianId, p_full_name: "Rajesh Sharma", p_phone: "9000000000", p_email: "father@example.com" });
    const [g] = await rpc<any[]>(db, guardianUser, "get_guardian_portal");
    expect(g.verification_status).toBe("unverified");
  });

  it("a resident who leaves loses portal access", async () => {
    const [alloc] = await q<{ id: string }>(db, ownerA, `select id from public.bed_allocations where resident_id = $1 and status = 'active'`, [priya]);
    await rpc(db, ownerA, "end_allocation", { p_allocation_id: alloc.id, p_mark_left: true });
    expect(await rpc(db, residentUser, "get_resident_portal")).toEqual([]);
    expect(await q(db, residentUser, `select 1 from public.residents`)).toHaveLength(0);
  });
});

describe("documents and storage", () => {
  let mira: string;
  beforeAll(async () => {
    mira = (await register(adminH1, { p_profile: { full_name: "Mira Kapoor", phone: "9876500003" } })).resident_id;
  });

  const path = (res: string, file = "aadhaar.pdf") => `${orgA}/${res}/${file}`;

  it("uploads go only under the resident's folder, by staff who manage residents", async () => {
    await q(db, adminH1, `insert into storage.objects (bucket_id, name) values ('resident-documents', $1)`, [path(mira)]);
    await q(db, adminH1, `insert into public.resident_documents (organization_id, resident_id, doc_type, title, storage_path)
                         values ($1, $2, 'id_proof', 'Aadhaar', $3)`, [orgA, mira, path(mira)]);
    await expect(q(db, wardenH1, `insert into storage.objects (bucket_id, name) values ('resident-documents', $1)`, [path(mira, "x.pdf")]))
      .rejects.toThrow(/row-level security/);
    await expect(q(db, adminH1, `insert into public.resident_documents (organization_id, resident_id, doc_type, title, storage_path)
                                 values ($1, $2, 'other', 'Wrong', $3)`, [orgA, mira, path(priya, "y.pdf")]))
      .rejects.toThrow(/row-level security/);
    await expect(q(db, adminH2, `insert into storage.objects (bucket_id, name) values ('resident-documents', $1)`, [path(mira, "z.pdf")]))
      .rejects.toThrow(/row-level security/);
  });

  it("documents are visible only with documents.view; the warden can see the photo but not the documents", async () => {
    expect(await q(db, adminH1, `select 1 from storage.objects where name = $1`, [path(mira)])).toHaveLength(1);
    expect(await q(db, wardenH1, `select 1 from storage.objects where name = $1`, [path(mira)])).toHaveLength(0);
    expect(await q(db, wardenH1, `select 1 from public.resident_documents where resident_id = $1`, [mira])).toHaveLength(0);
    expect(await q(db, accountantA, `select 1 from storage.objects where name = $1`, [path(mira)])).toHaveLength(0);

    const photo = `${orgA}/${mira}/photo/me.jpg`;
    await q(db, adminH1, `insert into storage.objects (bucket_id, name) values ('resident-documents', $1)`, [photo]);
    await q(db, adminH1, `update public.residents set photo_path = $1 where id = $2`, [photo, mira]);
    expect(await q(db, wardenH1, `select 1 from storage.objects where name = $1`, [photo])).toHaveLength(1);
    await expect(q(db, adminH1, `update public.residents set photo_path = $1 where id = $2`, [`${orgA}/${priya}/photo/me.jpg`, mira]))
      .rejects.toThrow(/Invalid photo location/);
  });

  it("the database records who verified a document", async () => {
    await q(db, adminH1, `update public.resident_documents set verified_at = '2000-01-01' where resident_id = $1`, [mira]);
    const [d] = await q<any>(db, adminH1, `select verified_by, verified_at > now() - interval '1 minute' as recent from public.resident_documents where resident_id = $1`, [mira]);
    expect(d).toEqual({ verified_by: adminH1.id, recent: true });
  });
});

describe("function exposure", () => {
  it("new internal helpers are not callable by app users", async () => {
    await expect(q(db, ownerA, `select public._mask_id('123456789')`)).rejects.toThrow(/permission denied/);
    await expect(q(db, ownerA, `select public._can_manage_guardian(gen_random_uuid())`)).rejects.toThrow(/permission denied/);
    await expect(q(db, null, `select public.get_resident_portal()`)).rejects.toThrow(/permission denied/);
  });
});
