-- =====================================================================
-- HostelHub · Phase 2 · Integrity triggers and transactional operations
--
-- Every bed movement (allocate, end, transfer, reserve, block) runs in a
-- single function call. Each locks the bed rows it touches with
-- SELECT ... FOR UPDATE, so two staff members allocating the same bed at
-- the same moment cannot both succeed; the partial unique indexes on
-- bed_allocations are the last line of defence.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Phase 1 placeholders, now backed by real tables
-- ---------------------------------------------------------------------
create or replace function public._hostel_in_org(p_org uuid, p_hostel uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from public.hostels where id = p_hostel and organization_id = p_org);
$$;

create or replace function public._org_usage(p_org uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object(
    'hostels',   (select count(*) from public.hostels where organization_id = p_org),
    'rooms',     (select count(*) from public.rooms where organization_id = p_org),
    'residents', (select count(*) from public.residents where organization_id = p_org and status = 'active'),
    'beds',      (select count(*) from public.beds where organization_id = p_org),
    'occupied_beds', (select count(*) from public.beds where organization_id = p_org and status = 'occupied'),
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

-- ---------------------------------------------------------------------
-- Room shape rules
-- ---------------------------------------------------------------------
alter table public.rooms add constraint rooms_sharing_capacity check (
  case sharing
    when 'single' then capacity = 1
    when 'double' then capacity = 2
    when 'triple' then capacity = 3
    when 'four' then capacity = 4
    when 'dormitory' then capacity >= 2
    else true
  end
);
alter table public.room_types add constraint room_types_sharing_capacity check (
  case sharing
    when 'single' then capacity = 1
    when 'double' then capacity = 2
    when 'triple' then capacity = 3
    when 'four' then capacity = 4
    when 'dormitory' then capacity >= 2
    else true
  end
);

-- ---------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------
create or replace function public._bed_label(p_n integer)
returns text language sql immutable set search_path = public, extensions as $$
  select case when p_n <= 26 then chr(64 + p_n) else p_n::text end;
$$;

create or replace function public._assert_subscription(p_org uuid)
returns void language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if public._current_subscription(p_org) is null or (public._current_subscription(p_org)).id is null then
    raise exception 'This organization has no active subscription' using errcode = 'P0001';
  end if;
end $$;

-- Enforce plan limits on inserts, whoever performs them.
create or replace function public._enforce_plan_limits()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  v_sub   public.subscriptions := public._current_subscription(new.organization_id);
  v_plan  public.plans;
  v_limit integer;
  v_used  integer;
  v_what  text;
begin
  if v_sub.id is null then
    raise exception 'This organization has no active subscription' using errcode = 'P0001';
  end if;
  select * into v_plan from public.plans where id = v_sub.plan_id;
  if tg_table_name = 'hostels' then
    v_limit := v_plan.max_hostels; v_what := 'hostel branches';
    select count(*) into v_used from public.hostels where organization_id = new.organization_id;
  elsif tg_table_name = 'rooms' then
    v_limit := v_plan.max_rooms; v_what := 'rooms';
    select count(*) into v_used from public.rooms where organization_id = new.organization_id;
  elsif tg_table_name = 'residents' then
    v_limit := v_plan.max_residents; v_what := 'active residents';
    select count(*) into v_used from public.residents where organization_id = new.organization_id and status = 'active';
  end if;
  if v_limit is not null and v_used + 1 > v_limit then
    raise exception 'Your % plan allows % %. Upgrade the plan to add more.', v_plan.name, v_limit, v_what
      using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger trg_hostels_plan_limit before insert on public.hostels
  for each row execute function public._enforce_plan_limits();
create trigger trg_rooms_plan_limit before insert on public.rooms
  for each row execute function public._enforce_plan_limits();
create trigger trg_residents_plan_limit before insert on public.residents
  for each row execute function public._enforce_plan_limits();

-- New branch: create its floors from total_floors (ground floor = 0).
create or replace function public._hostel_create_floors()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if coalesce(new.total_floors, 0) > 0 then
    insert into public.floors (organization_id, hostel_id, floor_number, name)
    select new.organization_id, new.id, n, case when n = 0 then 'Ground floor' else 'Floor ' || n end
    from generate_series(0, least(new.total_floors, 200) - 1) n;
  end if;
  return null;
end $$;
create trigger trg_hostels_create_floors after insert on public.hostels
  for each row execute function public._hostel_create_floors();

-- Keep the beds of a room in step with its capacity.
create or replace function public._room_sync_beds()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  v_have    integer;
  v_n       integer := 0;
  v_removed integer;
begin
  select count(*) into v_have from public.beds where room_id = new.id;
  if v_have < new.capacity then
    while v_have < new.capacity loop
      v_n := v_n + 1;
      if not exists (select 1 from public.beds where room_id = new.id and label = public._bed_label(v_n)) then
        insert into public.beds (organization_id, hostel_id, room_id, label)
        values (new.organization_id, new.hostel_id, new.id, public._bed_label(v_n));
        v_have := v_have + 1;
      end if;
    end loop;
  elsif v_have > new.capacity then
    with removable as (
      select b.id from public.beds b
      where b.room_id = new.id
        and b.status in ('available', 'blocked', 'maintenance')
        and not exists (select 1 from public.bed_allocations a where a.bed_id = b.id)
        and not exists (select 1 from public.bed_reservations r where r.bed_id = b.id)
      order by length(b.label) desc, b.label desc
      limit v_have - new.capacity
    )
    delete from public.beds where id in (select id from removable);
    get diagnostics v_removed = row_count;
    if v_removed < v_have - new.capacity then
      raise exception 'Room % can''t go below % beds: the others are occupied, reserved or have allocation history. Block unused beds instead.',
        new.room_number, v_have - v_removed
        using errcode = 'P0001';
    end if;
  end if;
  return null;
end $$;
create trigger trg_rooms_sync_beds after insert or update of capacity on public.rooms
  for each row execute function public._room_sync_beds();

-- Room status / delete guards.
create or replace function public._room_guard()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.bed_allocations a join public.beds b on b.id = a.bed_id where b.room_id = old.id)
       or exists (select 1 from public.bed_reservations r join public.beds b on b.id = r.bed_id where b.room_id = old.id) then
      raise exception 'Room % has allocation history and cannot be deleted. Mark it inactive instead.', old.room_number
        using errcode = 'P0001';
    end if;
    return old;
  end if;
  if new.status = 'inactive' and old.status <> 'inactive'
     and exists (select 1 from public.beds where room_id = new.id and status in ('occupied', 'reserved')) then
    raise exception 'Room % still has occupied or reserved beds. Move residents out before deactivating it.', new.room_number
      using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger trg_rooms_guard before update or delete on public.rooms
  for each row execute function public._room_guard();

create or replace function public._hostel_guard()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.status = 'inactive' and old.status <> 'inactive'
     and exists (select 1 from public.beds where hostel_id = new.id and status in ('occupied', 'reserved')) then
    raise exception '% still has occupied or reserved beds. Move residents out before deactivating it.', new.name
      using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger trg_hostels_guard before update on public.hostels
  for each row execute function public._hostel_guard();

-- Locks and returns a bed after checking the caller may allocate in its branch.
create or replace function public._lock_bed_for_allocation(p_bed uuid)
returns public.beds language plpgsql security definer set search_path = public, extensions as $$
declare v_bed public.beds;
begin
  select * into v_bed from public.beds where id = p_bed for update;
  if v_bed.id is null or not public.has_permission(v_bed.organization_id, 'allocations.manage', v_bed.hostel_id) then
    perform public._forbidden('Bed not found, or you cannot allocate beds in this branch');
  end if;
  return v_bed;
end $$;

create or replace function public._assert_bed_allocatable(p_bed public.beds)
returns void language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_room   public.rooms;
  v_hostel public.hostels;
begin
  select * into v_room from public.rooms where id = p_bed.room_id;
  select * into v_hostel from public.hostels where id = p_bed.hostel_id;
  if v_hostel.status = 'inactive' then
    raise exception '% is inactive', v_hostel.name using errcode = 'P0001';
  end if;
  if v_room.status <> 'active' then
    raise exception 'Room % is under %', v_room.room_number,
      case v_room.status when 'maintenance' then 'maintenance' else 'deactivation' end using errcode = 'P0001';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Allocation
-- ---------------------------------------------------------------------
create or replace function public.allocate_bed(
  p_bed_id           uuid,
  p_resident_id      uuid,
  p_start_date       date default current_date,
  p_monthly_rent     numeric default null,
  p_security_deposit numeric default null,
  p_notes            text default null,
  p_reservation_id   uuid default null
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid      uuid := public._require_uid();
  v_bed      public.beds;
  v_room     public.rooms;
  v_resident public.residents;
  v_res      public.bed_reservations;
  v_current  public.bed_allocations;
  v_id       uuid;
begin
  v_bed := public._lock_bed_for_allocation(p_bed_id);
  perform public._assert_subscription(v_bed.organization_id);
  perform public._assert_bed_allocatable(v_bed);
  select * into v_room from public.rooms where id = v_bed.room_id;

  select * into v_resident from public.residents
  where id = p_resident_id and organization_id = v_bed.organization_id
  for update;
  if v_resident.id is null then
    raise exception 'Resident not found in this organization' using errcode = 'P0001';
  end if;
  if v_resident.status <> 'active' then
    raise exception '% is not an active resident', v_resident.full_name using errcode = 'P0001';
  end if;

  select * into v_current from public.bed_allocations where resident_id = v_resident.id and status = 'active';
  if v_current.id is not null then
    raise exception '% already has a bed. Use transfer to move them.', v_resident.full_name using errcode = 'P0001';
  end if;

  if p_start_date is null or p_start_date > current_date + 60 or p_start_date < current_date - 365 then
    raise exception 'Choose a start date within the last year or the next 60 days' using errcode = 'P0001';
  end if;
  if coalesce(p_monthly_rent, 0) < 0 or coalesce(p_security_deposit, 0) < 0 then
    raise exception 'Rent and deposit cannot be negative' using errcode = 'P0001';
  end if;

  if v_bed.status = 'reserved' then
    select * into v_res from public.bed_reservations where bed_id = v_bed.id and status = 'active' for update;
    if v_res.id is null
       or coalesce(v_res.id = p_reservation_id, false) is false
          and coalesce(v_res.resident_id = v_resident.id, false) is false then
      raise exception 'Bed % in room % is reserved for someone else', v_bed.label, v_room.room_number using errcode = 'P0001';
    end if;
  elsif v_bed.status <> 'available' then
    raise exception 'Bed % in room % is %', v_bed.label, v_room.room_number, v_bed.status using errcode = 'P0001';
  elsif p_reservation_id is not null then
    raise exception 'That reservation is no longer active' using errcode = 'P0001';
  end if;

  insert into public.bed_allocations (organization_id, hostel_id, bed_id, resident_id, start_date, monthly_rent,
                                      security_deposit, reservation_id, notes, allocated_by)
  values (v_bed.organization_id, v_bed.hostel_id, v_bed.id, v_resident.id, p_start_date,
          coalesce(p_monthly_rent, v_room.monthly_rent), coalesce(p_security_deposit, v_room.security_deposit),
          v_res.id, nullif(trim(p_notes), ''), v_uid)
  returning id into v_id;

  update public.beds set status = 'occupied', status_reason = null where id = v_bed.id;
  if v_res.id is not null then
    update public.bed_reservations
       set status = 'converted', allocation_id = v_id, resident_id = v_resident.id, closed_by = v_uid, closed_at = now()
     where id = v_res.id;
  end if;
  if v_resident.hostel_id <> v_bed.hostel_id then
    update public.residents set hostel_id = v_bed.hostel_id where id = v_resident.id;
  end if;
  return v_id;
end $$;

create or replace function public.end_allocation(
  p_allocation_id uuid,
  p_end_date      date default current_date,
  p_reason        text default null,
  p_mark_left     boolean default false
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid   uuid := public._require_uid();
  v_alloc public.bed_allocations;
begin
  select * into v_alloc from public.bed_allocations where id = p_allocation_id;
  if v_alloc.id is null then
    perform public._forbidden('Allocation not found');
  end if;
  perform public._lock_bed_for_allocation(v_alloc.bed_id);
  select * into v_alloc from public.bed_allocations where id = p_allocation_id for update;
  if v_alloc.status <> 'active' then
    raise exception 'This allocation has already ended' using errcode = 'P0001';
  end if;
  if p_end_date is null or p_end_date < v_alloc.start_date or p_end_date > current_date + 60 then
    raise exception 'The end date must be on or after the start date (%) and within 60 days', v_alloc.start_date
      using errcode = 'P0001';
  end if;

  update public.bed_allocations
     set status = 'ended', end_date = p_end_date, end_reason = nullif(trim(p_reason), ''), ended_by = v_uid
   where id = v_alloc.id;
  update public.beds set status = 'available', status_reason = null where id = v_alloc.bed_id and status = 'occupied';
  if p_mark_left then
    update public.residents set status = 'left' where id = v_alloc.resident_id;
  end if;
end $$;

create or replace function public.transfer_allocation(
  p_allocation_id uuid,
  p_new_bed_id    uuid,
  p_transfer_date date default current_date,
  p_reason        text default null,
  p_monthly_rent  numeric default null,
  p_security_deposit numeric default null
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid     uuid := public._require_uid();
  v_old     public.bed_allocations;
  v_new_bed public.beds;
  v_room    public.rooms;
  v_id      uuid;
begin
  select * into v_old from public.bed_allocations where id = p_allocation_id;
  if v_old.id is null then
    perform public._forbidden('Allocation not found');
  end if;
  if v_old.bed_id = p_new_bed_id then
    raise exception 'Choose a different bed' using errcode = 'P0001';
  end if;

  -- Lock both beds in a fixed order so concurrent transfers can't deadlock.
  if v_old.bed_id < p_new_bed_id then
    perform public._lock_bed_for_allocation(v_old.bed_id);
    v_new_bed := public._lock_bed_for_allocation(p_new_bed_id);
  else
    v_new_bed := public._lock_bed_for_allocation(p_new_bed_id);
    perform public._lock_bed_for_allocation(v_old.bed_id);
  end if;

  select * into v_old from public.bed_allocations where id = p_allocation_id for update;
  if v_old.status <> 'active' then
    raise exception 'This allocation has already ended' using errcode = 'P0001';
  end if;
  if v_new_bed.organization_id <> v_old.organization_id then
    perform public._forbidden('Bed not found, or you cannot allocate beds in this branch');
  end if;
  perform public._assert_subscription(v_old.organization_id);
  perform public._assert_bed_allocatable(v_new_bed);
  select * into v_room from public.rooms where id = v_new_bed.room_id;

  if v_new_bed.status <> 'available' then
    raise exception 'Bed % in room % is %', v_new_bed.label, v_room.room_number, v_new_bed.status using errcode = 'P0001';
  end if;
  if p_transfer_date is null or p_transfer_date < v_old.start_date or p_transfer_date > current_date + 60 then
    raise exception 'The transfer date must be on or after the current allocation started (%)', v_old.start_date
      using errcode = 'P0001';
  end if;

  update public.bed_allocations
     set status = 'ended', end_date = p_transfer_date, ended_by = v_uid,
         end_reason = 'Transferred' || coalesce(': ' || nullif(trim(p_reason), ''), '')
   where id = v_old.id;
  update public.beds set status = 'available', status_reason = null where id = v_old.bed_id and status = 'occupied';

  insert into public.bed_allocations (organization_id, hostel_id, bed_id, resident_id, start_date, monthly_rent,
                                      security_deposit, previous_allocation_id, notes, allocated_by)
  values (v_new_bed.organization_id, v_new_bed.hostel_id, v_new_bed.id, v_old.resident_id, p_transfer_date,
          coalesce(p_monthly_rent, v_room.monthly_rent), coalesce(p_security_deposit, v_old.security_deposit),
          v_old.id, nullif(trim(p_reason), ''), v_uid)
  returning id into v_id;
  update public.beds set status = 'occupied', status_reason = null where id = v_new_bed.id;
  update public.residents set hostel_id = v_new_bed.hostel_id where id = v_old.resident_id and hostel_id <> v_new_bed.hostel_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Reservations
-- ---------------------------------------------------------------------
create or replace function public.reserve_bed(
  p_bed_id         uuid,
  p_reserved_until timestamptz,
  p_resident_id    uuid default null,
  p_guest_name     text default null,
  p_guest_phone    text default null,
  p_notes          text default null
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid  uuid := public._require_uid();
  v_bed  public.beds;
  v_room public.rooms;
  v_id   uuid;
begin
  v_bed := public._lock_bed_for_allocation(p_bed_id);
  perform public._assert_subscription(v_bed.organization_id);
  perform public._assert_bed_allocatable(v_bed);
  select * into v_room from public.rooms where id = v_bed.room_id;
  if v_bed.status <> 'available' then
    raise exception 'Bed % in room % is %', v_bed.label, v_room.room_number, v_bed.status using errcode = 'P0001';
  end if;
  if p_reserved_until is null or p_reserved_until <= now() or p_reserved_until > now() + interval '90 days' then
    raise exception 'A reservation must end within the next 90 days' using errcode = 'P0001';
  end if;
  if p_resident_id is not null and not exists (
       select 1 from public.residents where id = p_resident_id and organization_id = v_bed.organization_id and status = 'active') then
    raise exception 'Resident not found in this organization' using errcode = 'P0001';
  end if;
  if p_resident_id is null and length(trim(coalesce(p_guest_name, ''))) = 0 then
    raise exception 'Choose a resident or enter the name of the person the bed is held for' using errcode = 'P0001';
  end if;

  insert into public.bed_reservations (organization_id, hostel_id, bed_id, resident_id, guest_name, guest_phone,
                                       reserved_until, notes, created_by)
  values (v_bed.organization_id, v_bed.hostel_id, v_bed.id, p_resident_id, nullif(trim(p_guest_name), ''),
          nullif(trim(p_guest_phone), ''), p_reserved_until, nullif(trim(p_notes), ''), v_uid)
  returning id into v_id;
  update public.beds set status = 'reserved', status_reason = null where id = v_bed.id;
  return v_id;
end $$;

create or replace function public.cancel_reservation(p_reservation_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
  v_res public.bed_reservations;
begin
  select * into v_res from public.bed_reservations where id = p_reservation_id;
  if v_res.id is null then
    perform public._forbidden('Reservation not found');
  end if;
  perform public._lock_bed_for_allocation(v_res.bed_id);
  select * into v_res from public.bed_reservations where id = p_reservation_id for update;
  if v_res.status <> 'active' then
    raise exception 'This reservation is already %', v_res.status using errcode = 'P0001';
  end if;
  update public.bed_reservations
     set status = 'cancelled', closed_by = v_uid, closed_at = now(),
         notes = concat_ws(E'\n', notes, 'Cancelled: ' || nullif(trim(p_reason), ''))
   where id = v_res.id;
  update public.beds set status = 'available' where id = v_res.bed_id and status = 'reserved';
end $$;

-- Hourly job: release beds whose reservation has run out.
create or replace function public.process_bed_reservations()
returns integer language plpgsql security definer set search_path = public, extensions as $$
declare v_count integer;
begin
  with expired as (
    update public.bed_reservations
       set status = 'expired', closed_at = now()
     where status = 'active' and reserved_until <= now()
    returning bed_id
  )
  update public.beds b set status = 'available'
    from expired e where b.id = e.bed_id and b.status = 'reserved';
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- ---------------------------------------------------------------------
-- Bed status (block / maintenance) and room changes
-- ---------------------------------------------------------------------
create or replace function public.set_bed_status(p_bed_id uuid, p_status public.bed_status, p_reason text default null)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_bed public.beds;
begin
  perform public._require_uid();
  select * into v_bed from public.beds where id = p_bed_id for update;
  if v_bed.id is null or not public.has_permission(v_bed.organization_id, 'rooms.manage', v_bed.hostel_id) then
    perform public._forbidden('Bed not found, or you cannot manage rooms in this branch');
  end if;
  if p_status not in ('available', 'blocked', 'maintenance') then
    raise exception 'Beds become occupied or reserved through allocation and reservation' using errcode = 'P0001';
  end if;
  if v_bed.status in ('occupied', 'reserved') then
    raise exception 'This bed is %. End the allocation or reservation first.', v_bed.status using errcode = 'P0001';
  end if;
  if p_status <> 'available' and length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Give a reason for taking the bed out of use' using errcode = 'P0001';
  end if;
  update public.beds
     set status = p_status, status_reason = case when p_status = 'available' then null else trim(p_reason) end
   where id = v_bed.id;
end $$;

create or replace function public.create_room_change_request(
  p_allocation_id     uuid,
  p_reason            text,
  p_preferred_room_id uuid default null
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid   uuid := public._require_uid();
  v_alloc public.bed_allocations;
  v_id    uuid;
begin
  select * into v_alloc from public.bed_allocations where id = p_allocation_id;
  if v_alloc.id is null or not public.has_permission(v_alloc.organization_id, 'allocations.manage', v_alloc.hostel_id) then
    perform public._forbidden('Allocation not found, or you cannot manage allocations in this branch');
  end if;
  if v_alloc.status <> 'active' then
    raise exception 'Only a current allocation can be changed' using errcode = 'P0001';
  end if;
  if p_preferred_room_id is not null
     and not exists (select 1 from public.rooms where id = p_preferred_room_id and organization_id = v_alloc.organization_id) then
    raise exception 'Preferred room not found' using errcode = 'P0001';
  end if;
  insert into public.room_change_requests (organization_id, hostel_id, resident_id, allocation_id, preferred_room_id,
                                           reason, requested_by)
  values (v_alloc.organization_id, v_alloc.hostel_id, v_alloc.resident_id, v_alloc.id, p_preferred_room_id,
          trim(p_reason), v_uid)
  returning id into v_id;
  return v_id;
exception
  when unique_violation then
    raise exception 'This resident already has a pending room change request' using errcode = 'P0001';
end $$;

create or replace function public.decide_room_change_request(
  p_request_id uuid,
  p_approve    boolean,
  p_new_bed_id uuid default null,
  p_note       text default null
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
  v_req public.room_change_requests;
  v_new uuid;
begin
  select * into v_req from public.room_change_requests where id = p_request_id for update;
  if v_req.id is null or not public.has_permission(v_req.organization_id, 'allocations.manage', v_req.hostel_id) then
    perform public._forbidden('Request not found, or you cannot manage allocations in this branch');
  end if;
  if v_req.status <> 'pending' then
    raise exception 'This request is already %', v_req.status using errcode = 'P0001';
  end if;
  if p_approve then
    if p_new_bed_id is null then
      raise exception 'Choose the bed to move the resident to' using errcode = 'P0001';
    end if;
    v_new := public.transfer_allocation(v_req.allocation_id, p_new_bed_id, current_date,
                                        coalesce(nullif(trim(p_note), ''), 'Room change request'));
    update public.room_change_requests
       set status = 'completed', new_allocation_id = v_new, decision_note = nullif(trim(p_note), ''),
           decided_by = v_uid, decided_at = now()
     where id = v_req.id;
  else
    if length(trim(coalesce(p_note, ''))) = 0 then
      raise exception 'Give a reason for rejecting the request' using errcode = 'P0001';
    end if;
    update public.room_change_requests
       set status = 'rejected', decision_note = trim(p_note), decided_by = v_uid, decided_at = now()
     where id = v_req.id;
  end if;
  return v_new;
end $$;

-- ---------------------------------------------------------------------
-- Occupancy (security invoker: RLS decides which branches are counted)
-- ---------------------------------------------------------------------
create or replace function public.get_occupancy_summary(p_org uuid)
returns jsonb language sql stable security invoker set search_path = public, extensions as $$
  select coalesce(jsonb_agg(row_to_json(x) order by x.name), '[]'::jsonb)
  from (
    select h.id as hostel_id, h.name, h.code, h.city, h.status,
           (select count(*) from public.rooms r where r.hostel_id = h.id) as rooms,
           count(b.id) as beds,
           count(b.id) filter (where b.status = 'occupied') as occupied,
           count(b.id) filter (where b.status = 'reserved') as reserved,
           count(b.id) filter (where b.status = 'available') as available,
           count(b.id) filter (where b.status in ('blocked', 'maintenance')) as unavailable
    from public.hostels h
    left join public.beds b on b.hostel_id = h.id
    where h.organization_id = p_org
    group by h.id
  ) x;
$$;

-- ---------------------------------------------------------------------
-- Function privileges. Supabase grants EXECUTE on new functions to
-- anon and authenticated by default, so reset every HostelHub function:
-- internal helpers, triggers and jobs are service_role only; the rest
-- are for signed-in users.
-- ---------------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname, t.typname as ret
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    join pg_type t on t.oid = p.prorettype
    where n.nspname = 'public'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    if left(f.proname, 1) = '_' or f.ret = 'trigger' or f.proname like 'process\_%' then
      execute format('revoke execute on function %s from authenticated', f.sig);
    else
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Scheduled job (pg_cron when available)
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('hostelhub-bed-reservations', '5 * * * *', 'select public.process_bed_reservations()');
  end if;
end $$;
