-- =====================================================================
-- HostelHub · Phase 1 · Authorization helpers, Row Level Security, grants
--
-- Rules:
--  * Every tenant table has RLS enabled. Nothing is readable without a policy.
--  * Membership / role tables have NO write policies: they change only
--    through SECURITY DEFINER functions that enforce who may grant what.
--  * Platform admins see organizations, plans, subscriptions and audit
--    logs, but are NOT given access to tenants' operational data.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Helper functions (SECURITY DEFINER so policies don't recurse into RLS)
-- ---------------------------------------------------------------------
create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid());
$$;

-- Active member of an active organization.
-- p_include_inactive_org lets members still see the org row (and its
-- suspended status) after a suspension.
create or replace function public.is_organization_member(p_org uuid, p_include_inactive_org boolean default false)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1
    from public.organization_members m
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = p_org
      and m.user_id = auth.uid()
      and m.status = 'active'
      and (p_include_inactive_org or o.status = 'active')
  );
$$;

create or replace function public.has_organization_role(p_org uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1
    from public.member_roles mr
    join public.organization_members m on m.id = mr.member_id
    join public.organizations o on o.id = mr.organization_id
    join public.roles r on r.id = mr.role_id
    where mr.organization_id = p_org
      and m.user_id = auth.uid()
      and m.status = 'active'
      and o.status = 'active'
      and r.key = any (p_roles)
  );
$$;

-- Does the caller hold a permission in the organization?
-- With p_hostel given, only organization-wide roles or roles assigned to
-- that branch count. With p_hostel null, any assignment counts.
create or replace function public.has_permission(p_org uuid, p_permission text, p_hostel uuid default null)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1
    from public.member_roles mr
    join public.organization_members m on m.id = mr.member_id
    join public.organizations o on o.id = mr.organization_id
    join public.roles r on r.id = mr.role_id
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions p on p.id = rp.permission_id
    where mr.organization_id = p_org
      and m.user_id = auth.uid()
      and m.status = 'active'
      and o.status = 'active'
      and p.key = p_permission
      and (p_hostel is null or r.scope = 'organization' or mr.hostel_id = p_hostel)
  );
$$;

-- Branch access: an organization-wide staff role, or a branch role
-- assigned to this hostel. Resident/guardian access is handled by
-- is_assigned_resident() / is_linked_guardian() (Phase 3).
create or replace function public.has_hostel_access(p_org uuid, p_hostel uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1
    from public.member_roles mr
    join public.organization_members m on m.id = mr.member_id
    join public.organizations o on o.id = mr.organization_id
    join public.roles r on r.id = mr.role_id
    where mr.organization_id = p_org
      and m.user_id = auth.uid()
      and m.status = 'active'
      and o.status = 'active'
      and (r.scope = 'organization' or (r.scope = 'hostel' and mr.hostel_id = p_hostel))
  );
$$;

-- Can the caller see this user's profile? (same organization + members.view)
create or replace function public.can_view_profile(p_user uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select p_user = auth.uid()
      or exists (
        select 1 from public.organization_members m
        where m.user_id = p_user
          and public.has_permission(m.organization_id, 'members.view')
      )
      or exists (
        select 1 from public.organization_invitations i
        where i.accepted_by = p_user and public.has_permission(i.organization_id, 'members.view')
      );
$$;

-- ---------------------------------------------------------------------
-- Enable RLS
-- ---------------------------------------------------------------------
alter table public.profiles                 enable row level security;
alter table public.platform_admins          enable row level security;
alter table public.plans                    enable row level security;
alter table public.organizations            enable row level security;
alter table public.organization_settings    enable row level security;
alter table public.subscriptions            enable row level security;
alter table public.roles                    enable row level security;
alter table public.permissions              enable row level security;
alter table public.role_permissions         enable row level security;
alter table public.organization_members     enable row level security;
alter table public.member_roles             enable row level security;
alter table public.organization_invitations enable row level security;
alter table public.audit_logs               enable row level security;

-- profiles
create policy profiles_select on public.profiles for select to authenticated
  using (public.can_view_profile(id) or public.is_platform_admin());
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- platform_admins
create policy platform_admins_select on public.platform_admins for select to authenticated
  using (public.is_platform_admin());

-- plans: public catalogue is readable by anyone; platform admins manage.
create policy plans_select_public on public.plans for select to anon, authenticated
  using (is_active and is_public);
create policy plans_select_admin on public.plans for select to authenticated
  using (public.is_platform_admin());
create policy plans_insert_admin on public.plans for insert to authenticated
  with check (public.is_platform_admin());
create policy plans_update_admin on public.plans for update to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

-- organizations: members (even of a suspended org) and platform admins read.
create policy organizations_select on public.organizations for select to authenticated
  using (public.is_organization_member(id, true) or public.is_platform_admin());

-- organization_settings
create policy org_settings_select on public.organization_settings for select to authenticated
  using (public.is_organization_member(organization_id) or public.is_platform_admin());
create policy org_settings_update on public.organization_settings for update to authenticated
  using (public.has_permission(organization_id, 'settings.manage'))
  with check (public.has_permission(organization_id, 'settings.manage'));

-- subscriptions
create policy subscriptions_select on public.subscriptions for select to authenticated
  using (public.has_permission(organization_id, 'subscription.view') or public.is_platform_admin());

-- roles / permissions catalogue
create policy roles_select on public.roles for select to authenticated
  using (organization_id is null or public.is_organization_member(organization_id));
create policy permissions_select on public.permissions for select to authenticated using (true);
create policy role_permissions_select on public.role_permissions for select to authenticated
  using (exists (select 1 from public.roles r where r.id = role_id
                 and (r.organization_id is null or public.is_organization_member(r.organization_id))));

-- organization_members: you see yourself; staff with members.view see the org.
create policy org_members_select on public.organization_members for select to authenticated
  using (user_id = (select auth.uid()) or public.has_permission(organization_id, 'members.view'));

-- member_roles: your own assignments, or members.view in the org.
create policy member_roles_select on public.member_roles for select to authenticated
  using (
    public.has_permission(organization_id, 'members.view')
    or exists (select 1 from public.organization_members m
               where m.id = member_id and m.user_id = (select auth.uid()))
  );

-- invitations: only people who can manage members.
create policy invitations_select on public.organization_invitations for select to authenticated
  using (public.has_permission(organization_id, 'members.manage'));

-- audit logs
create policy audit_logs_select on public.audit_logs for select to authenticated
  using (
    (organization_id is not null and public.has_permission(organization_id, 'audit.view'))
    or public.is_platform_admin()
  );

-- ---------------------------------------------------------------------
-- Grants (least privilege; RLS still applies on top)
-- ---------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;

grant usage on schema public to anon, authenticated;
grant select on public.plans to anon;
grant select on
  public.profiles, public.platform_admins, public.plans, public.organizations,
  public.organization_settings, public.subscriptions, public.roles, public.permissions,
  public.role_permissions, public.organization_members, public.member_roles,
  public.organization_invitations, public.audit_logs
to authenticated;

grant update (full_name, phone, avatar_url) on public.profiles to authenticated;
grant update (timezone, currency, locale, date_format, contact_email, contact_phone, address_line,
              city, state, pin_code, country, tax_id, invoice_prefix, logo_path, preferences)
  on public.organization_settings to authenticated;
grant insert (code, name, description, price_monthly, price_yearly, currency, trial_days, max_hostels,
              max_rooms, max_residents, max_staff, max_storage_mb, features, is_public, is_active, sort_order)
  on public.plans to authenticated;
grant update (name, description, price_monthly, price_yearly, currency, trial_days, max_hostels,
              max_rooms, max_residents, max_staff, max_storage_mb, features, is_public, is_active, sort_order)
  on public.plans to authenticated;

grant all on all tables in schema public to service_role;

-- Internal trigger functions are not callable by clients.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.audit_row_change() from public, anon, authenticated;

-- Helpers are needed by RLS for signed-in users only.
revoke execute on function public.is_platform_admin() from public, anon;
revoke execute on function public.is_organization_member(uuid, boolean) from public, anon;
revoke execute on function public.has_organization_role(uuid, text[]) from public, anon;
revoke execute on function public.has_permission(uuid, text, uuid) from public, anon;
revoke execute on function public.has_hostel_access(uuid, uuid) from public, anon;
revoke execute on function public.can_view_profile(uuid) from public, anon;
grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.is_organization_member(uuid, boolean) to authenticated;
grant execute on function public.has_organization_role(uuid, text[]) to authenticated;
grant execute on function public.has_permission(uuid, text, uuid) to authenticated;
grant execute on function public.has_hostel_access(uuid, uuid) to authenticated;
grant execute on function public.can_view_profile(uuid) to authenticated;
