-- =====================================================================
-- HostelHub · Phase 1 · Core multi-tenant schema
-- Organizations, members, roles/permissions, plans, subscriptions,
-- invitations, profiles, platform admins, audit logs.
-- Shared database; every tenant-owned row carries organization_id.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------
create type public.organization_status as enum ('active', 'suspended', 'cancelled');
create type public.member_status as enum ('active', 'disabled');
create type public.role_scope as enum ('organization', 'hostel', 'self');
create type public.subscription_status as enum ('trialing', 'active', 'past_due', 'cancelled', 'expired');
create type public.billing_cycle as enum ('monthly', 'yearly');
create type public.invitation_status as enum ('pending', 'accepted', 'revoked', 'expired');

-- ---------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  full_name   text not null default '',
  phone       text,
  avatar_url  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger trg_profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  insert into public.profiles (id, email, full_name, phone)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    new.raw_user_meta_data ->> 'phone'
  )
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Users may edit their own name/phone/avatar but never their id or email
-- (email is owned by Supabase Auth).
create or replace function public.protect_profile_columns()
returns trigger language plpgsql as $$
begin
  if new.id <> old.id or new.email is distinct from old.email then
    if current_user not in ('postgres', 'service_role', 'supabase_admin') then
      raise exception 'Profile id and email cannot be changed' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger trg_profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- ---------------------------------------------------------------------
-- Platform super admins (not tenant data; managed with SQL / service role)
-- ---------------------------------------------------------------------
create table public.platform_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- SaaS plans (prices and limits are data, editable by platform admins)
-- ---------------------------------------------------------------------
create table public.plans (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique check (code ~ '^[a-z0-9_]+$'),
  name            text not null,
  description     text,
  price_monthly   numeric(12,2) check (price_monthly is null or price_monthly >= 0),
  price_yearly    numeric(12,2) check (price_yearly is null or price_yearly >= 0),
  currency        text not null default 'INR',
  trial_days      integer not null default 0 check (trial_days >= 0),
  max_hostels     integer check (max_hostels is null or max_hostels >= 0),   -- null = unlimited
  max_rooms       integer check (max_rooms is null or max_rooms >= 0),
  max_residents   integer check (max_residents is null or max_residents >= 0),
  max_staff       integer check (max_staff is null or max_staff >= 0),
  max_storage_mb  integer check (max_storage_mb is null or max_storage_mb >= 0),
  features        jsonb not null default '{}'::jsonb,
  is_public       boolean not null default true,
  is_active       boolean not null default true,
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create trigger trg_plans_updated before update on public.plans
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Organizations (tenants)
-- ---------------------------------------------------------------------
create table public.organizations (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(trim(name)) between 2 and 120),
  slug              text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{1,48}[a-z0-9])$'),
  legal_name        text,
  status            public.organization_status not null default 'active',
  status_reason     text,
  status_changed_at timestamptz,
  is_demo           boolean not null default false,  -- marks development/demo tenants
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index organizations_status_idx on public.organizations (status);
create trigger trg_organizations_updated before update on public.organizations
  for each row execute function public.set_updated_at();

create table public.organization_settings (
  organization_id  uuid primary key references public.organizations (id) on delete cascade,
  timezone         text not null default 'Asia/Kolkata',
  currency         text not null default 'INR',
  locale           text not null default 'en-IN',
  date_format      text not null default 'dd MMM yyyy',
  contact_email    text,
  contact_phone    text,
  address_line     text,
  city             text,
  state            text,
  pin_code         text,
  country          text not null default 'India',
  tax_id           text,                 -- e.g. GSTIN
  invoice_prefix   text not null default 'INV',
  logo_path        text,                 -- storage path, private bucket
  preferences      jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create trigger trg_org_settings_updated before update on public.organization_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Subscriptions. One open subscription per organization; older rows are
-- kept as billing history and never deleted.
-- ---------------------------------------------------------------------
create table public.subscriptions (
  id                       uuid primary key default gen_random_uuid(),
  organization_id          uuid not null references public.organizations (id) on delete restrict,
  plan_id                  uuid not null references public.plans (id) on delete restrict,
  status                   public.subscription_status not null,
  billing_cycle            public.billing_cycle not null default 'monthly',
  price                    numeric(12,2),        -- snapshot of the plan price at creation
  currency                 text not null default 'INR',
  trial_ends_at            timestamptz,
  current_period_start     timestamptz not null default now(),
  current_period_end       timestamptz,
  cancel_at_period_end     boolean not null default false,
  ended_at                 timestamptz,
  end_reason               text,
  external_provider        text,                 -- e.g. 'razorpay' (Phase 8)
  external_subscription_id text,
  created_by               uuid references auth.users (id) on delete set null,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint subscriptions_trial_needs_end check (status <> 'trialing' or trial_ends_at is not null)
);
create unique index subscriptions_one_open_per_org
  on public.subscriptions (organization_id)
  where status in ('trialing', 'active', 'past_due');
create index subscriptions_org_idx on public.subscriptions (organization_id, created_at desc);
create index subscriptions_status_idx on public.subscriptions (status);
create unique index subscriptions_external_uidx
  on public.subscriptions (external_provider, external_subscription_id)
  where external_subscription_id is not null;
create trigger trg_subscriptions_updated before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Roles & permissions
-- System roles have organization_id null. Organization-specific custom
-- roles can be added later with organization_id set.
-- ---------------------------------------------------------------------
create table public.roles (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete cascade,
  key             text not null check (key ~ '^[a-z_]+$'),
  name            text not null,
  description     text,
  scope           public.role_scope not null,
  rank            integer not null default 100,  -- lower = more senior
  is_system       boolean not null default false,
  created_at      timestamptz not null default now(),
  unique nulls not distinct (organization_id, key)
);

create table public.permissions (
  id          uuid primary key default gen_random_uuid(),
  key         text not null unique check (key ~ '^[a-z_]+\.[a-z_]+$'),
  module      text not null,
  name        text not null,
  description text
);

create table public.role_permissions (
  role_id       uuid not null references public.roles (id) on delete cascade,
  permission_id uuid not null references public.permissions (id) on delete cascade,
  primary key (role_id, permission_id)
);
create index role_permissions_perm_idx on public.role_permissions (permission_id);

-- ---------------------------------------------------------------------
-- Organization membership and role assignments
-- hostel_id on member_roles scopes branch roles (warden, hostel admin ...).
-- Its foreign key to hostels is added in Phase 2.
-- ---------------------------------------------------------------------
create table public.organization_members (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  status          public.member_status not null default 'active',
  job_title       text,
  invited_by      uuid references auth.users (id) on delete set null,
  joined_at       timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, user_id)
);
create index organization_members_user_idx on public.organization_members (user_id);
create trigger trg_org_members_updated before update on public.organization_members
  for each row execute function public.set_updated_at();

create table public.member_roles (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  member_id       uuid not null references public.organization_members (id) on delete cascade,
  role_id         uuid not null references public.roles (id) on delete restrict,
  hostel_id       uuid,
  assigned_by     uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  unique nulls not distinct (member_id, role_id, hostel_id)
);
create index member_roles_org_idx on public.member_roles (organization_id);
create index member_roles_member_idx on public.member_roles (member_id);
create index member_roles_hostel_idx on public.member_roles (hostel_id) where hostel_id is not null;

-- Keep member_roles.organization_id consistent with its member row.
create or replace function public.member_roles_check_org()
returns trigger language plpgsql as $$
declare v_org uuid;
begin
  select organization_id into v_org from public.organization_members where id = new.member_id;
  if v_org is distinct from new.organization_id then
    raise exception 'member_roles.organization_id must match the member''s organization';
  end if;
  return new;
end $$;
create trigger trg_member_roles_org before insert or update on public.member_roles
  for each row execute function public.member_roles_check_org();

-- ---------------------------------------------------------------------
-- Staff invitations. Only a SHA-256 hash of the token is stored.
-- ---------------------------------------------------------------------
create table public.organization_invitations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email           text not null check (email = lower(email) and email like '%@%'),
  role_id         uuid not null references public.roles (id) on delete restrict,
  hostel_id       uuid,
  token_hash      text not null unique,
  status          public.invitation_status not null default 'pending',
  invited_by      uuid references auth.users (id) on delete set null,
  accepted_by     uuid references auth.users (id) on delete set null,
  accepted_at     timestamptz,
  expires_at      timestamptz not null default now() + interval '7 days',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index invitations_one_pending
  on public.organization_invitations (organization_id, email, role_id, coalesce(hostel_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status = 'pending';
create index invitations_org_status_idx on public.organization_invitations (organization_id, status);
create trigger trg_invitations_updated before update on public.organization_invitations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Audit logs (append-only)
-- ---------------------------------------------------------------------
create table public.audit_logs (
  id              bigint generated always as identity primary key,
  organization_id uuid references public.organizations (id) on delete restrict,
  actor_id        uuid,
  action          text not null,
  entity_type     text not null,
  entity_id       text,
  old_data        jsonb,
  new_data        jsonb,
  metadata        jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);
create index audit_logs_org_created_idx on public.audit_logs (organization_id, created_at desc);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id);

create or replace function public.audit_logs_immutable()
returns trigger language plpgsql as $$
begin
  raise exception 'audit_logs is append-only' using errcode = '42501';
end $$;
create trigger trg_audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function public.audit_logs_immutable();

-- Generic row-change auditing for tenant tables.
create or replace function public.audit_row_change()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_org uuid;
begin
  if tg_op = 'UPDATE' and v_old - 'updated_at' = v_new - 'updated_at' then
    return null;  -- nothing meaningful changed
  end if;
  v_org := case
    when tg_table_name = 'organizations' then (v_row ->> 'id')::uuid
    else (v_row ->> 'organization_id')::uuid
  end;
  -- Never copy secrets into the log.
  v_old := v_old - 'token_hash';
  v_new := v_new - 'token_hash';
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, old_data, new_data)
  values (
    v_org,
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'organization_id', v_row ->> 'user_id'),
    v_old,
    v_new
  );
  return null;
end $$;

create trigger trg_audit_organizations after insert or update or delete on public.organizations
  for each row execute function public.audit_row_change();
create trigger trg_audit_org_settings after insert or update on public.organization_settings
  for each row execute function public.audit_row_change();
create trigger trg_audit_org_members after insert or update or delete on public.organization_members
  for each row execute function public.audit_row_change();
create trigger trg_audit_member_roles after insert or update or delete on public.member_roles
  for each row execute function public.audit_row_change();
create trigger trg_audit_subscriptions after insert or update on public.subscriptions
  for each row execute function public.audit_row_change();
create trigger trg_audit_invitations after insert or update on public.organization_invitations
  for each row execute function public.audit_row_change();
