-- =====================================================================
-- HostelHub · Phase 2 · Hostel branches, floors, rooms, beds, allocation
--
-- Tenant consistency is enforced by composite foreign keys: a child row
-- carries (organization_id, hostel_id, ...) and references the parent's
-- matching unique key, so a room can never point at another
-- organization's hostel, a bed at another hostel's room, and so on.
--
-- `residents` is created here in its minimal form (identity + branch) so
-- beds can be allocated. Phase 3 extends it with documents, guardians,
-- agreements and the full registration flow.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------
create type public.hostel_type as enum ('boys', 'girls', 'co_living', 'working_professionals', 'other');
create type public.hostel_status as enum ('active', 'under_setup', 'inactive');
create type public.room_sharing as enum ('single', 'double', 'triple', 'four', 'dormitory', 'private');
create type public.washroom_type as enum ('attached', 'common', 'shared');
create type public.room_status as enum ('active', 'maintenance', 'inactive');
create type public.bed_status as enum ('available', 'reserved', 'occupied', 'blocked', 'maintenance');
create type public.gender as enum ('male', 'female', 'other');
create type public.resident_status as enum ('active', 'inactive', 'left');
create type public.allocation_status as enum ('active', 'ended');
create type public.reservation_status as enum ('active', 'converted', 'cancelled', 'expired');
create type public.inspection_result as enum ('pass', 'minor_issues', 'fail');
create type public.room_change_status as enum ('pending', 'completed', 'rejected', 'cancelled');
create type public.facility_category as enum ('common', 'safety', 'services');

-- ---------------------------------------------------------------------
-- Hostels (branches)
-- ---------------------------------------------------------------------
create table public.hostels (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name            text not null check (length(trim(name)) between 2 and 120),
  code            text not null check (code ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
  hostel_type     public.hostel_type not null default 'co_living',
  status          public.hostel_status not null default 'active',
  address_line    text,
  city            text,
  state           text,
  pin_code        text check (pin_code is null or pin_code ~ '^[0-9]{6}$'),
  country         text not null default 'India',
  latitude        numeric(9,6) check (latitude is null or latitude between -90 and 90),
  longitude       numeric(9,6) check (longitude is null or longitude between -180 and 180),
  total_floors    integer check (total_floors is null or total_floors between 0 and 200),
  contact_phone   text,
  contact_email   text,
  description     text,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, code),
  unique (organization_id, id)
);
create index hostels_org_idx on public.hostels (organization_id, status);
create trigger trg_hostels_updated before update on public.hostels
  for each row execute function public.set_updated_at();

-- Branch roles and invitations now point at real branches.
alter table public.member_roles
  add constraint member_roles_hostel_fkey foreign key (organization_id, hostel_id)
  references public.hostels (organization_id, id) on delete restrict;
alter table public.organization_invitations
  add constraint organization_invitations_hostel_fkey foreign key (organization_id, hostel_id)
  references public.hostels (organization_id, id) on delete cascade;

create table public.hostel_contacts (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hostel_id       uuid not null,
  name            text not null check (length(trim(name)) > 0),
  designation     text,
  phone           text,
  email           text,
  is_primary      boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete cascade
);
create index hostel_contacts_hostel_idx on public.hostel_contacts (hostel_id);
create trigger trg_hostel_contacts_updated before update on public.hostel_contacts
  for each row execute function public.set_updated_at();

-- One row per weekday (0 = Sunday). Gate times and curfew.
create table public.hostel_operating_hours (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hostel_id       uuid not null,
  day_of_week     smallint not null check (day_of_week between 0 and 6),
  opens_at        time,
  closes_at       time,
  curfew_at       time,
  is_closed       boolean not null default false,
  updated_at      timestamptz not null default now(),
  unique (hostel_id, day_of_week),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete cascade
);
create trigger trg_hostel_hours_updated before update on public.hostel_operating_hours
  for each row execute function public.set_updated_at();

-- Branch policies (check-in, notice period, refunds ...). Enforceable
-- rules with violations arrive in Phase 6 as hostel_rules.
create table public.hostel_policies (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hostel_id       uuid not null,
  title           text not null check (length(trim(title)) > 0),
  body            text not null default '',
  effective_from  date,
  is_active       boolean not null default true,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete cascade
);
create index hostel_policies_hostel_idx on public.hostel_policies (hostel_id);
create trigger trg_hostel_policies_updated before update on public.hostel_policies
  for each row execute function public.set_updated_at();

-- Photos live in the private "hostel-media" bucket; rows hold the path.
create table public.hostel_photos (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hostel_id       uuid not null,
  storage_path    text not null unique,
  caption         text,
  sort_order      integer not null default 0,
  uploaded_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete cascade
);
create index hostel_photos_hostel_idx on public.hostel_photos (hostel_id);

-- ---------------------------------------------------------------------
-- Facility & amenity catalogues (system rows have organization_id null)
-- ---------------------------------------------------------------------
create table public.facilities (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete cascade,
  key             text not null,
  name            text not null,
  category        public.facility_category not null default 'common',
  sort_order      integer not null default 0,
  unique nulls not distinct (organization_id, key)
);

create table public.hostel_facilities (
  organization_id uuid not null,
  hostel_id       uuid not null,
  facility_id     uuid not null references public.facilities (id) on delete cascade,
  is_available    boolean not null default true,
  notes           text,
  primary key (hostel_id, facility_id),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete cascade
);

create table public.amenities (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete cascade,
  key             text not null,
  name            text not null,
  sort_order      integer not null default 0,
  unique nulls not distinct (organization_id, key)
);

-- ---------------------------------------------------------------------
-- Floors
-- ---------------------------------------------------------------------
create table public.floors (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hostel_id       uuid not null,
  floor_number    integer not null check (floor_number between -5 and 200),
  name            text not null check (length(trim(name)) > 0),
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (hostel_id, floor_number),
  unique (hostel_id, id),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict
);
create index floors_org_idx on public.floors (organization_id);
create trigger trg_floors_updated before update on public.floors
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Room types (organization templates; prices are entered by the org)
-- ---------------------------------------------------------------------
create table public.room_types (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  name             text not null check (length(trim(name)) > 0),
  sharing          public.room_sharing not null,
  capacity         integer not null check (capacity between 1 and 50),
  is_ac            boolean not null default false,
  washroom_type    public.washroom_type not null default 'common',
  default_rent     numeric(12,2) check (default_rent is null or default_rent >= 0),
  default_deposit  numeric(12,2) check (default_deposit is null or default_deposit >= 0),
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, name),
  unique (organization_id, id)
);
create trigger trg_room_types_updated before update on public.room_types
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Rooms and beds
-- ---------------------------------------------------------------------
create table public.rooms (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  hostel_id        uuid not null,
  floor_id         uuid not null,
  room_type_id     uuid,
  room_number      text not null check (length(trim(room_number)) between 1 and 20),
  sharing          public.room_sharing not null,
  capacity         integer not null check (capacity between 1 and 50),
  area_sqft        numeric(8,2) check (area_sqft is null or area_sqft > 0),
  washroom_type    public.washroom_type not null default 'common',
  is_ac            boolean not null default false,
  monthly_rent     numeric(12,2) not null check (monthly_rent >= 0),
  security_deposit numeric(12,2) not null default 0 check (security_deposit >= 0),
  status           public.room_status not null default 'active',
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (hostel_id, room_number),
  unique (organization_id, hostel_id, id),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (hostel_id, floor_id) references public.floors (hostel_id, id) on delete restrict,
  foreign key (organization_id, room_type_id) references public.room_types (organization_id, id) on delete restrict
);
create index rooms_org_hostel_idx on public.rooms (organization_id, hostel_id);
create index rooms_floor_idx on public.rooms (floor_id);
create trigger trg_rooms_updated before update on public.rooms
  for each row execute function public.set_updated_at();

create table public.room_amenities (
  organization_id uuid not null,
  hostel_id       uuid not null,
  room_id         uuid not null,
  amenity_id      uuid not null references public.amenities (id) on delete cascade,
  primary key (room_id, amenity_id),
  foreign key (organization_id, hostel_id, room_id) references public.rooms (organization_id, hostel_id, id) on delete cascade
);

create table public.room_photos (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hostel_id       uuid not null,
  room_id         uuid not null,
  storage_path    text not null unique,
  caption         text,
  uploaded_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, hostel_id, room_id) references public.rooms (organization_id, hostel_id, id) on delete cascade
);
create index room_photos_room_idx on public.room_photos (room_id);

create table public.beds (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hostel_id       uuid not null,
  room_id         uuid not null,
  label           text not null check (length(trim(label)) between 1 and 10),
  status          public.bed_status not null default 'available',
  status_reason   text,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (room_id, label),
  unique (organization_id, hostel_id, id),
  foreign key (organization_id, hostel_id, room_id) references public.rooms (organization_id, hostel_id, id) on delete cascade
);
create index beds_org_hostel_status_idx on public.beds (organization_id, hostel_id, status);
create index beds_room_idx on public.beds (room_id);
create trigger trg_beds_updated before update on public.beds
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Residents (minimal; extended in Phase 3)
-- ---------------------------------------------------------------------
create table public.residents (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hostel_id       uuid not null,
  user_id         uuid references auth.users (id) on delete set null,
  full_name       text not null check (length(trim(full_name)) between 2 and 120),
  phone           text,
  email           text,
  gender          public.gender,
  status          public.resident_status not null default 'active',
  notes           text,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict
);
create index residents_org_hostel_idx on public.residents (organization_id, hostel_id, status);
create unique index residents_org_phone_uq on public.residents (organization_id, phone)
  where phone is not null and status <> 'left';
create trigger trg_residents_updated before update on public.residents
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Allocation, reservations, inspections, room changes
-- ---------------------------------------------------------------------
create table public.bed_allocations (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid not null,
  hostel_id              uuid not null,
  bed_id                 uuid not null,
  resident_id            uuid not null,
  status                 public.allocation_status not null default 'active',
  start_date             date not null default current_date,
  end_date               date,
  monthly_rent           numeric(12,2) not null check (monthly_rent >= 0),
  security_deposit       numeric(12,2) not null default 0 check (security_deposit >= 0),
  previous_allocation_id uuid references public.bed_allocations (id) on delete restrict,
  reservation_id         uuid,
  notes                  text,
  end_reason             text,
  allocated_by           uuid references auth.users (id) on delete set null,
  ended_by               uuid references auth.users (id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check (end_date is null or end_date >= start_date),
  check ((status = 'active') = (end_date is null)),
  foreign key (organization_id, hostel_id, bed_id) references public.beds (organization_id, hostel_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict
);
-- The database itself refuses double booking, whatever the caller does.
create unique index bed_allocations_one_active_per_bed on public.bed_allocations (bed_id) where status = 'active';
create unique index bed_allocations_one_active_per_resident on public.bed_allocations (resident_id) where status = 'active';
create index bed_allocations_org_hostel_idx on public.bed_allocations (organization_id, hostel_id, status);
create index bed_allocations_resident_idx on public.bed_allocations (resident_id);
create index bed_allocations_bed_idx on public.bed_allocations (bed_id);
create trigger trg_bed_allocations_updated before update on public.bed_allocations
  for each row execute function public.set_updated_at();

create table public.bed_reservations (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null,
  hostel_id         uuid not null,
  bed_id            uuid not null,
  resident_id       uuid,
  guest_name        text,
  guest_phone       text,
  reserved_until    timestamptz not null,
  status            public.reservation_status not null default 'active',
  notes             text,
  allocation_id     uuid references public.bed_allocations (id) on delete restrict,
  created_by        uuid references auth.users (id) on delete set null,
  closed_by         uuid references auth.users (id) on delete set null,
  closed_at         timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (resident_id is not null or length(trim(coalesce(guest_name, ''))) > 0),
  foreign key (organization_id, hostel_id, bed_id) references public.beds (organization_id, hostel_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict
);
create unique index bed_reservations_one_active_per_bed on public.bed_reservations (bed_id) where status = 'active';
create index bed_reservations_org_hostel_idx on public.bed_reservations (organization_id, hostel_id, status);
create index bed_reservations_until_idx on public.bed_reservations (reserved_until) where status = 'active';
create trigger trg_bed_reservations_updated before update on public.bed_reservations
  for each row execute function public.set_updated_at();

alter table public.bed_allocations
  add constraint bed_allocations_reservation_fkey foreign key (reservation_id)
  references public.bed_reservations (id) on delete restrict;

create table public.room_inspections (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hostel_id       uuid not null,
  room_id         uuid not null,
  inspected_at    timestamptz not null default now(),
  inspected_by    uuid default auth.uid() references auth.users (id) on delete set null,
  result          public.inspection_result not null,
  cleanliness     smallint check (cleanliness is null or cleanliness between 1 and 5),
  issues          text,
  notes           text,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, hostel_id, room_id) references public.rooms (organization_id, hostel_id, id) on delete cascade
);
create index room_inspections_room_idx on public.room_inspections (room_id, inspected_at desc);
create index room_inspections_org_hostel_idx on public.room_inspections (organization_id, hostel_id);

create table public.room_change_requests (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null,
  hostel_id           uuid not null,
  resident_id         uuid not null,
  allocation_id       uuid not null references public.bed_allocations (id) on delete restrict,
  preferred_room_id   uuid references public.rooms (id) on delete set null,
  reason              text not null check (length(trim(reason)) > 0),
  status              public.room_change_status not null default 'pending',
  decision_note       text,
  new_allocation_id   uuid references public.bed_allocations (id) on delete restrict,
  requested_by        uuid references auth.users (id) on delete set null,
  decided_by          uuid references auth.users (id) on delete set null,
  decided_at          timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict
);
create unique index room_change_requests_one_pending on public.room_change_requests (resident_id) where status = 'pending';
create index room_change_requests_org_hostel_idx on public.room_change_requests (organization_id, hostel_id, status);
create trigger trg_room_change_requests_updated before update on public.room_change_requests
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Audit
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'hostels', 'hostel_contacts', 'hostel_operating_hours', 'hostel_policies', 'hostel_photos', 'hostel_facilities',
    'floors', 'room_types', 'rooms', 'room_amenities', 'room_photos', 'beds', 'residents',
    'bed_allocations', 'bed_reservations', 'room_inspections', 'room_change_requests']
  loop
    execute format(
      'create trigger trg_audit_%1$s after insert or update or delete on public.%1$I
         for each row execute function public.audit_row_change()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Catalogue seed
-- ---------------------------------------------------------------------
insert into public.facilities (key, name, category, sort_order) values
  ('kitchen',        'Kitchen',          'common',   1),
  ('dining_hall',    'Dining hall',      'common',   2),
  ('laundry',        'Laundry',          'services', 3),
  ('gym',            'Gym',              'common',   4),
  ('common_room',    'Common room',      'common',   5),
  ('parking',        'Parking',          'common',   6),
  ('cctv',           'CCTV',             'safety',   7),
  ('water_purifier', 'Water purifier',   'services', 8),
  ('power_backup',   'Power backup',     'services', 9),
  ('housekeeping',   'Housekeeping',     'services', 10),
  ('study_room',     'Study room',       'common',   11),
  ('medical_room',   'Medical room',     'safety',   12),
  ('fire_safety',    'Fire safety',      'safety',   13),
  ('wifi',           'Wi-Fi',            'services', 14);

insert into public.amenities (key, name, sort_order) values
  ('bed',               'Bed',               1),
  ('mattress',          'Mattress',          2),
  ('wardrobe',          'Wardrobe',          3),
  ('study_table',       'Study table',       4),
  ('chair',             'Chair',             5),
  ('fan',               'Fan',               6),
  ('ac',                'AC',                7),
  ('attached_washroom', 'Attached washroom', 8),
  ('geyser',            'Geyser',            9),
  ('wifi',              'Wi-Fi',             10),
  ('balcony',           'Balcony',           11);
