-- =====================================================================
-- HostelHub · Phase 1 · Server-side operations (RPC)
-- All privileged writes happen here, inside one transaction each, with
-- authorization checked in the database rather than in the browser.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Internal helpers (not exposed to clients)
-- ---------------------------------------------------------------------
create or replace function public._require_uid()
returns uuid language plpgsql stable as $$
declare v uuid := auth.uid();
begin
  if v is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  return v;
end $$;

create or replace function public._forbidden(p_msg text default 'You do not have permission to do this')
returns void language plpgsql as $$
begin
  raise exception '%', p_msg using errcode = '42501';
end $$;

-- Phase 1 has no hostels table yet, so no branch can be valid.
-- Phase 2 replaces this with a real lookup.
create or replace function public._hostel_in_org(p_org uuid, p_hostel uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select false;
$$;

create or replace function public._current_subscription(p_org uuid)
returns public.subscriptions language sql stable security definer set search_path = public, extensions as $$
  select * from public.subscriptions
  where organization_id = p_org and status in ('trialing', 'active', 'past_due')
  limit 1;
$$;

-- Usage counters. Hostels / rooms / residents are filled in by later phases
-- (each phase replaces this function as its tables arrive).
create or replace function public._org_usage(p_org uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object(
    'hostels',    0,
    'rooms',      0,
    'residents',  0,
    'staff', (
      select count(distinct m.id)
      from public.organization_members m
      join public.member_roles mr on mr.member_id = m.id
      join public.roles r on r.id = mr.role_id
      where m.organization_id = p_org and m.status = 'active' and r.scope <> 'self'
    ),
    'pending_staff_invitations', (
      select count(distinct i.email)
      from public.organization_invitations i
      join public.roles r on r.id = i.role_id
      where i.organization_id = p_org and i.status = 'pending' and i.expires_at > now() and r.scope <> 'self'
    ),
    'storage_mb', 0
  );
$$;

-- Raises if adding p_extra staff would exceed the plan.
create or replace function public._check_staff_limit(p_org uuid, p_extra integer default 1)
returns void language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_sub public.subscriptions := public._current_subscription(p_org);
  v_limit integer;
  v_usage jsonb := public._org_usage(p_org);
begin
  if v_sub.id is null then
    raise exception 'This organization has no active subscription' using errcode = 'P0001';
  end if;
  select max_staff into v_limit from public.plans where id = v_sub.plan_id;
  if v_limit is not null
     and (v_usage ->> 'staff')::int + (v_usage ->> 'pending_staff_invitations')::int + p_extra > v_limit then
    raise exception 'Your plan allows % staff accounts. Upgrade the plan or remove pending invitations.', v_limit
      using errcode = 'P0001';
  end if;
end $$;

-- Who may grant which role:
--  * members.manage is required;
--  * org_owner / org_admin can only be granted by an owner;
--  * self roles (resident / guardian) come from resident & guardian
--    registration (Phase 3), never from staff invitations.
create or replace function public._assert_can_grant(p_org uuid, p_role public.roles)
returns void language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if p_role.id is null then
    raise exception 'Unknown role' using errcode = 'P0001';
  end if;
  if p_role.organization_id is not null and p_role.organization_id <> p_org then
    raise exception 'Unknown role' using errcode = 'P0001';
  end if;
  if not public.has_permission(p_org, 'members.manage') then
    perform public._forbidden();
  end if;
  if p_role.scope = 'self' then
    raise exception 'Resident and guardian access is granted through resident registration, not staff roles'
      using errcode = 'P0001';
  end if;
  if p_role.key in ('org_owner', 'org_admin') and not public.has_organization_role(p_org, array['org_owner']) then
    perform public._forbidden('Only an organization owner can grant or remove owner and admin roles');
  end if;
end $$;

create or replace function public._assert_role_scope(p_org uuid, p_role public.roles, p_hostel uuid)
returns void language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if p_role.scope = 'hostel' then
    if p_hostel is null then
      raise exception '% is a branch role: choose the hostel branch it applies to', p_role.name using errcode = 'P0001';
    end if;
    if not public._hostel_in_org(p_org, p_hostel) then
      raise exception 'That hostel branch does not belong to this organization' using errcode = 'P0001';
    end if;
  elsif p_hostel is not null then
    raise exception '% applies to the whole organization and cannot be limited to a branch', p_role.name
      using errcode = 'P0001';
  end if;
end $$;

create or replace function public._role_for(p_org uuid, p_role_key text)
returns public.roles language sql stable security definer set search_path = public, extensions as $$
  select * from public.roles
  where key = p_role_key and (organization_id is null or organization_id = p_org)
  order by organization_id nulls last
  limit 1;
$$;

create or replace function public._owner_count(p_org uuid, p_excluding_member uuid default null)
returns integer language sql stable security definer set search_path = public, extensions as $$
  select count(distinct m.id)::int
  from public.member_roles mr
  join public.organization_members m on m.id = mr.member_id
  join public.roles r on r.id = mr.role_id
  where mr.organization_id = p_org and r.key = 'org_owner' and m.status = 'active'
    and (p_excluding_member is null or m.id <> p_excluding_member);
$$;

-- ---------------------------------------------------------------------
-- Organizations
-- ---------------------------------------------------------------------
create or replace function public.create_organization(
  p_name text,
  p_slug text,
  p_plan_code text default 'free_trial',
  p_is_demo boolean default false
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid  uuid := public._require_uid();
  v_plan public.plans;
  v_org  uuid;
  v_member uuid;
  v_status public.subscription_status;
begin
  if (select count(*) from public.organizations where created_by = v_uid) >= 5 then
    raise exception 'You have reached the limit of organizations you can create' using errcode = 'P0001';
  end if;

  select * into v_plan from public.plans where code = p_plan_code and is_active;
  if v_plan.id is null then
    raise exception 'Plan "%" is not available', p_plan_code using errcode = 'P0001';
  end if;

  if v_plan.trial_days > 0 then
    v_status := 'trialing';
  elsif v_plan.price_monthly = 0 then
    v_status := 'active';
  else
    raise exception 'Paid plans need checkout. Start with a trial plan and upgrade later.' using errcode = 'P0001';
  end if;

  insert into public.organizations (name, slug, is_demo, created_by)
  values (trim(p_name), lower(trim(p_slug)), p_is_demo, v_uid)
  returning id into v_org;

  insert into public.organization_settings (organization_id, contact_email)
  values (v_org, (select email from public.profiles where id = v_uid));

  insert into public.organization_members (organization_id, user_id, status)
  values (v_org, v_uid, 'active')
  returning id into v_member;

  insert into public.member_roles (organization_id, member_id, role_id, assigned_by)
  values (v_org, v_member, (public._role_for(v_org, 'org_owner')).id, v_uid);

  insert into public.subscriptions (organization_id, plan_id, status, price, currency, trial_ends_at,
                                    current_period_start, current_period_end, created_by)
  values (
    v_org, v_plan.id, v_status, v_plan.price_monthly, v_plan.currency,
    case when v_status = 'trialing' then now() + make_interval(days => v_plan.trial_days) end,
    now(),
    case when v_status = 'trialing' then now() + make_interval(days => v_plan.trial_days) end,
    v_uid
  );

  return v_org;
exception
  when unique_violation then
    raise exception 'That organization URL is already taken' using errcode = '23505';
end $$;

create or replace function public.update_organization_profile(p_org uuid, p_name text, p_legal_name text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._require_uid();
  if not public.has_permission(p_org, 'settings.manage') then
    perform public._forbidden();
  end if;
  update public.organizations
     set name = trim(p_name), legal_name = nullif(trim(p_legal_name), '')
   where id = p_org;
end $$;

-- ---------------------------------------------------------------------
-- Invitations
-- ---------------------------------------------------------------------
create or replace function public.create_invitation(
  p_org uuid,
  p_email text,
  p_role_key text,
  p_hostel_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid   uuid := public._require_uid();
  v_role  public.roles := public._role_for(p_org, p_role_key);
  v_email text := lower(trim(p_email));
  v_token text := encode(gen_random_bytes(24), 'hex');
  v_id    uuid;
begin
  perform public._assert_can_grant(p_org, v_role);
  perform public._assert_role_scope(p_org, v_role, p_hostel_id);

  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.organization_members m
    join public.profiles p on p.id = m.user_id
    join public.member_roles mr on mr.member_id = m.id
    where m.organization_id = p_org and p.email = v_email and mr.role_id = v_role.id
      and mr.hostel_id is not distinct from p_hostel_id
  ) then
    raise exception '% already has this role', v_email using errcode = 'P0001';
  end if;

  -- Only a new person counts against the staff limit.
  if not exists (
    select 1 from public.organization_members m join public.profiles p on p.id = m.user_id
    where m.organization_id = p_org and p.email = v_email and m.status = 'active'
  ) and not exists (
    select 1 from public.organization_invitations i
    where i.organization_id = p_org and i.email = v_email and i.status = 'pending' and i.expires_at > now()
  ) then
    perform public._check_staff_limit(p_org, 1);
  end if;

  -- Replace an earlier pending invite for the same person/role/branch.
  update public.organization_invitations
     set status = 'revoked'
   where organization_id = p_org and email = v_email and role_id = v_role.id
     and hostel_id is not distinct from p_hostel_id and status = 'pending';

  insert into public.organization_invitations (organization_id, email, role_id, hostel_id, token_hash, invited_by)
  values (p_org, v_email, v_role.id, p_hostel_id, encode(digest(v_token, 'sha256'), 'hex'), v_uid)
  returning id into v_id;

  -- The raw token is returned once and never stored.
  return jsonb_build_object('invitation_id', v_id, 'token', v_token);
end $$;

create or replace function public.revoke_invitation(p_invitation_id uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_inv public.organization_invitations;
begin
  perform public._require_uid();
  select * into v_inv from public.organization_invitations where id = p_invitation_id for update;
  if v_inv.id is null or not public.has_permission(v_inv.organization_id, 'members.manage') then
    perform public._forbidden();
  end if;
  if v_inv.status <> 'pending' then
    raise exception 'Only pending invitations can be revoked' using errcode = 'P0001';
  end if;
  update public.organization_invitations set status = 'revoked' where id = p_invitation_id;
end $$;

-- What an invite link points to (for the accept screen). Requires the token.
create or replace function public.get_invitation_preview(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare r record;
begin
  perform public._require_uid();
  select i.email, i.status, i.expires_at, o.name as organization_name, ro.name as role_name
    into r
  from public.organization_invitations i
  join public.organizations o on o.id = i.organization_id
  join public.roles ro on ro.id = i.role_id
  where i.token_hash = encode(digest(p_token, 'sha256'), 'hex');
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'email', r.email,
    'status', case when r.status = 'pending' and r.expires_at <= now() then 'expired' else r.status::text end,
    'expires_at', r.expires_at,
    'organization_name', r.organization_name,
    'role_name', r.role_name
  );
end $$;

create or replace function public.accept_invitation(p_token text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid    uuid := public._require_uid();
  v_email  text := lower(coalesce(auth.jwt() ->> 'email', (select email from public.profiles where id = v_uid)));
  v_inv    public.organization_invitations;
  v_member public.organization_members;
begin
  select * into v_inv from public.organization_invitations
  where token_hash = encode(digest(p_token, 'sha256'), 'hex')
  for update;

  if v_inv.id is null then
    raise exception 'This invitation link is not valid' using errcode = 'P0001';
  end if;
  if v_inv.status <> 'pending' then
    raise exception 'This invitation has already been %', v_inv.status using errcode = 'P0001';
  end if;
  if v_inv.expires_at <= now() then
    raise exception 'This invitation has expired. Ask your administrator for a new one.' using errcode = 'P0001';
  end if;
  if v_email is distinct from v_inv.email then
    perform public._forbidden('This invitation was sent to a different email address');
  end if;
  if (select status from public.organizations where id = v_inv.organization_id) <> 'active' then
    raise exception 'This organization is not active' using errcode = 'P0001';
  end if;

  select * into v_member from public.organization_members
  where organization_id = v_inv.organization_id and user_id = v_uid;

  if v_member.id is null then
    insert into public.organization_members (organization_id, user_id, status, invited_by)
    values (v_inv.organization_id, v_uid, 'active', v_inv.invited_by)
    returning * into v_member;
  elsif v_member.status <> 'active' then
    raise exception 'Your access to this organization is disabled. Contact an administrator.' using errcode = 'P0001';
  end if;

  insert into public.member_roles (organization_id, member_id, role_id, hostel_id, assigned_by)
  values (v_inv.organization_id, v_member.id, v_inv.role_id, v_inv.hostel_id, v_inv.invited_by)
  on conflict do nothing;

  update public.organization_invitations
     set status = 'accepted', accepted_by = v_uid, accepted_at = now()
   where id = v_inv.id;

  return v_inv.organization_id;
end $$;

-- ---------------------------------------------------------------------
-- Member roles & status
-- ---------------------------------------------------------------------
create or replace function public.assign_member_role(p_member_id uuid, p_role_key text, p_hostel_id uuid default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid    uuid := public._require_uid();
  v_member public.organization_members;
  v_role   public.roles;
  v_id     uuid;
begin
  select * into v_member from public.organization_members where id = p_member_id;
  if v_member.id is null or not public.has_permission(v_member.organization_id, 'members.manage') then
    perform public._forbidden();
  end if;
  if v_member.user_id = v_uid then
    perform public._forbidden('You cannot change your own roles');
  end if;
  if v_member.status <> 'active' then
    raise exception 'Enable this member before assigning roles' using errcode = 'P0001';
  end if;

  v_role := public._role_for(v_member.organization_id, p_role_key);
  perform public._assert_can_grant(v_member.organization_id, v_role);
  perform public._assert_role_scope(v_member.organization_id, v_role, p_hostel_id);

  insert into public.member_roles (organization_id, member_id, role_id, hostel_id, assigned_by)
  values (v_member.organization_id, v_member.id, v_role.id, p_hostel_id, v_uid)
  on conflict do nothing
  returning id into v_id;

  if v_id is null then
    raise exception 'This member already has that role' using errcode = 'P0001';
  end if;
  return v_id;
end $$;

create or replace function public.revoke_member_role(p_member_role_id uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid    uuid := public._require_uid();
  v_mr     public.member_roles;
  v_member public.organization_members;
  v_role   public.roles;
begin
  select * into v_mr from public.member_roles where id = p_member_role_id for update;
  if v_mr.id is null then
    perform public._forbidden();
  end if;
  select * into v_member from public.organization_members where id = v_mr.member_id;
  select * into v_role from public.roles where id = v_mr.role_id;

  if v_member.user_id = v_uid then
    perform public._forbidden('You cannot change your own roles');
  end if;
  perform public._assert_can_grant(v_mr.organization_id, v_role);

  if v_role.key = 'org_owner' and public._owner_count(v_mr.organization_id, v_member.id) = 0 then
    raise exception 'An organization must keep at least one owner' using errcode = 'P0001';
  end if;

  delete from public.member_roles where id = p_member_role_id;
end $$;

create or replace function public.set_member_status(p_member_id uuid, p_status public.member_status)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid    uuid := public._require_uid();
  v_member public.organization_members;
  v_is_privileged boolean;
begin
  select * into v_member from public.organization_members where id = p_member_id for update;
  if v_member.id is null or not public.has_permission(v_member.organization_id, 'members.manage') then
    perform public._forbidden();
  end if;
  if v_member.user_id = v_uid then
    perform public._forbidden('You cannot change your own access');
  end if;

  select exists (
    select 1 from public.member_roles mr join public.roles r on r.id = mr.role_id
    where mr.member_id = v_member.id and r.key in ('org_owner', 'org_admin')
  ) into v_is_privileged;
  if v_is_privileged and not public.has_organization_role(v_member.organization_id, array['org_owner']) then
    perform public._forbidden('Only an owner can disable an owner or admin');
  end if;

  if p_status = 'disabled' and public._owner_count(v_member.organization_id, v_member.id) = 0 then
    raise exception 'An organization must keep at least one active owner' using errcode = 'P0001';
  end if;

  update public.organization_members set status = p_status where id = p_member_id;
end $$;

-- ---------------------------------------------------------------------
-- Subscriptions
-- ---------------------------------------------------------------------
create or replace function public._assert_plan_fits(p_org uuid, p_plan public.plans)
returns void language plpgsql stable security definer set search_path = public, extensions as $$
declare
  u jsonb := public._org_usage(p_org);
  v_problems text[] := '{}';
begin
  if p_plan.max_hostels is not null and (u ->> 'hostels')::int > p_plan.max_hostels then
    v_problems := v_problems || format('%s branches (plan allows %s)', u ->> 'hostels', p_plan.max_hostels);
  end if;
  if p_plan.max_rooms is not null and (u ->> 'rooms')::int > p_plan.max_rooms then
    v_problems := v_problems || format('%s rooms (plan allows %s)', u ->> 'rooms', p_plan.max_rooms);
  end if;
  if p_plan.max_residents is not null and (u ->> 'residents')::int > p_plan.max_residents then
    v_problems := v_problems || format('%s residents (plan allows %s)', u ->> 'residents', p_plan.max_residents);
  end if;
  if p_plan.max_staff is not null and (u ->> 'staff')::int > p_plan.max_staff then
    v_problems := v_problems || format('%s staff (plan allows %s)', u ->> 'staff', p_plan.max_staff);
  end if;
  if array_length(v_problems, 1) > 0 then
    raise exception 'Current usage exceeds the % plan: %', p_plan.name, array_to_string(v_problems, '; ')
      using errcode = 'P0001';
  end if;
end $$;

-- Owner-initiated plan change. Without a payment gateway (Phase 8) only
-- changes that need no payment are allowed: switching plans during an
-- active trial, or moving to a free plan.
create or replace function public.change_subscription_plan(
  p_org uuid,
  p_plan_code text,
  p_cycle public.billing_cycle default 'monthly'
) returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid  uuid := public._require_uid();
  v_cur  public.subscriptions;
  v_plan public.plans;
  v_price numeric(12,2);
  v_id   uuid;
begin
  if not public.has_permission(p_org, 'subscription.manage') then
    perform public._forbidden();
  end if;
  select * into v_cur from public.subscriptions
  where organization_id = p_org and status in ('trialing', 'active', 'past_due') for update;
  select * into v_plan from public.plans where code = p_plan_code and is_active;
  if v_plan.id is null then
    raise exception 'Plan "%" is not available', p_plan_code using errcode = 'P0001';
  end if;
  if v_cur.plan_id = v_plan.id and v_cur.billing_cycle = p_cycle then
    raise exception 'You are already on this plan' using errcode = 'P0001';
  end if;
  perform public._assert_plan_fits(p_org, v_plan);

  v_price := case p_cycle when 'yearly' then v_plan.price_yearly else v_plan.price_monthly end;

  if v_cur.status = 'trialing' and v_cur.trial_ends_at > now() then
    update public.subscriptions set status = 'cancelled', ended_at = now(), end_reason = 'plan_changed'
     where id = v_cur.id;
    insert into public.subscriptions (organization_id, plan_id, status, billing_cycle, price, currency,
                                      trial_ends_at, current_period_start, current_period_end, created_by)
    values (p_org, v_plan.id, 'trialing', p_cycle, v_price, v_plan.currency,
            v_cur.trial_ends_at, now(), v_cur.trial_ends_at, v_uid)
    returning id into v_id;
  elsif v_price = 0 then
    if v_cur.id is not null then
      update public.subscriptions set status = 'cancelled', ended_at = now(), end_reason = 'plan_changed'
       where id = v_cur.id;
    end if;
    insert into public.subscriptions (organization_id, plan_id, status, billing_cycle, price, currency,
                                      current_period_start, created_by)
    values (p_org, v_plan.id, 'active', p_cycle, 0, v_plan.currency, now(), v_uid)
    returning id into v_id;
  else
    raise exception 'Paid plan changes need online payment, which is not enabled yet. Contact HostelHub support to change your plan.'
      using errcode = 'P0001';
  end if;
  return v_id;
end $$;

create or replace function public.set_subscription_cancel_at_period_end(p_org uuid, p_cancel boolean)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._require_uid();
  if not public.has_permission(p_org, 'subscription.manage') then
    perform public._forbidden();
  end if;
  update public.subscriptions set cancel_at_period_end = p_cancel
   where organization_id = p_org and status in ('trialing', 'active', 'past_due');
  if not found then
    raise exception 'There is no open subscription to change' using errcode = 'P0001';
  end if;
end $$;

-- Is the organization's subscription usable right now?
create or replace function public.org_subscription_active(p_org uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1 from public.subscriptions s
    where s.organization_id = p_org
      and (
        (s.status = 'trialing' and s.trial_ends_at > now())
        or (s.status in ('active', 'past_due') and (s.current_period_end is null or s.current_period_end > now() - interval '7 days'))
      )
  );
$$;

-- Plan feature gate, e.g. org_feature_enabled(org, 'automations')
create or replace function public.org_feature_enabled(p_org uuid, p_feature text)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select public.org_subscription_active(p_org) and coalesce((
    select (p.features ->> p_feature)::boolean
    from public.subscriptions s join public.plans p on p.id = s.plan_id
    where s.organization_id = p_org and s.status in ('trialing', 'active', 'past_due')
  ), false);
$$;

-- Scheduled job: expire trials, end cancelled subscriptions, flag overdue.
create or replace function public.process_subscription_lifecycle()
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_expired int; v_cancelled int; v_past_due int;
begin
  update public.subscriptions
     set status = 'expired', ended_at = now(), end_reason = 'trial_ended'
   where status = 'trialing' and trial_ends_at <= now();
  get diagnostics v_expired = row_count;

  update public.subscriptions
     set status = 'cancelled', ended_at = now(), end_reason = 'cancelled_by_customer'
   where status in ('active', 'past_due') and cancel_at_period_end
     and current_period_end is not null and current_period_end <= now();
  get diagnostics v_cancelled = row_count;

  update public.subscriptions
     set status = 'past_due'
   where status = 'active' and not cancel_at_period_end
     and current_period_end is not null and current_period_end <= now();
  get diagnostics v_past_due = row_count;

  return jsonb_build_object('expired', v_expired, 'cancelled', v_cancelled, 'past_due', v_past_due);
end $$;

-- ---------------------------------------------------------------------
-- Platform administration
-- ---------------------------------------------------------------------
create or replace function public.platform_set_organization_status(
  p_org uuid, p_status public.organization_status, p_reason text default null
) returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._require_uid();
  if not public.is_platform_admin() then
    perform public._forbidden();
  end if;
  update public.organizations
     set status = p_status, status_reason = nullif(trim(p_reason), ''), status_changed_at = now()
   where id = p_org;
  if not found then
    raise exception 'Organization not found' using errcode = 'P0001';
  end if;
end $$;

create or replace function public.platform_assign_subscription(
  p_org uuid,
  p_plan_code text,
  p_status public.subscription_status,
  p_cycle public.billing_cycle default 'monthly',
  p_period_end timestamptz default null,
  p_price numeric default null
) returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid  uuid := public._require_uid();
  v_plan public.plans;
  v_id   uuid;
begin
  if not public.is_platform_admin() then
    perform public._forbidden();
  end if;
  if p_status not in ('trialing', 'active', 'past_due') then
    raise exception 'Assign an open status (trialing, active or past_due)' using errcode = 'P0001';
  end if;
  if p_status = 'trialing' and p_period_end is null then
    raise exception 'A trial needs an end date' using errcode = 'P0001';
  end if;
  select * into v_plan from public.plans where code = p_plan_code;
  if v_plan.id is null then
    raise exception 'Plan "%" not found', p_plan_code using errcode = 'P0001';
  end if;

  update public.subscriptions set status = 'cancelled', ended_at = now(), end_reason = 'replaced_by_platform_admin'
   where organization_id = p_org and status in ('trialing', 'active', 'past_due');

  insert into public.subscriptions (organization_id, plan_id, status, billing_cycle, price, currency,
                                    trial_ends_at, current_period_start, current_period_end, created_by)
  values (
    p_org, v_plan.id, p_status, p_cycle,
    coalesce(p_price, case p_cycle when 'yearly' then v_plan.price_yearly else v_plan.price_monthly end),
    v_plan.currency,
    case when p_status = 'trialing' then p_period_end end,
    now(), p_period_end, v_uid
  ) returning id into v_id;
  return v_id;
end $$;

create or replace function public.platform_overview()
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not public.is_platform_admin() then
    perform public._forbidden();
  end if;
  return jsonb_build_object(
    'organizations', (select count(*) from public.organizations where not is_demo),
    'demo_organizations', (select count(*) from public.organizations where is_demo),
    'organizations_by_status', (
      select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
      from (select status, count(*) n from public.organizations group by status) s),
    'users', (select count(*) from public.profiles),
    'subscriptions_by_plan', (
      select coalesce(jsonb_agg(jsonb_build_object('plan', p.name, 'status', s.status, 'count', s.n) order by p.sort_order), '[]'::jsonb)
      from (select plan_id, status, count(*) n from public.subscriptions
            where status in ('trialing', 'active', 'past_due') group by plan_id, status) s
      join public.plans p on p.id = s.plan_id),
    'signups_by_month', (
      select coalesce(jsonb_agg(jsonb_build_object('month', m, 'count', n) order by m), '[]'::jsonb)
      from (select to_char(date_trunc('month', created_at), 'YYYY-MM') m, count(*) n
            from public.organizations where created_at > now() - interval '12 months' group by 1) x)
  );
end $$;

-- ---------------------------------------------------------------------
-- Context and dashboards
-- ---------------------------------------------------------------------

-- Everything the app shell needs about the signed-in user in one call.
create or replace function public.get_my_context()
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_uid uuid := public._require_uid();
begin
  return jsonb_build_object(
    'user_id', v_uid,
    'is_platform_admin', public.is_platform_admin(),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = v_uid),
    'organizations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id,
        'name', o.name,
        'slug', o.slug,
        'status', o.status,
        'status_reason', o.status_reason,
        'is_demo', o.is_demo,
        'member_id', m.id,
        'subscription_active', public.org_subscription_active(o.id),
        'roles', coalesce((
          select jsonb_agg(jsonb_build_object('key', r.key, 'name', r.name, 'scope', r.scope, 'hostel_id', mr.hostel_id)
                           order by r.rank)
          from public.member_roles mr join public.roles r on r.id = mr.role_id
          where mr.member_id = m.id), '[]'::jsonb),
        'permissions', coalesce((
          select jsonb_agg(distinct p.key)
          from public.member_roles mr
          join public.role_permissions rp on rp.role_id = mr.role_id
          join public.permissions p on p.id = rp.permission_id
          where mr.member_id = m.id), '[]'::jsonb)
      ) order by o.name)
      from public.organization_members m
      join public.organizations o on o.id = m.organization_id
      where m.user_id = v_uid and m.status = 'active'
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.get_org_overview(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_sub public.subscriptions;
begin
  perform public._require_uid();
  if not (public.has_permission(p_org, 'organization.view') or public.is_platform_admin()) then
    perform public._forbidden();
  end if;
  v_sub := public._current_subscription(p_org);
  return jsonb_build_object(
    'usage', public._org_usage(p_org),
    'subscription', case when public.has_permission(p_org, 'subscription.view') or public.is_platform_admin() then (
      select jsonb_build_object(
        'status', v_sub.status, 'trial_ends_at', v_sub.trial_ends_at,
        'current_period_end', v_sub.current_period_end, 'cancel_at_period_end', v_sub.cancel_at_period_end,
        'plan', jsonb_build_object('code', p.code, 'name', p.name, 'max_hostels', p.max_hostels,
                                   'max_rooms', p.max_rooms, 'max_residents', p.max_residents,
                                   'max_staff', p.max_staff, 'max_storage_mb', p.max_storage_mb))
      from public.plans p where p.id = v_sub.plan_id) end,
    'members_by_role', (
      select coalesce(jsonb_agg(jsonb_build_object('role', r.name, 'count', x.n) order by r.rank), '[]'::jsonb)
      from (select mr.role_id, count(distinct mr.member_id) n
            from public.member_roles mr join public.organization_members m on m.id = mr.member_id
            where mr.organization_id = p_org and m.status = 'active' group by mr.role_id) x
      join public.roles r on r.id = x.role_id),
    'pending_invitations', (
      select count(*) from public.organization_invitations
      where organization_id = p_org and status = 'pending' and expires_at > now())
  );
end $$;

-- ---------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        '_require_uid','_forbidden','_hostel_in_org','_current_subscription','_org_usage','_check_staff_limit',
        '_assert_can_grant','_assert_role_scope','_role_for','_owner_count','_assert_plan_fits',
        'process_subscription_lifecycle',
        'create_organization','update_organization_profile','create_invitation','revoke_invitation',
        'get_invitation_preview','accept_invitation','assign_member_role','revoke_member_role','set_member_status',
        'change_subscription_plan','set_subscription_cancel_at_period_end','org_subscription_active',
        'org_feature_enabled','platform_set_organization_status','platform_assign_subscription',
        'platform_overview','get_my_context','get_org_overview')
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    if left(f.proname, 1) <> '_' and f.proname <> 'process_subscription_lifecycle' then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
