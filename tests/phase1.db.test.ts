import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createTestDb, createUser, q, rpc, type TestUser } from "./db-harness";

let db: PGlite;
let ownerA: TestUser, ownerB: TestUser, adminA: TestUser, accountantA: TestUser, stranger: TestUser, platform: TestUser;
let orgA: string, orgB: string;

async function inviteAndAccept(org: string, by: TestUser, user: TestUser, role: string) {
  const inv = await rpc<{ token: string }>(db, by, "create_invitation", { p_org: org, p_email: user.email, p_role_key: role });
  await rpc(db, user, "accept_invitation", { p_token: inv.token });
}

beforeAll(async () => {
  db = await createTestDb();
  ownerA = await createUser(db, "owner.a@example.com", "Owner A");
  ownerB = await createUser(db, "owner.b@example.com", "Owner B");
  adminA = await createUser(db, "admin.a@example.com");
  accountantA = await createUser(db, "accounts.a@example.com");
  stranger = await createUser(db, "stranger@example.com");
  platform = await createUser(db, "platform@example.com");
  await db.query(`insert into public.platform_admins (user_id) values ($1)`, [platform.id]);

  orgA = await rpc<string>(db, ownerA, "create_organization", { p_name: "Sunrise Hostels", p_slug: "sunrise" });
  orgB = await rpc<string>(db, ownerB, "create_organization", { p_name: "Lakeview Stays", p_slug: "lakeview" });
  await inviteAndAccept(orgA, ownerA, adminA, "org_admin");
  await inviteAndAccept(orgA, ownerA, accountantA, "accountant");
});

describe("schema & seed", () => {
  it("creates a profile for each new auth user", async () => {
    const rows = await q(db, ownerA, `select full_name, email from public.profiles where id = $1`, [ownerA.id]);
    expect(rows).toEqual([{ full_name: "Owner A", email: "owner.a@example.com" }]);
  });

  it("seeds the 10 system roles and leaves paid plan prices unset", async () => {
    const roles = await q(db, ownerA, `select key from public.roles where organization_id is null`);
    expect(roles).toHaveLength(10);
    const plans = await q<{ code: string; price_monthly: string | null }>(
      db, null, `select code, price_monthly from public.plans order by sort_order`);
    expect(plans.map((p) => p.code)).toEqual(["free_trial", "starter", "professional", "enterprise"]);
    expect(plans.filter((p) => p.code !== "free_trial").every((p) => p.price_monthly === null)).toBe(true);
  });

  it("gives the creator the owner role, settings and a trial subscription", async () => {
    const ctx = await rpc<any>(db, ownerA, "get_my_context");
    const org = ctx.organizations.find((o: any) => o.id === orgA);
    expect(org.roles.map((r: any) => r.key)).toEqual(["org_owner"]);
    expect(org.permissions).toContain("subscription.manage");
    expect(org.subscription_active).toBe(true);
    const subs = await q(db, ownerA, `select status from public.subscriptions where organization_id = $1`, [orgA]);
    expect(subs).toEqual([{ status: "trialing" }]);
  });

  it("rejects a duplicate organization slug", async () => {
    await expect(rpc(db, stranger, "create_organization", { p_name: "Copy", p_slug: "sunrise" }))
      .rejects.toThrow(/already taken/);
  });
});

describe("tenant isolation", () => {
  const tenantTables = [
    "organizations", "organization_settings", "organization_members", "member_roles",
    "subscriptions", "organization_invitations", "audit_logs",
  ];

  it.each(tenantTables)("owner B cannot read organization A rows in %s", async (table) => {
    const col = table === "organizations" ? "id" : "organization_id";
    const rows = await q(db, ownerB, `select 1 from public.${table} where ${col} = $1`, [orgA]);
    expect(rows).toHaveLength(0);
  });

  it("owner A does see organization A rows", async () => {
    const audit = await q(db, ownerA, `select 1 from public.audit_logs where organization_id = $1`, [orgA]);
    expect(audit.length).toBeGreaterThan(0);
    const members = await q(db, ownerA, `select 1 from public.organization_members where organization_id = $1`, [orgA]);
    expect(members).toHaveLength(3);
  });

  it("owner B cannot read profiles of organization A staff", async () => {
    expect(await q(db, ownerB, `select 1 from public.profiles where id = $1`, [ownerA.id])).toHaveLength(0);
  });

  it("owner B cannot change organization A settings", async () => {
    const rows = await q(db, ownerB,
      `update public.organization_settings set city = 'Hacked' where organization_id = $1 returning 1`, [orgA]);
    expect(rows).toHaveLength(0);
  });

  it("owner B cannot invite into or manage organization A", async () => {
    await expect(rpc(db, ownerB, "create_invitation", { p_org: orgA, p_email: "x@example.com", p_role_key: "accountant" }))
      .rejects.toThrow(/permission/);
    await expect(rpc(db, ownerB, "get_org_overview", { p_org: orgA })).rejects.toThrow(/permission/);
    await expect(rpc(db, ownerB, "change_subscription_plan", { p_org: orgA, p_plan_code: "starter" }))
      .rejects.toThrow(/permission/);
  });

  it("anonymous users only see the public plan catalogue", async () => {
    expect((await q(db, null, `select 1 from public.plans`)).length).toBe(4);
    await expect(q(db, null, `select 1 from public.organizations`)).rejects.toThrow(/permission denied/);
  });
});

describe("privilege protection", () => {
  it("blocks direct writes to membership, role, org and platform tables", async () => {
    const attempts = [
      [`insert into public.member_roles (organization_id, member_id, role_id) select organization_id, id, (select id from public.roles where key='org_owner') from public.organization_members where user_id = $1`, [accountantA.id]],
      [`update public.organizations set status = 'active' where id = $1`, [orgA]],
      [`insert into public.organization_members (organization_id, user_id) values ($1, $2)`, [orgA, stranger.id]],
      [`insert into public.platform_admins (user_id) values ($1)`, [stranger.id]],
      [`insert into public.subscriptions (organization_id, plan_id, status) select $1, id, 'active' from public.plans limit 1`, [orgA]],
      [`delete from public.audit_logs`, []],
    ] as const;
    for (const [sql, params] of attempts) {
      await expect(q(db, ownerA, sql, [...params])).rejects.toThrow(/permission denied/);
    }
  });

  it("users cannot change their own roles", async () => {
    const [me] = await q<{ id: string }>(db, adminA, `select id from public.organization_members where user_id = $1`, [adminA.id]);
    await expect(rpc(db, adminA, "assign_member_role", { p_member_id: me.id, p_role_key: "org_owner" }))
      .rejects.toThrow(/own roles/);
    const [mr] = await q<{ id: string }>(db, adminA, `select id from public.member_roles where member_id = $1`, [me.id]);
    await expect(rpc(db, adminA, "revoke_member_role", { p_member_role_id: mr.id })).rejects.toThrow(/own roles/);
  });

  it("an admin cannot grant owner/admin roles or remove an owner", async () => {
    await expect(rpc(db, adminA, "create_invitation", { p_org: orgA, p_email: "new@example.com", p_role_key: "org_admin" }))
      .rejects.toThrow(/Only an organization owner/);
    const [ownerRole] = await q<{ id: string }>(db, ownerA,
      `select mr.id from public.member_roles mr join public.organization_members m on m.id = mr.member_id where m.user_id = $1`, [ownerA.id]);
    await expect(rpc(db, adminA, "revoke_member_role", { p_member_role_id: ownerRole.id }))
      .rejects.toThrow(/Only an organization owner/);
    const [ownerMember] = await q<{ id: string }>(db, ownerA,
      `select id from public.organization_members where user_id = $1`, [ownerA.id]);
    await expect(rpc(db, adminA, "set_member_status", { p_member_id: ownerMember.id, p_status: "disabled" }))
      .rejects.toThrow(/Only an owner/);
  });

  it("an accountant has finance permissions but cannot manage staff or see invitations", async () => {
    const ctx = await rpc<any>(db, accountantA, "get_my_context");
    const perms: string[] = ctx.organizations[0].permissions;
    expect(perms).toContain("invoices.manage");
    expect(perms).not.toContain("members.manage");
    expect(await q(db, accountantA, `select 1 from public.organization_invitations`)).toHaveLength(0);
    expect(await q(db, accountantA, `select 1 from public.organization_members where user_id <> $1`, [accountantA.id])).toHaveLength(0);
    await expect(rpc(db, accountantA, "create_invitation", { p_org: orgA, p_email: "y@example.com", p_role_key: "accountant" }))
      .rejects.toThrow(/permission/);
  });

  it("branch roles require a branch of this organization", async () => {
    await expect(rpc(db, ownerA, "create_invitation", { p_org: orgA, p_email: "w@example.com", p_role_key: "warden" }))
      .rejects.toThrow(/branch role/);
    await expect(rpc(db, ownerA, "create_invitation", {
      p_org: orgA, p_email: "w@example.com", p_role_key: "warden", p_hostel_id: "11111111-1111-1111-1111-111111111111",
    })).rejects.toThrow(/does not belong/);
  });

  it("resident/guardian roles cannot be granted as staff roles", async () => {
    await expect(rpc(db, ownerA, "create_invitation", { p_org: orgA, p_email: "r@example.com", p_role_key: "resident" }))
      .rejects.toThrow(/resident registration/);
  });

  it("keeps at least one owner", async () => {
    const coOwner = await createUser(db, "coowner.a@example.com");
    await inviteAndAccept(orgA, ownerA, coOwner, "org_owner");
    const [coOwnerRole] = await q<{ id: string }>(db, ownerA,
      `select mr.id from public.member_roles mr join public.organization_members m on m.id = mr.member_id where m.user_id = $1`, [coOwner.id]);
    // Two owners: the first owner may remove the second.
    await rpc(db, ownerA, "revoke_member_role", { p_member_role_id: coOwnerRole.id });
    expect(await q(db, ownerA, `select 1 from public.member_roles where id = $1`, [coOwnerRole.id])).toHaveLength(0);
  });
});

describe("invitations", () => {
  it("only the invited email can accept, and a token works once", async () => {
    const invitee = await createUser(db, "late.joiner@example.com");
    const inv = await rpc<{ token: string }>(db, ownerA, "create_invitation", {
      p_org: orgA, p_email: "Late.Joiner@Example.com", p_role_key: "accountant",
    });
    await expect(rpc(db, stranger, "accept_invitation", { p_token: inv.token })).rejects.toThrow(/different email/);
    expect(await rpc<string>(db, invitee, "accept_invitation", { p_token: inv.token })).toBe(orgA);
    await expect(rpc(db, invitee, "accept_invitation", { p_token: inv.token })).rejects.toThrow(/already been accepted/);
  });

  it("stores only a hash of the token and keeps it out of audit logs", async () => {
    const inv = await rpc<{ invitation_id: string; token: string }>(db, ownerA, "create_invitation", {
      p_org: orgA, p_email: "hash.check@example.com", p_role_key: "accountant",
    });
    const raw = await db.query(`select 1 from public.organization_invitations where token_hash = $1`, [inv.token]);
    expect(raw.rows).toHaveLength(0);
    const leaks = await db.query(`select 1 from public.audit_logs where new_data ? 'token_hash' or old_data ? 'token_hash'`);
    expect(leaks.rows).toHaveLength(0);
    // Revoking frees the pending seat and makes the link unusable.
    const invitee = await createUser(db, "hash.check@example.com");
    await expect(rpc(db, accountantA, "revoke_invitation", { p_invitation_id: inv.invitation_id })).rejects.toThrow(/permission/);
    await rpc(db, ownerA, "revoke_invitation", { p_invitation_id: inv.invitation_id });
    await expect(rpc(db, invitee, "accept_invitation", { p_token: inv.token })).rejects.toThrow(/already been revoked/);
  });

  it("rejects expired invitations", async () => {
    const late = await createUser(db, "expired@example.com");
    const inv = await rpc<{ invitation_id: string; token: string }>(db, ownerA, "create_invitation", {
      p_org: orgA, p_email: late.email, p_role_key: "accountant",
    });
    await db.query(`update public.organization_invitations set expires_at = now() - interval '1 minute' where id = $1`, [inv.invitation_id]);
    await expect(rpc(db, late, "accept_invitation", { p_token: inv.token })).rejects.toThrow(/expired/);
  });

  it("enforces the plan's staff limit", async () => {
    await db.query(`update public.plans set max_staff = 6 where code = 'free_trial'`);
    // staff now: ownerA, adminA, accountantA, late.joiner = 4, plus pending invites
    const usage = (await rpc<any>(db, ownerA, "get_org_overview", { p_org: orgA })).usage;
    const room = 6 - usage.staff - usage.pending_staff_invitations;
    for (let i = 0; i < room; i++) {
      await rpc(db, ownerA, "create_invitation", { p_org: orgA, p_email: `fill${i}@example.com`, p_role_key: "accountant" });
    }
    await expect(rpc(db, ownerA, "create_invitation", { p_org: orgA, p_email: "overflow@example.com", p_role_key: "accountant" }))
      .rejects.toThrow(/allows 6 staff/);
    await db.query(`update public.plans set max_staff = 5 where code = 'free_trial'`);
  });
});

describe("subscriptions", () => {
  it("only the owner can change plans; trial plan switches keep history", async () => {
    await expect(rpc(db, adminA, "change_subscription_plan", { p_org: orgB, p_plan_code: "starter" })).rejects.toThrow(/permission/);
    await rpc(db, ownerB, "change_subscription_plan", { p_org: orgB, p_plan_code: "starter" });
    const subs = await q<{ status: string; end_reason: string | null }>(db, ownerB,
      `select status, end_reason from public.subscriptions where organization_id = $1 order by created_at, status`, [orgB]);
    expect(subs.map((s) => s.status).sort()).toEqual(["cancelled", "trialing"]);
  });

  it("expires trials on schedule and blocks paid upgrades without payment", async () => {
    await db.query(`update public.subscriptions set trial_ends_at = now() - interval '1 hour', current_period_end = now() - interval '1 hour'
                    where organization_id = $1 and status = 'trialing'`, [orgB]);
    const result = await db.query<{ r: any }>(`select public.process_subscription_lifecycle() as r`);
    expect(result.rows[0].r.expired).toBeGreaterThanOrEqual(1);
    expect(await rpc(db, ownerB, "org_subscription_active", { p_org: orgB })).toBe(false);
    await expect(rpc(db, ownerB, "change_subscription_plan", { p_org: orgB, p_plan_code: "professional" }))
      .rejects.toThrow(/payment/);
  });

  it("the lifecycle job is not callable by app users", async () => {
    await expect(q(db, ownerA, `select public.process_subscription_lifecycle()`)).rejects.toThrow(/permission denied/);
  });

  it("internal helper functions are not exposed to API roles", async () => {
    const exposed = await db.query<{ fn: string }>(`
      select p.oid::regprocedure::text as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and (left(p.proname, 1) = '_' or p.proname = 'process_subscription_lifecycle')
        and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))`);
    expect(exposed.rows).toEqual([]);
    await expect(q(db, ownerB, `select public._org_usage($1)`, [orgA])).rejects.toThrow(/permission denied/);
  });

  it("anon cannot call any HostelHub function", async () => {
    const exposed = await db.query<{ fn: string }>(`
      select p.proname as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      join pg_type t on t.oid = p.prorettype
      where n.nspname = 'public' and t.typname <> 'trigger' and has_function_privilege('anon', p.oid, 'execute')
        and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')`);
    expect(exposed.rows).toEqual([]);
  });
});

describe("platform admin", () => {
  it("non-admins cannot use platform functions or edit plans", async () => {
    await expect(rpc(db, ownerA, "platform_set_organization_status", { p_org: orgB, p_status: "suspended" }))
      .rejects.toThrow(/permission/);
    await expect(rpc(db, ownerA, "platform_overview")).rejects.toThrow(/permission/);
    const updated = await q(db, ownerA, `update public.plans set max_staff = 999 returning 1`);
    expect(updated).toHaveLength(0);
  });

  it("platform admins manage plans and subscriptions, but not tenant settings", async () => {
    const updated = await q(db, platform, `update public.plans set price_monthly = 1499 where code = 'starter' returning price_monthly`);
    expect(updated).toEqual([{ price_monthly: "1499.00" }]);
    await rpc(db, platform, "platform_assign_subscription", { p_org: orgB, p_plan_code: "starter", p_status: "active" });
    expect(await rpc(db, ownerB, "org_subscription_active", { p_org: orgB })).toBe(true);
    const overview = await rpc<any>(db, platform, "platform_overview");
    expect(overview.organizations).toBe(2);
    const edit = await q(db, platform, `update public.organization_settings set city = 'X' where organization_id = $1 returning 1`, [orgA]);
    expect(edit).toHaveLength(0);
  });

  it("suspending an organization removes staff access but shows the status", async () => {
    await rpc(db, platform, "platform_set_organization_status", { p_org: orgB, p_status: "suspended", p_reason: "Unpaid" });
    const ctx = await rpc<any>(db, ownerB, "get_my_context");
    expect(ctx.organizations[0].status).toBe("suspended");
    expect(await q(db, ownerB, `select 1 from public.organization_settings where organization_id = $1`, [orgB])).toHaveLength(0);
    expect(await rpc(db, ownerB, "has_permission", { p_org: orgB, p_permission: "settings.manage" })).toBe(false);
    await rpc(db, platform, "platform_set_organization_status", { p_org: orgB, p_status: "active" });
    expect(await rpc(db, ownerB, "has_permission", { p_org: orgB, p_permission: "settings.manage" })).toBe(true);
  });
});

describe("audit log", () => {
  it("records who changed what and cannot be altered, even by the database owner", async () => {
    await as(db, ownerA, () =>
      db.query(`update public.organization_settings set city = 'Chandigarh' where organization_id = $1`, [orgA]));
    const rows = await q<{ actor_id: string; new_data: any }>(db, ownerA,
      `select actor_id, new_data from public.audit_logs where entity_type = 'organization_settings' and action = 'update' and organization_id = $1`, [orgA]);
    expect(rows.at(-1)?.actor_id).toBe(ownerA.id);
    expect(rows.at(-1)?.new_data.city).toBe("Chandigarh");
    await expect(db.query(`update public.audit_logs set action = 'x'`)).rejects.toThrow(/append-only/);
    await expect(db.query(`delete from public.audit_logs`)).rejects.toThrow(/append-only/);
  });
});
