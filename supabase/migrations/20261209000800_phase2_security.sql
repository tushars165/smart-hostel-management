-- =====================================================================
-- HostelHub · Phase 2 · Row Level Security, grants and media storage
--
-- Branch scoping: every hostel-owned row is checked with
-- has_permission(org, permission, hostel_id), which counts organization-
-- wide roles plus branch roles assigned to *that* hostel only. A warden of
-- Branch 1 therefore sees nothing of Branch 2.
--
-- Allocation, reservation, room-change and bed-status changes have no
-- write policies at all: they happen only through the transactional
-- functions in the next migration.
-- =====================================================================

-- Organization-wide permission only (branch roles don't count). Used for
-- actions that are not tied to one branch, such as creating a branch.
create or replace function public.has_org_permission(p_org uuid, p_permission text)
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
      and r.scope = 'organization'
      and p.key = p_permission
  );
$$;

-- ---------------------------------------------------------------------
-- Enable RLS
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'hostels', 'hostel_contacts', 'hostel_operating_hours', 'hostel_policies', 'hostel_photos',
    'facilities', 'hostel_facilities', 'amenities', 'floors', 'room_types', 'rooms', 'room_amenities',
    'room_photos', 'beds', 'residents', 'bed_allocations', 'bed_reservations', 'room_inspections',
    'room_change_requests']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- hostels
create policy hostels_select on public.hostels for select to authenticated
  using (public.has_permission(organization_id, 'hostels.view', id));
create policy hostels_insert on public.hostels for insert to authenticated
  with check (public.has_org_permission(organization_id, 'hostels.manage'));
create policy hostels_update on public.hostels for update to authenticated
  using (public.has_permission(organization_id, 'hostels.manage', id))
  with check (public.has_permission(organization_id, 'hostels.manage', id));
create policy hostels_delete on public.hostels for delete to authenticated
  using (public.has_org_permission(organization_id, 'hostels.manage'));

-- Branch detail tables: read with hostels.view, write with hostels.manage.
do $$
declare t text;
begin
  foreach t in array array['hostel_contacts', 'hostel_operating_hours', 'hostel_policies', 'hostel_photos']
  loop
    execute format($f$
      create policy %1$s_select on public.%1$I for select to authenticated
        using (public.has_permission(organization_id, 'hostels.view', hostel_id));
      create policy %1$s_insert on public.%1$I for insert to authenticated
        with check (public.has_permission(organization_id, 'hostels.manage', hostel_id));
      create policy %1$s_update on public.%1$I for update to authenticated
        using (public.has_permission(organization_id, 'hostels.manage', hostel_id))
        with check (public.has_permission(organization_id, 'hostels.manage', hostel_id));
      create policy %1$s_delete on public.%1$I for delete to authenticated
        using (public.has_permission(organization_id, 'hostels.manage', hostel_id));
    $f$, t);
  end loop;
end $$;

-- Catalogues: system rows for everyone signed in, custom rows for members.
create policy facilities_select on public.facilities for select to authenticated
  using (organization_id is null or public.is_organization_member(organization_id));
create policy amenities_select on public.amenities for select to authenticated
  using (organization_id is null or public.is_organization_member(organization_id));

create policy hostel_facilities_select on public.hostel_facilities for select to authenticated
  using (public.has_permission(organization_id, 'hostels.view', hostel_id));
create policy hostel_facilities_write on public.hostel_facilities for all to authenticated
  using (public.has_permission(organization_id, 'hostels.manage', hostel_id))
  with check (
    public.has_permission(organization_id, 'hostels.manage', hostel_id)
    and exists (select 1 from public.facilities f where f.id = facility_id
                and (f.organization_id is null or f.organization_id = hostel_facilities.organization_id))
  );

-- floors
create policy floors_select on public.floors for select to authenticated
  using (public.has_permission(organization_id, 'rooms.view', hostel_id)
         or public.has_permission(organization_id, 'hostels.view', hostel_id));
create policy floors_insert on public.floors for insert to authenticated
  with check (public.has_permission(organization_id, 'rooms.manage', hostel_id));
create policy floors_update on public.floors for update to authenticated
  using (public.has_permission(organization_id, 'rooms.manage', hostel_id))
  with check (public.has_permission(organization_id, 'rooms.manage', hostel_id));
create policy floors_delete on public.floors for delete to authenticated
  using (public.has_permission(organization_id, 'rooms.manage', hostel_id));

-- room types (organization templates)
create policy room_types_select on public.room_types for select to authenticated
  using (public.is_organization_member(organization_id));
create policy room_types_insert on public.room_types for insert to authenticated
  with check (public.has_org_permission(organization_id, 'rooms.manage'));
create policy room_types_update on public.room_types for update to authenticated
  using (public.has_org_permission(organization_id, 'rooms.manage'))
  with check (public.has_org_permission(organization_id, 'rooms.manage'));
create policy room_types_delete on public.room_types for delete to authenticated
  using (public.has_org_permission(organization_id, 'rooms.manage'));

-- rooms and their detail tables
create policy rooms_select on public.rooms for select to authenticated
  using (public.has_permission(organization_id, 'rooms.view', hostel_id));
create policy rooms_insert on public.rooms for insert to authenticated
  with check (public.has_permission(organization_id, 'rooms.manage', hostel_id));
create policy rooms_update on public.rooms for update to authenticated
  using (public.has_permission(organization_id, 'rooms.manage', hostel_id))
  with check (public.has_permission(organization_id, 'rooms.manage', hostel_id));
create policy rooms_delete on public.rooms for delete to authenticated
  using (public.has_permission(organization_id, 'rooms.manage', hostel_id));

create policy room_amenities_select on public.room_amenities for select to authenticated
  using (public.has_permission(organization_id, 'rooms.view', hostel_id));
create policy room_amenities_write on public.room_amenities for all to authenticated
  using (public.has_permission(organization_id, 'rooms.manage', hostel_id))
  with check (
    public.has_permission(organization_id, 'rooms.manage', hostel_id)
    and exists (select 1 from public.amenities a where a.id = amenity_id
                and (a.organization_id is null or a.organization_id = room_amenities.organization_id))
  );

create policy room_photos_select on public.room_photos for select to authenticated
  using (public.has_permission(organization_id, 'rooms.view', hostel_id));
create policy room_photos_insert on public.room_photos for insert to authenticated
  with check (public.has_permission(organization_id, 'rooms.manage', hostel_id));
create policy room_photos_update on public.room_photos for update to authenticated
  using (public.has_permission(organization_id, 'rooms.manage', hostel_id))
  with check (public.has_permission(organization_id, 'rooms.manage', hostel_id));
create policy room_photos_delete on public.room_photos for delete to authenticated
  using (public.has_permission(organization_id, 'rooms.manage', hostel_id));

-- beds: read with rooms.view; only label/notes are editable directly.
create policy beds_select on public.beds for select to authenticated
  using (public.has_permission(organization_id, 'rooms.view', hostel_id));
create policy beds_update on public.beds for update to authenticated
  using (public.has_permission(organization_id, 'rooms.manage', hostel_id))
  with check (public.has_permission(organization_id, 'rooms.manage', hostel_id));

-- residents (Phase 3 adds the resident's own access and guardian access)
create policy residents_select on public.residents for select to authenticated
  using (public.has_permission(organization_id, 'residents.view', hostel_id)
         or public.has_permission(organization_id, 'allocations.manage', hostel_id));
create policy residents_insert on public.residents for insert to authenticated
  with check (public.has_permission(organization_id, 'residents.manage', hostel_id)
              or public.has_permission(organization_id, 'allocations.manage', hostel_id));
create policy residents_update on public.residents for update to authenticated
  using (public.has_permission(organization_id, 'residents.manage', hostel_id)
         or public.has_permission(organization_id, 'allocations.manage', hostel_id))
  with check (public.has_permission(organization_id, 'residents.manage', hostel_id)
              or public.has_permission(organization_id, 'allocations.manage', hostel_id));

-- allocation records: read-only for clients
create policy bed_allocations_select on public.bed_allocations for select to authenticated
  using (public.has_permission(organization_id, 'rooms.view', hostel_id)
         or public.has_permission(organization_id, 'allocations.manage', hostel_id));
create policy bed_reservations_select on public.bed_reservations for select to authenticated
  using (public.has_permission(organization_id, 'rooms.view', hostel_id)
         or public.has_permission(organization_id, 'allocations.manage', hostel_id));
create policy room_change_requests_select on public.room_change_requests for select to authenticated
  using (public.has_permission(organization_id, 'rooms.view', hostel_id)
         or public.has_permission(organization_id, 'allocations.manage', hostel_id));

-- inspections: an append-only record
create policy room_inspections_select on public.room_inspections for select to authenticated
  using (public.has_permission(organization_id, 'rooms.view', hostel_id));
create policy room_inspections_insert on public.room_inspections for insert to authenticated
  with check (public.has_permission(organization_id, 'rooms.manage', hostel_id)
              and inspected_by = (select auth.uid()));

-- ---------------------------------------------------------------------
-- Grants (column-level where it matters; RLS applies on top)
-- ---------------------------------------------------------------------
revoke all on
  public.hostels, public.hostel_contacts, public.hostel_operating_hours, public.hostel_policies,
  public.hostel_photos, public.facilities, public.hostel_facilities, public.amenities, public.floors,
  public.room_types, public.rooms, public.room_amenities, public.room_photos, public.beds,
  public.residents, public.bed_allocations, public.bed_reservations, public.room_inspections,
  public.room_change_requests
from anon, authenticated;

grant select on
  public.hostels, public.hostel_contacts, public.hostel_operating_hours, public.hostel_policies,
  public.hostel_photos, public.facilities, public.hostel_facilities, public.amenities, public.floors,
  public.room_types, public.rooms, public.room_amenities, public.room_photos, public.beds,
  public.residents, public.bed_allocations, public.bed_reservations, public.room_inspections,
  public.room_change_requests
to authenticated;

grant insert (organization_id, name, code, hostel_type, status, address_line, city, state, pin_code, country,
              latitude, longitude, total_floors, contact_phone, contact_email, description)
  on public.hostels to authenticated;
grant update (name, code, hostel_type, status, address_line, city, state, pin_code, country,
              latitude, longitude, total_floors, contact_phone, contact_email, description)
  on public.hostels to authenticated;
grant delete on public.hostels to authenticated;

grant insert (organization_id, hostel_id, name, designation, phone, email, is_primary) on public.hostel_contacts to authenticated;
grant update (name, designation, phone, email, is_primary) on public.hostel_contacts to authenticated;
grant delete on public.hostel_contacts to authenticated;

grant insert (organization_id, hostel_id, day_of_week, opens_at, closes_at, curfew_at, is_closed)
  on public.hostel_operating_hours to authenticated;
grant update (opens_at, closes_at, curfew_at, is_closed) on public.hostel_operating_hours to authenticated;
grant delete on public.hostel_operating_hours to authenticated;

grant insert (organization_id, hostel_id, title, body, effective_from, is_active) on public.hostel_policies to authenticated;
grant update (title, body, effective_from, is_active) on public.hostel_policies to authenticated;
grant delete on public.hostel_policies to authenticated;

grant insert (organization_id, hostel_id, storage_path, caption, sort_order) on public.hostel_photos to authenticated;
grant update (caption, sort_order) on public.hostel_photos to authenticated;
grant delete on public.hostel_photos to authenticated;

grant insert (organization_id, hostel_id, facility_id, is_available, notes) on public.hostel_facilities to authenticated;
grant update (is_available, notes) on public.hostel_facilities to authenticated;
grant delete on public.hostel_facilities to authenticated;

grant insert (organization_id, hostel_id, floor_number, name, notes) on public.floors to authenticated;
grant update (floor_number, name, notes) on public.floors to authenticated;
grant delete on public.floors to authenticated;

grant insert (organization_id, name, sharing, capacity, is_ac, washroom_type, default_rent, default_deposit, is_active)
  on public.room_types to authenticated;
grant update (name, sharing, capacity, is_ac, washroom_type, default_rent, default_deposit, is_active)
  on public.room_types to authenticated;
grant delete on public.room_types to authenticated;

grant insert (organization_id, hostel_id, floor_id, room_type_id, room_number, sharing, capacity, area_sqft,
              washroom_type, is_ac, monthly_rent, security_deposit, status, notes)
  on public.rooms to authenticated;
grant update (floor_id, room_type_id, room_number, sharing, capacity, area_sqft, washroom_type, is_ac,
              monthly_rent, security_deposit, status, notes)
  on public.rooms to authenticated;
grant delete on public.rooms to authenticated;

grant insert (organization_id, hostel_id, room_id, amenity_id) on public.room_amenities to authenticated;
grant delete on public.room_amenities to authenticated;

grant insert (organization_id, hostel_id, room_id, storage_path, caption) on public.room_photos to authenticated;
grant update (caption) on public.room_photos to authenticated;
grant delete on public.room_photos to authenticated;

grant update (label, notes) on public.beds to authenticated;

grant insert (organization_id, hostel_id, full_name, phone, email, gender, notes) on public.residents to authenticated;
grant update (full_name, phone, email, gender, notes) on public.residents to authenticated;

grant insert (organization_id, hostel_id, room_id, inspected_at, inspected_by, result, cleanliness, issues, notes)
  on public.room_inspections to authenticated;

grant all on
  public.hostels, public.hostel_contacts, public.hostel_operating_hours, public.hostel_policies,
  public.hostel_photos, public.facilities, public.hostel_facilities, public.amenities, public.floors,
  public.room_types, public.rooms, public.room_amenities, public.room_photos, public.beds,
  public.residents, public.bed_allocations, public.bed_reservations, public.room_inspections,
  public.room_change_requests
to service_role;

-- ---------------------------------------------------------------------
-- Private media bucket. Paths: {org_id}/hostels/{hostel_id}/{file}
--                              {org_id}/rooms/{room_id}/{file}
-- Files are only reachable through short-lived signed URLs.
-- ---------------------------------------------------------------------
create or replace function public.can_access_media(p_name text, p_write boolean)
returns boolean language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_parts  text[] := string_to_array(p_name, '/');
  v_org    uuid;
  v_id     uuid;
  v_hostel uuid;
begin
  if array_length(v_parts, 1) <> 4 then
    return false;
  end if;
  begin
    v_org := v_parts[1]::uuid;
    v_id  := v_parts[3]::uuid;
  exception when invalid_text_representation then
    return false;
  end;
  if v_parts[2] = 'hostels' then
    select id into v_hostel from public.hostels where id = v_id and organization_id = v_org;
    return v_hostel is not null
       and public.has_permission(v_org, case when p_write then 'hostels.manage' else 'hostels.view' end, v_hostel);
  elsif v_parts[2] = 'rooms' then
    select hostel_id into v_hostel from public.rooms where id = v_id and organization_id = v_org;
    return v_hostel is not null
       and public.has_permission(v_org, case when p_write then 'rooms.manage' else 'rooms.view' end, v_hostel);
  end if;
  return false;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hostel-media', 'hostel-media', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy hostel_media_select on storage.objects for select to authenticated
  using (bucket_id = 'hostel-media' and public.can_access_media(name, false));
create policy hostel_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'hostel-media' and public.can_access_media(name, true));
create policy hostel_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'hostel-media' and public.can_access_media(name, true));
