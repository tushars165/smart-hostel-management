-- Phase 4: basic resident identity for finance staff.
--
-- Accountants hold residents.view_basic ("name, photo, room") but not
-- residents.view, so the residents table (with medical notes, ID details
-- and the like) stays closed to them. This function returns only the
-- basic fields finance screens need, for residents in branches where the
-- caller has residents.view, residents.view_basic or finance.view.

create or replace function public.get_resident_directory(
  p_org         uuid,
  p_ids         uuid[] default null,
  p_hostel_id   uuid default null,
  p_include_left boolean default true
) returns table (
  id            uuid,
  hostel_id     uuid,
  full_name     text,
  resident_code text,
  phone         text,
  email         text,
  status        public.resident_status,
  photo_path    text,
  left_on       date,
  address_line  text,
  city          text,
  state         text,
  pin_code      text,
  room          text,
  has_active_bed boolean
)
language sql stable security definer set search_path = public, extensions as $$
  select r.id, r.hostel_id, r.full_name, r.resident_code, r.phone, r.email, r.status, r.photo_path, r.left_on,
         r.address_line, r.city, r.state, r.pin_code,
         (select 'Room ' || ro.room_number || ' · Bed ' || b.label
            from public.bed_allocations a join public.beds b on b.id = a.bed_id join public.rooms ro on ro.id = b.room_id
           where a.resident_id = r.id and a.status = 'active'),
         exists (select 1 from public.bed_allocations a where a.resident_id = r.id and a.status = 'active')
  from public.residents r
  where auth.uid() is not null
    and r.organization_id = p_org
    and (p_ids is null or r.id = any (p_ids))
    and (p_hostel_id is null or r.hostel_id = p_hostel_id)
    and (p_include_left or r.status <> 'left')
    and (public.has_permission(p_org, 'residents.view', r.hostel_id)
         or public.has_permission(p_org, 'residents.view_basic', r.hostel_id)
         or public.has_permission(p_org, 'finance.view', r.hostel_id))
  order by r.full_name
  limit 5000;
$$;

revoke execute on function public.get_resident_directory(uuid, uuid[], uuid, boolean) from public, anon;
grant execute on function public.get_resident_directory(uuid, uuid[], uuid, boolean) to authenticated, service_role;
