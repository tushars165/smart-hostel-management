-- =====================================================================
-- HostelHub · Sector-Based Property Themes & Super Admin Theme Control
-- Covers:
--   college_hostel    (College & University Hostels)
--   coaching_hostel   (Coaching Institutes Hostel)
--   corporate_pg      (Corporate & Working Professionals Hostel)
--   private_rooms     (Private Rooms & Studios)
--   government_hostel (Government Employees Hostel)
--   private_residence (Private Residences & Boutique PG)
-- =====================================================================

create table if not exists public.platform_settings (
  id                integer primary key default 1 check (id = 1),
  default_theme_key text not null default 'corporate_pg'
    check (default_theme_key in (
      'college_hostel', 'coaching_hostel', 'corporate_pg',
      'private_rooms', 'government_hostel', 'private_residence'
    )),
  updated_by        uuid references auth.users (id) on delete set null,
  updated_at        timestamptz not null default now()
);

insert into public.platform_settings (id, default_theme_key)
values (1, 'corporate_pg')
on conflict (id) do nothing;

alter table public.platform_settings enable row level security;

drop policy if exists platform_settings_select on public.platform_settings;
create policy platform_settings_select on public.platform_settings
  for select to authenticated using (true);

revoke all on public.platform_settings from public, anon;
grant select on public.platform_settings to authenticated, service_role;

alter table public.organizations
  add column if not exists theme_key text;

update public.organizations
   set theme_key = 'corporate_pg'
 where theme_key is null;

alter table public.organizations
  alter column theme_key set not null;

alter table public.organizations
  drop constraint if exists organizations_theme_key_check;

alter table public.organizations
  add constraint organizations_theme_key_check
  check (theme_key in (
    'college_hostel', 'coaching_hostel', 'corporate_pg',
    'private_rooms', 'government_hostel', 'private_residence'
  ));

create or replace function public._org_default_theme()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.theme_key is null then
    select default_theme_key into new.theme_key
    from public.platform_settings where id = 1;
    new.theme_key := coalesce(new.theme_key, 'corporate_pg');
  end if;
  return new;
end $$;

drop trigger if exists trg_org_default_theme on public.organizations;
create trigger trg_org_default_theme before insert on public.organizations
  for each row execute function public._org_default_theme();

-- Super Admin: change platform default theme (and optionally apply to all organizations).
create or replace function public.platform_set_default_theme(
  p_theme_key    text,
  p_apply_to_all boolean default false
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
begin
  if not public.is_platform_admin() then
    perform public._forbidden('Platform admin access required');
  end if;
  if p_theme_key not in (
    'college_hostel', 'coaching_hostel', 'corporate_pg',
    'private_rooms', 'government_hostel', 'private_residence'
  ) then
    raise exception 'Invalid theme key: %', p_theme_key using errcode = 'P0001';
  end if;

  insert into public.platform_settings (id, default_theme_key, updated_by, updated_at)
  values (1, p_theme_key, v_uid, now())
  on conflict (id) do update
    set default_theme_key = excluded.default_theme_key,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at;

  if coalesce(p_apply_to_all, false) then
    update public.organizations set theme_key = p_theme_key;
  end if;

  return jsonb_build_object(
    'default_theme_key', p_theme_key,
    'applied_to_all', coalesce(p_apply_to_all, false)
  );
end $$;

-- Super Admin: assign a sector theme to a specific organization.
create or replace function public.platform_set_organization_theme(
  p_org       uuid,
  p_theme_key text
) returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._require_uid();
  if not public.is_platform_admin() then
    perform public._forbidden('Platform admin access required');
  end if;
  if p_theme_key not in (
    'college_hostel', 'coaching_hostel', 'corporate_pg',
    'private_rooms', 'government_hostel', 'private_residence'
  ) then
    raise exception 'Invalid theme key: %', p_theme_key using errcode = 'P0001';
  end if;

  update public.organizations set theme_key = p_theme_key where id = p_org;
  if not found then
    raise exception 'Organization not found' using errcode = 'P0001';
  end if;
end $$;

-- Include platform_theme_key & org.theme_key in get_my_context().
create or replace function public.get_my_context()
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_uid uuid := public._require_uid();
begin
  return jsonb_build_object(
    'user_id', v_uid,
    'is_platform_admin', public.is_platform_admin(),
    'platform_theme_key', coalesce((select default_theme_key from public.platform_settings where id = 1), 'corporate_pg'),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = v_uid),
    'organizations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id,
        'name', o.name,
        'slug', o.slug,
        'status', o.status,
        'status_reason', o.status_reason,
        'is_demo', o.is_demo,
        'theme_key', o.theme_key,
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

revoke execute on function public.platform_set_default_theme(text, boolean) from public, anon;
revoke execute on function public.platform_set_organization_theme(uuid, text) from public, anon;
revoke execute on function public.get_my_context() from public, anon;
grant execute on function public.platform_set_default_theme(text, boolean) to authenticated, service_role;
grant execute on function public.platform_set_organization_theme(uuid, text) to authenticated, service_role;
grant execute on function public.get_my_context() to authenticated, service_role;
