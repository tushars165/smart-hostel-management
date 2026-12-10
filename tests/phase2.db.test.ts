import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDb, createUser, q, rpc, type TestUser } from "./db-harness";

let db: PGlite;
let ownerA: TestUser, ownerB: TestUser, wardenH1: TestUser, hostelAdminH1: TestUser, accountantA: TestUser;
let orgA: string, orgB: string, h1: string, h2: string, hB: string;

async function inviteAndAccept(org: string, by: TestUser, user: TestUser, role: string, hostel?: string) {
  const inv = await rpc<{ token: string }>(db, by, "create_invitation", {
    p_org: org, p_email: user.email, p_role_key: role, ...(hostel ? { p_hostel_id: hostel } : {}),
  });
  await rpc(db, user, "accept_invitation", { p_token: inv.token });
}

async function createHostel(user: TestUser, org: string, name: string, code: string, floors = 2) {
  const rows = await q<{ id: string }>(db, user,
    `insert into public.hostels (organization_id, name, code, total_floors) values ($1, $2, $3, $4) returning id`,
    [org, name, code, floors]);
  return rows[0].id;
}

async function floorOf(hostel: string, n = 0) {
  return (await db.query<{ id: string }>(`select id from public.floors where hostel_id = $1 and floor_number = $2`, [hostel, n])).rows[0].id;
}

async function createRoom(user: TestUser, org: string, hostel: string, number: string, sharing = "double", capacity = 2) {
  const rows = await q<{ id: string }>(db, user,
    `insert into public.rooms (organization_id, hostel_id, floor_id, room_number, sharing, capacity, monthly_rent, security_deposit)
     values ($1, $2, $3, $4, $5, $6, 8000, 10000) returning id`,
    [org, hostel, await floorOf(hostel), number, sharing, capacity]);
  return rows[0].id;
}

async function bedsOf(room: string) {
  return (await db.query<{ id: string; label: string; status: string }>(
    `select id, label, status from public.beds where room_id = $1 order by label`, [room])).rows;
}

async function createResident(user: TestUser, org: string, hostel: string, name: string) {
  const rows = await q<{ id: string }>(db, user,
    `insert into public.residents (organization_id, hostel_id, full_name) values ($1, $2, $3) returning id`, [org, hostel, name]);
  return rows[0].id;
}

beforeAll(async () => {
  db = await createTestDb();
  ownerA = await createUser(db, "owner.a@example.com");
  ownerB = await createUser(db, "owner.b@example.com");
  wardenH1 = await createUser(db, "warden.h1@example.com");
  hostelAdminH1 = await createUser(db, "hadmin.h1@example.com");
  accountantA = await createUser(db, "accounts.a@example.com");

  orgA = await rpc<string>(db, ownerA, "create_organization", { p_name: "Sunrise Hostels", p_slug: "sunrise" });
  orgB = await rpc<string>(db, ownerB, "create_organization", { p_name: "Lakeview Stays", p_slug: "lakeview" });
  // Org A on a multi-branch plan; org B stays on the free trial (1 branch).
  await db.query(`update public.subscriptions set plan_id = (select id from public.plans where code = 'professional')
                  where organization_id = $1`, [orgA]);

  h1 = await createHostel(ownerA, orgA, "Chandigarh Hostel", "CHD-1");
  h2 = await createHostel(ownerA, orgA, "Mohali Hostel", "MOH-1");
  hB = await createHostel(ownerB, orgB, "Delhi Hostel", "DEL-1");

  await inviteAndAccept(orgA, ownerA, wardenH1, "warden", h1);
  await inviteAndAccept(orgA, ownerA, hostelAdminH1, "hostel_admin", h1);
  await inviteAndAccept(orgA, ownerA, accountantA, "accountant");
});

describe("branches and plan limits", () => {
  it("creates floors from total_floors", async () => {
    const floors = await q(db, ownerA, `select floor_number, name from public.floors where hostel_id = $1 order by 1`, [h1]);
    expect(floors).toEqual([{ floor_number: 0, name: "Ground floor" }, { floor_number: 1, name: "Floor 1" }]);
  });

  it("enforces the plan's branch limit in the database", async () => {
    await expect(createHostel(ownerB, orgB, "Jaipur Hostel", "JAI-1")).rejects.toThrow(/allows 1 hostel branches/);
  });

  it("branch roles can now be assigned to a real branch only", async () => {
    await expect(rpc(db, ownerA, "create_invitation", {
      p_org: orgA, p_email: "x@example.com", p_role_key: "warden", p_hostel_id: hB,
    })).rejects.toThrow(/does not belong/);
  });

  it("deletes an empty branch with its floors, but not one with rooms", async () => {
    const tmp = await createHostel(ownerA, orgA, "Temp Hostel", "TMP-1", 3);
    await q(db, ownerA, `delete from public.hostels where id = $1`, [tmp]);
    expect((await db.query(`select 1 from public.floors where hostel_id = $1`, [tmp])).rows).toHaveLength(0);
    const withRoom = await createHostel(ownerA, orgA, "Busy Hostel", "BSY-1", 1);
    await createRoom(ownerA, orgA, withRoom, "1", "single", 1);
    await expect(q(db, ownerA, `delete from public.hostels where id = $1`, [withRoom])).rejects.toThrow(/foreign key/);
    await db.query(`delete from public.rooms where hostel_id = $1`, [withRoom]);
    await db.query(`delete from public.hostels where id = $1`, [withRoom]);
  });

  it("a branch admin cannot create new branches", async () => {
    await expect(createHostel(hostelAdminH1, orgA, "Rogue", "ROG-1")).rejects.toThrow(/row-level security/);
  });

  it("a branch admin can edit their own branch but not another", async () => {
    await q(db, hostelAdminH1, `update public.hostels set city = 'Chandigarh' where id = $1`, [h1]);
    const other = await q(db, hostelAdminH1, `update public.hostels set city = 'X' where id = $1 returning id`, [h2]);
    expect(other).toHaveLength(0);
  });
});

describe("rooms and beds", () => {
  let room: string;
  beforeAll(async () => {
    room = await createRoom(ownerA, orgA, h1, "101", "triple", 3);
  });

  it("creates one bed per capacity slot", async () => {
    expect((await bedsOf(room)).map((b) => b.label)).toEqual(["A", "B", "C"]);
  });

  it("rejects a sharing type that doesn't match the capacity", async () => {
    await expect(createRoom(ownerA, orgA, h1, "102", "double", 3)).rejects.toThrow(/rooms_sharing_capacity/);
  });

  it("rejects a room that points at another organization's branch", async () => {
    await expect(q(db, ownerA,
      `insert into public.rooms (organization_id, hostel_id, floor_id, room_number, sharing, capacity, monthly_rent)
       values ($1, $2, $3, 'X1', 'single', 1, 100)`, [orgA, hB, await floorOf(hB)])).rejects.toThrow();
  });

  it("clients cannot change a bed's status directly", async () => {
    const [bed] = await bedsOf(room);
    await expect(q(db, ownerA, `update public.beds set status = 'occupied' where id = $1`, [bed.id]))
      .rejects.toThrow(/permission denied/);
  });

  it("blocks and releases a bed with a reason", async () => {
    const bed = (await bedsOf(room))[2];
    await expect(rpc(db, ownerA, "set_bed_status", { p_bed_id: bed.id, p_status: "blocked" })).rejects.toThrow(/reason/);
    await rpc(db, ownerA, "set_bed_status", { p_bed_id: bed.id, p_status: "maintenance", p_reason: "Broken frame" });
    expect((await bedsOf(room))[2].status).toBe("maintenance");
    await rpc(db, ownerA, "set_bed_status", { p_bed_id: bed.id, p_status: "available" });
  });
});

describe("branch-level access", () => {
  let roomH2: string;
  beforeAll(async () => {
    roomH2 = await createRoom(ownerA, orgA, h2, "201", "single", 1);
  });

  it("a warden sees rooms of their branch only", async () => {
    const rows = await q<{ hostel_id: string }>(db, wardenH1, `select distinct hostel_id from public.rooms`);
    expect(rows.map((r) => r.hostel_id)).toEqual([h1]);
    const hostels = await q<{ id: string }>(db, wardenH1, `select id from public.hostels`);
    expect(hostels.map((h) => h.id)).toEqual([h1]);
  });

  it("a warden cannot create or edit rooms", async () => {
    await expect(createRoom(wardenH1, orgA, h1, "199", "single", 1)).rejects.toThrow(/row-level security/);
  });

  it("a branch admin cannot add rooms to another branch", async () => {
    await expect(createRoom(hostelAdminH1, orgA, h2, "299", "single", 1)).rejects.toThrow(/row-level security/);
    const bed = (await bedsOf(roomH2))[0];
    await expect(rpc(db, hostelAdminH1, "set_bed_status", { p_bed_id: bed.id, p_status: "blocked", p_reason: "x" }))
      .rejects.toThrow(/cannot manage rooms/);
  });

  it("an accountant sees branches but not rooms, and cannot allocate", async () => {
    expect(await q(db, accountantA, `select id from public.hostels`)).toHaveLength(2);
    expect(await q(db, accountantA, `select id from public.rooms`)).toHaveLength(0);
    const bed = (await bedsOf(roomH2))[0];
    const resident = await createResident(ownerA, orgA, h2, "Accountant Test");
    await expect(rpc(db, accountantA, "allocate_bed", { p_bed_id: bed.id, p_resident_id: resident }))
      .rejects.toThrow(/cannot allocate/);
  });

  it("organization B sees none of organization A's Phase 2 data", async () => {
    for (const t of ["hostels", "floors", "rooms", "beds", "residents", "bed_allocations", "bed_reservations",
                     "room_types", "hostel_policies", "hostel_contacts", "room_inspections", "room_change_requests"]) {
      const rows = await q(db, ownerB, `select 1 from public.${t} where organization_id = $1`, [orgA]);
      expect(rows, t).toHaveLength(0);
    }
  });
});

describe("allocation", () => {
  let room: string, beds: { id: string }[], asha: string, ravi: string, meena: string;
  beforeAll(async () => {
    room = await createRoom(ownerA, orgA, h1, "110", "double", 2);
    beds = await bedsOf(room);
    asha = await createResident(ownerA, orgA, h1, "Asha Verma");
    ravi = await createResident(ownerA, orgA, h1, "Ravi Kumar");
    meena = await createResident(ownerA, orgA, h1, "Meena Joshi");
  });

  it("allocates a bed and copies the room's rent", async () => {
    const id = await rpc<string>(db, ownerA, "allocate_bed", { p_bed_id: beds[0].id, p_resident_id: asha });
    const [a] = await q<{ monthly_rent: string; status: string }>(db, ownerA,
      `select monthly_rent, status from public.bed_allocations where id = $1`, [id]);
    expect(a).toEqual({ monthly_rent: "8000.00", status: "active" });
    expect((await bedsOf(room))[0].status).toBe("occupied");
  });

  it("refuses to double-book a bed", async () => {
    await expect(rpc(db, ownerA, "allocate_bed", { p_bed_id: beds[0].id, p_resident_id: ravi })).rejects.toThrow(/occupied/);
  });

  it("refuses a second bed for the same resident", async () => {
    await expect(rpc(db, ownerA, "allocate_bed", { p_bed_id: beds[1].id, p_resident_id: asha })).rejects.toThrow(/already has a bed/);
  });

  it("the unique index stops double booking even without the function", async () => {
    await expect(db.query(
      `insert into public.bed_allocations (organization_id, hostel_id, bed_id, resident_id, monthly_rent)
       values ($1, $2, $3, $4, 1)`, [orgA, h1, beds[0].id, ravi])).rejects.toThrow(/one_active_per_bed/);
  });

  it("clients cannot write allocation rows directly", async () => {
    await expect(q(db, ownerA,
      `insert into public.bed_allocations (organization_id, hostel_id, bed_id, resident_id, monthly_rent)
       values ($1, $2, $3, $4, 1)`, [orgA, h1, beds[1].id, ravi])).rejects.toThrow(/permission denied/);
  });

  it("won't shrink a room below its occupied beds", async () => {
    await q(db, ownerA, `update public.rooms set sharing = 'single', capacity = 1 where id = $1`, [room]);
    expect(await bedsOf(room)).toHaveLength(1); // the free bed B was removed
    await q(db, ownerA, `update public.rooms set sharing = 'double', capacity = 2 where id = $1`, [room]);
    beds = await bedsOf(room);
    expect(beds.map((b) => (b as any).label)).toEqual(["A", "B"]);
    const room2 = await createRoom(ownerA, orgA, h1, "111", "double", 2);
    const r2beds = await bedsOf(room2);
    await rpc(db, ownerA, "allocate_bed", { p_bed_id: r2beds[1].id, p_resident_id: meena });
    await expect(q(db, ownerA, `update public.rooms set sharing = 'single', capacity = 1 where id = $1`, [room2]))
      .resolves.toBeDefined(); // bed A is free, so it goes
    expect((await bedsOf(room2)).map((b) => b.label)).toEqual(["B"]);
  });

  it("transfers a resident and frees the old bed", async () => {
    const [current] = await q<{ id: string }>(db, ownerA,
      `select id from public.bed_allocations where resident_id = $1 and status = 'active'`, [asha]);
    const newId = await rpc<string>(db, ownerA, "transfer_allocation", {
      p_allocation_id: current.id, p_new_bed_id: beds[1].id, p_reason: "Closer to the window",
    });
    const rows = await q<{ id: string; status: string; previous_allocation_id: string | null }>(db, ownerA,
      `select id, status, previous_allocation_id from public.bed_allocations where resident_id = $1 order by created_at`, [asha]);
    expect(rows.map((r) => r.status)).toEqual(["ended", "active"]);
    expect(rows[1]).toMatchObject({ id: newId, previous_allocation_id: current.id });
    expect((await bedsOf(room)).map((b) => b.status)).toEqual(["available", "occupied"]);
  });

  it("ends an allocation and can mark the resident as left", async () => {
    const [current] = await q<{ id: string }>(db, ownerA,
      `select id from public.bed_allocations where resident_id = $1 and status = 'active'`, [asha]);
    await rpc(db, ownerA, "end_allocation", { p_allocation_id: current.id, p_reason: "Course finished", p_mark_left: true });
    expect((await bedsOf(room))[1].status).toBe("available");
    const [r] = await q(db, ownerA, `select status from public.residents where id = $1`, [asha]);
    expect(r).toEqual({ status: "left" });
    await expect(rpc(db, ownerA, "end_allocation", { p_allocation_id: current.id })).rejects.toThrow(/already ended/);
  });

  it("won't delete a room with allocation history", async () => {
    await expect(q(db, ownerA, `delete from public.rooms where id = $1`, [room])).rejects.toThrow(/allocation history/);
  });

  it("won't deactivate a branch with occupied beds", async () => {
    await expect(q(db, ownerA, `update public.hostels set status = 'inactive' where id = $1`, [h1]))
      .rejects.toThrow(/occupied or reserved/);
  });

  it("a warden of another branch cannot allocate here", async () => {
    const roomH2 = await createRoom(ownerA, orgA, h2, "250", "single", 1);
    const bed = (await bedsOf(roomH2))[0];
    await expect(rpc(db, hostelAdminH1, "allocate_bed", { p_bed_id: bed.id, p_resident_id: ravi })).rejects.toThrow(/cannot allocate/);
  });
});

describe("reservations and room changes", () => {
  let room: string, beds: { id: string; status: string }[], neha: string, arjun: string;
  beforeAll(async () => {
    room = await createRoom(ownerA, orgA, h1, "120", "double", 2);
    beds = await bedsOf(room);
    neha = await createResident(ownerA, orgA, h1, "Neha Singh");
    arjun = await createResident(ownerA, orgA, h1, "Arjun Mehta");
  });

  it("holds a bed for one resident and lets only them take it", async () => {
    const until = new Date(Date.now() + 3 * 86400000).toISOString();
    const resId = await rpc<string>(db, ownerA, "reserve_bed", { p_bed_id: beds[0].id, p_reserved_until: until, p_resident_id: neha });
    expect((await bedsOf(room))[0].status).toBe("reserved");
    await expect(rpc(db, ownerA, "allocate_bed", { p_bed_id: beds[0].id, p_resident_id: arjun })).rejects.toThrow(/reserved for someone else/);
    await rpc(db, ownerA, "allocate_bed", { p_bed_id: beds[0].id, p_resident_id: neha });
    const [r] = await q(db, ownerA, `select status from public.bed_reservations where id = $1`, [resId]);
    expect(r).toEqual({ status: "converted" });
  });

  it("cancels a guest hold and frees the bed", async () => {
    const until = new Date(Date.now() + 86400000).toISOString();
    const resId = await rpc<string>(db, ownerA, "reserve_bed", { p_bed_id: beds[1].id, p_reserved_until: until, p_guest_name: "Walk-in" });
    await rpc(db, ownerA, "cancel_reservation", { p_reservation_id: resId, p_reason: "Changed plans" });
    expect((await bedsOf(room))[1].status).toBe("available");
  });

  it("expires overdue holds in the hourly job", async () => {
    const until = new Date(Date.now() + 86400000).toISOString();
    const resId = await rpc<string>(db, ownerA, "reserve_bed", { p_bed_id: beds[1].id, p_reserved_until: until, p_guest_name: "Late" });
    await db.query(`update public.bed_reservations set reserved_until = now() - interval '1 minute' where id = $1`, [resId]);
    await expect(q(db, ownerA, `select public.process_bed_reservations()`)).rejects.toThrow(/permission denied/);
    const [{ n }] = (await db.query<{ n: number }>(`select public.process_bed_reservations() as n`)).rows;
    expect(n).toBe(1);
    expect((await bedsOf(room))[1].status).toBe("available");
  });

  it("approving a room change moves the resident", async () => {
    const [alloc] = await q<{ id: string }>(db, ownerA,
      `select id from public.bed_allocations where resident_id = $1 and status = 'active'`, [neha]);
    const reqId = await rpc<string>(db, hostelAdminH1, "create_room_change_request", { p_allocation_id: alloc.id, p_reason: "Noise" });
    await expect(rpc(db, hostelAdminH1, "create_room_change_request", { p_allocation_id: alloc.id, p_reason: "Again" }))
      .rejects.toThrow(/already has a pending/);
    const newAlloc = await rpc<string>(db, hostelAdminH1, "decide_room_change_request", {
      p_request_id: reqId, p_approve: true, p_new_bed_id: beds[1].id,
    });
    const [req] = await q(db, ownerA, `select status, new_allocation_id from public.room_change_requests where id = $1`, [reqId]);
    expect(req).toEqual({ status: "completed", new_allocation_id: newAlloc });
    expect((await bedsOf(room)).map((b) => b.status)).toEqual(["available", "occupied"]);
  });
});

describe("media storage", () => {
  const path = () => `${orgA}/hostels/${h1}/front.jpg`;

  it("only branch managers can upload, and other orgs can't read", async () => {
    await expect(q(db, ownerB, `insert into storage.objects (bucket_id, name) values ('hostel-media', $1)`, [path()]))
      .rejects.toThrow(/row-level security/);
    await expect(q(db, wardenH1, `insert into storage.objects (bucket_id, name) values ('hostel-media', $1)`, [path()]))
      .rejects.toThrow(/row-level security/);
    await q(db, ownerA, `insert into storage.objects (bucket_id, name) values ('hostel-media', $1)`, [path()]);
    expect(await q(db, wardenH1, `select name from storage.objects where name = $1`, [path()])).toHaveLength(1);
    expect(await q(db, ownerB, `select name from storage.objects where name = $1`, [path()])).toHaveLength(0);
  });

  it("rejects malformed or cross-tenant paths", async () => {
    await expect(q(db, ownerA, `insert into storage.objects (bucket_id, name) values ('hostel-media', $1)`,
      [`${orgA}/hostels/${hB}/x.jpg`])).rejects.toThrow(/row-level security/);
    await expect(q(db, ownerA, `insert into storage.objects (bucket_id, name) values ('hostel-media', $1)`,
      [`${orgA}/../x.jpg`])).rejects.toThrow(/row-level security/);
  });

  it("the bucket is private", async () => {
    const [b] = (await db.query(`select public from storage.buckets where id = 'hostel-media'`)).rows;
    expect(b).toEqual({ public: false });
  });
});

describe("usage and occupancy", () => {
  it("counts branches, rooms, beds and residents", async () => {
    const o = await rpc<any>(db, ownerA, "get_org_overview", { p_org: orgA });
    expect(o.usage.hostels).toBe(2);
    expect(o.usage.rooms).toBeGreaterThan(3);
    expect(o.usage.beds).toBeGreaterThan(o.usage.occupied_beds);
  });

  it("occupancy summary follows branch access", async () => {
    const all = await rpc<any[]>(db, ownerA, "get_occupancy_summary", { p_org: orgA });
    expect(all).toHaveLength(2);
    const warden = await rpc<any[]>(db, wardenH1, "get_occupancy_summary", { p_org: orgA });
    expect(warden.map((h) => h.hostel_id)).toEqual([h1]);
    expect(warden[0].occupied).toBeGreaterThan(0);
  });
});
