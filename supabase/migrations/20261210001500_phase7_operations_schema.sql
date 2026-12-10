-- =====================================================================
-- HostelHub · Phase 7 · Kitchen & Mess, Facilities, Maintenance,
-- Visitors & Staff Management
-- =====================================================================

create type public.meal_slot as enum ('breakfast', 'lunch', 'snacks', 'dinner');
create type public.diet_type as enum ('veg', 'non_veg', 'eggetarian', 'vegan', 'jain');
create type public.meal_subscription_status as enum ('active', 'paused', 'cancelled');
create type public.inventory_category as enum (
  'grains', 'vegetables', 'dairy', 'spices', 'beverages', 'cleaning', 'packaging', 'other'
);
create type public.inventory_txn_type as enum ('stock_in', 'stock_out', 'adjustment', 'waste');
create type public.food_expense_category as enum (
  'groceries', 'vegetables', 'dairy', 'gas_fuel', 'catering', 'utensils', 'other'
);
create type public.maintenance_category as enum (
  'electrical', 'plumbing', 'furniture', 'cleaning', 'internet', 'ac', 'washroom', 'other'
);
create type public.maintenance_priority as enum ('low', 'medium', 'high', 'urgent');
create type public.maintenance_status as enum (
  'open', 'assigned', 'in_progress', 'resolved', 'closed', 'cancelled'
);
create type public.visitor_log_status as enum ('checked_in', 'checked_out', 'denied');
create type public.staff_department as enum (
  'administration', 'warden', 'security', 'kitchen', 'maintenance', 'housekeeping', 'accounts', 'other'
);
create type public.shift_name as enum ('morning', 'evening', 'night', 'general');
create type public.shift_attendance_status as enum ('scheduled', 'present', 'absent', 'on_leave', 'completed');

-- ---------------------------------------------------------------------
-- Extend hostel_facilities with branch maintenance configuration
-- ---------------------------------------------------------------------
alter table public.hostel_facilities
  add column if not exists maintenance_status text not null default 'operational'
    check (maintenance_status in ('operational', 'under_maintenance', 'out_of_service')),
  add column if not exists last_serviced_on date;

-- ---------------------------------------------------------------------
-- Kitchen & Mess
-- ---------------------------------------------------------------------
create table public.meal_plans (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete cascade,
  hostel_id          uuid,
  name               text not null check (length(trim(name)) between 2 and 120),
  description        text,
  monthly_price      numeric(12,2) not null default 0 check (monthly_price >= 0),
  includes_breakfast boolean not null default true,
  includes_lunch     boolean not null default true,
  includes_snacks    boolean not null default true,
  includes_dinner    boolean not null default true,
  is_active          boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete cascade
);

create index meal_plans_org_idx on public.meal_plans (organization_id, is_active);
create trigger trg_meal_plans_updated before update on public.meal_plans
  for each row execute function public.set_updated_at();

create table public.resident_meal_subscriptions (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid not null,
  resident_id     uuid not null,
  meal_plan_id    uuid not null references public.meal_plans (id) on delete restrict,
  status          public.meal_subscription_status not null default 'active',
  monthly_charge  numeric(12,2) not null default 0 check (monthly_charge >= 0),
  start_date      date not null default current_date,
  end_date        date,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (end_date is null or end_date >= start_date),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete cascade
);

create unique index resident_one_active_meal_sub
  on public.resident_meal_subscriptions (resident_id) where status = 'active';
create index meal_subs_branch_idx on public.resident_meal_subscriptions (organization_id, hostel_id, status);
create trigger trg_meal_subs_updated before update on public.resident_meal_subscriptions
  for each row execute function public.set_updated_at();

create table public.food_menus (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid not null,
  menu_date       date not null,
  meal_slot       public.meal_slot not null,
  items           text not null check (length(trim(items)) between 2 and 1000),
  veg_items       text,
  non_veg_items   text,
  is_special      boolean not null default false,
  notes           text,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (hostel_id, menu_date, meal_slot),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete cascade
);

create index food_menus_branch_date_idx on public.food_menus (organization_id, hostel_id, menu_date);
create trigger trg_food_menus_updated before update on public.food_menus
  for each row execute function public.set_updated_at();

create table public.meal_attendance (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid not null,
  resident_id     uuid not null,
  meal_date       date not null default current_date,
  meal_slot       public.meal_slot not null,
  attended        boolean not null default true,
  recorded_by     uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (resident_id, meal_date, meal_slot),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete cascade
);

create index meal_attendance_branch_date_idx on public.meal_attendance (organization_id, hostel_id, meal_date, meal_slot);

create table public.food_preferences (
  resident_id     uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid not null,
  diet_type       public.diet_type not null default 'veg',
  allergies       text,
  spice_level     text check (spice_level is null or spice_level in ('mild', 'medium', 'spicy')),
  notes           text,
  updated_at      timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete cascade
);

create trigger trg_food_preferences_updated before update on public.food_preferences
  for each row execute function public.set_updated_at();

create table public.meal_feedback (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid not null,
  resident_id     uuid not null,
  meal_date       date not null default current_date,
  meal_slot       public.meal_slot not null,
  rating          integer not null check (rating between 1 and 5),
  comments        text,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete cascade
);

create index meal_feedback_branch_idx on public.meal_feedback (organization_id, hostel_id, meal_date desc);

-- ---------------------------------------------------------------------
-- Kitchen Inventory & Food Expenses
-- ---------------------------------------------------------------------
create table public.inventory_items (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid not null,
  name            text not null check (length(trim(name)) between 2 and 120),
  category        public.inventory_category not null default 'grains',
  unit            text not null default 'kg' check (length(trim(unit)) between 1 and 20),
  current_qty     numeric(12,2) not null default 0 check (current_qty >= 0),
  reorder_level   numeric(12,2) not null default 0 check (reorder_level >= 0),
  unit_cost       numeric(12,2) not null default 0 check (unit_cost >= 0),
  supplier_name   text,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (hostel_id, name),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete cascade
);

create index inventory_items_branch_idx on public.inventory_items (organization_id, hostel_id, is_active);
create trigger trg_inventory_items_updated before update on public.inventory_items
  for each row execute function public.set_updated_at();

create table public.inventory_transactions (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid not null,
  item_id         uuid not null references public.inventory_items (id) on delete cascade,
  txn_type        public.inventory_txn_type not null,
  quantity        numeric(12,2) not null check (quantity > 0),
  unit_cost       numeric(12,2) not null default 0 check (unit_cost >= 0),
  total_cost      numeric(12,2) not null default 0 check (total_cost >= 0),
  reference       text,
  notes           text,
  recorded_by     uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict
);

create index inventory_txns_item_idx on public.inventory_transactions (item_id, created_at desc);

create or replace function public.inventory_txn_immutable()
returns trigger language plpgsql as $$
begin
  raise exception 'inventory_transactions is append-only' using errcode = '42501';
end $$;

create trigger trg_inventory_txn_immutable before update or delete on public.inventory_transactions
  for each row execute function public.inventory_txn_immutable();

create table public.food_expenses (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid not null,
  title           text not null check (length(trim(title)) between 2 and 160),
  category        public.food_expense_category not null default 'groceries',
  amount          numeric(12,2) not null check (amount > 0),
  expense_date    date not null default current_date,
  vendor          text,
  invoice_ref     text,
  notes           text,
  recorded_by     uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict
);

create index food_expenses_branch_date_idx on public.food_expenses (organization_id, hostel_id, expense_date desc);

-- ---------------------------------------------------------------------
-- Maintenance Requests & Updates
-- ---------------------------------------------------------------------
create table public.maintenance_requests (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete cascade,
  hostel_id          uuid not null,
  resident_id        uuid,
  room_id            uuid,
  request_number     text not null,
  category           public.maintenance_category not null default 'other',
  priority           public.maintenance_priority not null default 'medium',
  title              text not null check (length(trim(title)) between 3 and 160),
  description        text not null check (length(trim(description)) between 3 and 2000),
  photo_path         text,
  status             public.maintenance_status not null default 'open',
  assigned_to        uuid references auth.users (id) on delete set null,
  assigned_at        timestamptz,
  started_at         timestamptz,
  resolved_at        timestamptz,
  closed_at          timestamptz,
  resolution_summary text,
  reported_by        uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (organization_id, request_number),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete set null,
  foreign key (room_id) references public.rooms (id) on delete set null
);

create index maintenance_branch_status_idx on public.maintenance_requests (organization_id, hostel_id, status, created_at desc);
create index maintenance_assigned_idx on public.maintenance_requests (assigned_to, status) where assigned_to is not null;

create or replace function public._maintenance_assign_number()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.request_number is null or trim(new.request_number) = '' then
    new.request_number := 'MNT-' || lpad(public._next_number(new.organization_id, 'maintenance')::text, 5, '0');
  end if;
  return new;
end $$;

create trigger trg_maintenance_number before insert on public.maintenance_requests
  for each row execute function public._maintenance_assign_number();
create trigger trg_maintenance_updated before update on public.maintenance_requests
  for each row execute function public.set_updated_at();

create table public.maintenance_updates (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid not null,
  request_id      uuid not null references public.maintenance_requests (id) on delete cascade,
  status_from     public.maintenance_status,
  status_to       public.maintenance_status not null,
  notes           text not null check (length(trim(notes)) between 1 and 1000),
  photo_path      text,
  updated_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict
);

create index maintenance_updates_req_idx on public.maintenance_updates (request_id, created_at);

create or replace function public.maintenance_updates_immutable()
returns trigger language plpgsql as $$
begin
  raise exception 'maintenance_updates is append-only' using errcode = '42501';
end $$;

create trigger trg_maintenance_updates_immutable before update or delete on public.maintenance_updates
  for each row execute function public.maintenance_updates_immutable();

-- ---------------------------------------------------------------------
-- Visitors & Visitor Logs
-- ---------------------------------------------------------------------
create table public.visitors (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations (id) on delete cascade,
  hostel_id           uuid not null,
  full_name           text not null check (length(trim(full_name)) between 2 and 120),
  phone               text not null check (length(trim(phone)) between 5 and 30),
  id_type             public.id_document_type,
  id_number_masked    text check (id_number_masked is null or id_number_masked ~ '^X*[A-Za-z0-9]{0,4}$'),
  photo_path          text,
  company_or_relation text,
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict
);

create index visitors_branch_phone_idx on public.visitors (organization_id, hostel_id, phone);
create trigger trg_visitors_updated before update on public.visitors
  for each row execute function public.set_updated_at();

create table public.visitor_logs (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid not null,
  visitor_id      uuid not null references public.visitors (id) on delete restrict,
  resident_id     uuid,
  pass_code       text not null,
  purpose         text not null check (length(trim(purpose)) between 2 and 240),
  status          public.visitor_log_status not null default 'checked_in',
  entry_time      timestamptz not null default now(),
  exit_time       timestamptz,
  approved_by     uuid references auth.users (id) on delete set null,
  recorded_by     uuid references auth.users (id) on delete set null,
  remarks         text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, pass_code),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete set null
);

create index visitor_logs_branch_time_idx on public.visitor_logs (organization_id, hostel_id, status, entry_time desc);

create or replace function public._visitor_assign_pass()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.pass_code is null or trim(new.pass_code) = '' then
    new.pass_code := 'VIS-' || lpad(public._next_number(new.organization_id, 'visitor_pass')::text, 5, '0');
  end if;
  return new;
end $$;

create trigger trg_visitor_pass before insert on public.visitor_logs
  for each row execute function public._visitor_assign_pass();
create trigger trg_visitor_logs_updated before update on public.visitor_logs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Staff Profiles & Shifts
-- ---------------------------------------------------------------------
create table public.staff_profiles (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  member_id         uuid unique references public.organization_members (id) on delete set null,
  hostel_id         uuid,
  employee_code     text not null default '',
  full_name         text not null check (length(trim(full_name)) between 2 and 120),
  designation       text not null check (length(trim(designation)) between 2 and 80),
  department        public.staff_department not null default 'administration',
  phone             text,
  emergency_contact text,
  joined_on         date not null default current_date,
  shift_preference  public.shift_name not null default 'general',
  is_active         boolean not null default true,
  notes             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (organization_id, employee_code),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete set null
);

create index staff_profiles_org_idx on public.staff_profiles (organization_id, hostel_id, is_active);

create or replace function public._staff_assign_code()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.employee_code is null or trim(new.employee_code) = '' then
    new.employee_code := 'STF-' || lpad(public._next_number(new.organization_id, 'staff')::text, 5, '0');
  end if;
  return new;
end $$;

create trigger trg_staff_code before insert on public.staff_profiles
  for each row execute function public._staff_assign_code();
create trigger trg_staff_profiles_updated before update on public.staff_profiles
  for each row execute function public.set_updated_at();

create table public.staff_shifts (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  hostel_id         uuid not null,
  staff_id          uuid not null references public.staff_profiles (id) on delete cascade,
  shift_date        date not null default current_date,
  shift_name        public.shift_name not null default 'general',
  start_time        time not null default '09:00',
  end_time          time not null default '18:00',
  attendance_status public.shift_attendance_status not null default 'scheduled',
  notes             text,
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict
);

create index staff_shifts_branch_date_idx on public.staff_shifts (organization_id, hostel_id, shift_date desc);
create index staff_shifts_staff_idx on public.staff_shifts (staff_id, shift_date desc);
create trigger trg_staff_shifts_updated before update on public.staff_shifts
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Audit triggers
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'meal_plans', 'resident_meal_subscriptions', 'food_menus', 'inventory_items',
    'food_expenses', 'maintenance_requests', 'visitors', 'visitor_logs',
    'staff_profiles', 'staff_shifts'
  ] loop
    execute format(
      'create trigger trg_audit_%1$s after insert or update or delete on public.%1$I
         for each row execute function public.audit_row_change()', t);
  end loop;
end $$;
