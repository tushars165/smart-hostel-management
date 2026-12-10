-- =====================================================================
-- HostelHub · Phase 5 · Attendance, QR tracking, Leave & Outpasses
--
-- Append-only event history (`attendance_logs`, `leave_approvals`),
-- transactional `resident_presence` for Realtime dashboards, expiring
-- QR outpasses, return records, exceptions and corrections.
-- =====================================================================

create type public.presence_status as enum ('inside', 'outside');
create type public.attendance_event_type as enum ('check_in', 'check_out');
create type public.attendance_recording_method as enum ('qr_scan', 'manual', 'outpass_qr', 'system');
create type public.entry_exit_device_type as enum ('qr_scanner', 'kiosk', 'manual_desk', 'biometric');
create type public.attendance_exception_type as enum (
  'late_return', 'overdue_return', 'curfew_breach', 'invalid_transition', 'unapproved_exit', 'other'
);
create type public.exception_severity as enum ('info', 'warning', 'critical');
create type public.exception_status as enum ('open', 'acknowledged', 'resolved');
create type public.leave_type as enum (
  'home_visit', 'medical', 'academic', 'personal', 'emergency', 'overnight', 'other'
);
create type public.leave_status as enum (
  'pending_guardian', 'pending_warden', 'approved', 'rejected', 'cancelled', 'completed', 'overdue_return'
);
create type public.approval_stage as enum ('guardian', 'warden');
create type public.approval_decision as enum ('approved', 'rejected');
create type public.outpass_status as enum ('active', 'used_exit', 'completed', 'expired', 'revoked');

-- ---------------------------------------------------------------------
-- Gate / entry-exit devices per branch
-- ---------------------------------------------------------------------
create table public.entry_exit_devices (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid not null,
  name            text not null check (length(trim(name)) between 2 and 80),
  device_code     text not null check (length(trim(device_code)) between 2 and 40),
  location_label  text,
  device_type     public.entry_exit_device_type not null default 'qr_scanner',
  is_active       boolean not null default true,
  last_seen_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, device_code),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete cascade
);

create index devices_hostel_idx on public.entry_exit_devices (organization_id, hostel_id, is_active);

create trigger trg_devices_updated before update on public.entry_exit_devices
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Resident QR codes (one active scannable token per resident)
-- ---------------------------------------------------------------------
create table public.resident_qr_codes (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  resident_id     uuid not null,
  token           text not null unique,
  is_active       boolean not null default true,
  issued_at       timestamptz not null default now(),
  rotated_at      timestamptz,
  created_by      uuid references auth.users (id) on delete set null,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete cascade
);

create unique index resident_qr_one_active_idx on public.resident_qr_codes (resident_id) where is_active;
create index resident_qr_org_idx on public.resident_qr_codes (organization_id, resident_id);

-- ---------------------------------------------------------------------
-- Leave requests, immutable approvals, expiring QR outpasses & returns
-- ---------------------------------------------------------------------
create table public.leave_requests (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations (id) on delete cascade,
  hostel_id            uuid not null,
  resident_id          uuid not null,
  request_number       text not null,
  leave_type           public.leave_type not null default 'personal',
  reason               text not null check (length(trim(reason)) between 3 and 1000),
  destination          text not null check (length(trim(destination)) between 2 and 240),
  departure_time       timestamptz not null,
  expected_return      timestamptz not null,
  contact_during_leave text not null check (length(trim(contact_during_leave)) between 5 and 40),
  supporting_doc_path  text,
  status               public.leave_status not null default 'pending_guardian',
  guardian_decided_at  timestamptz,
  warden_decided_at    timestamptz,
  rejected_reason      text,
  cancelled_at         timestamptz,
  submitted_by         uuid references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (organization_id, request_number),
  check (expected_return > departure_time),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict
);

create index leave_requests_branch_status_idx on public.leave_requests (organization_id, hostel_id, status, departure_time desc);
create index leave_requests_resident_idx on public.leave_requests (resident_id, created_at desc);

create or replace function public._leave_assign_number()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.request_number is null or trim(new.request_number) = '' then
    new.request_number := 'LV-' || lpad(public._next_number(new.organization_id, 'leave_request')::text, 5, '0');
  end if;
  return new;
end $$;

create trigger trg_leave_request_number before insert on public.leave_requests
  for each row execute function public._leave_assign_number();
create trigger trg_leave_requests_updated before update on public.leave_requests
  for each row execute function public.set_updated_at();

create table public.leave_approvals (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  hostel_id        uuid not null,
  leave_request_id uuid not null references public.leave_requests (id) on delete cascade,
  stage            public.approval_stage not null,
  decision         public.approval_decision not null,
  actor_user_id    uuid not null references auth.users (id) on delete restrict,
  guardian_id      uuid references public.guardians (id) on delete set null,
  remarks          text,
  decided_at       timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  unique (leave_request_id, stage),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict
);

create index leave_approvals_req_idx on public.leave_approvals (leave_request_id, decided_at);

create or replace function public.leave_approvals_immutable()
returns trigger language plpgsql as $$
begin
  raise exception 'leave_approvals is append-only' using errcode = '42501';
end $$;

create trigger trg_leave_approvals_immutable before update or delete on public.leave_approvals
  for each row execute function public.leave_approvals_immutable();

create table public.outpasses (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  hostel_id        uuid not null,
  resident_id      uuid not null,
  leave_request_id uuid not null unique references public.leave_requests (id) on delete restrict,
  outpass_code     text not null,
  qr_token         text not null unique,
  status           public.outpass_status not null default 'active',
  valid_from       timestamptz not null,
  valid_until      timestamptz not null,
  exit_logged_at   timestamptz,
  exit_logged_by   uuid references auth.users (id) on delete set null,
  return_logged_at timestamptz,
  return_logged_by uuid references auth.users (id) on delete set null,
  revoked_by       uuid references auth.users (id) on delete set null,
  revoked_at       timestamptz,
  revoke_reason    text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, outpass_code),
  check (valid_until > valid_from),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict
);

create index outpasses_branch_status_idx on public.outpasses (organization_id, hostel_id, status, valid_until);
create index outpasses_resident_idx on public.outpasses (resident_id, created_at desc);

create or replace function public._outpass_assign_code()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.outpass_code is null or trim(new.outpass_code) = '' then
    new.outpass_code := 'OP-' || lpad(public._next_number(new.organization_id, 'outpass')::text, 5, '0');
  end if;
  if new.qr_token is null or trim(new.qr_token) = '' then
    new.qr_token := 'HHOP-' || encode(gen_random_bytes(16), 'hex');
  end if;
  return new;
end $$;

create trigger trg_outpass_code before insert on public.outpasses
  for each row execute function public._outpass_assign_code();
create trigger trg_outpasses_updated before update on public.outpasses
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Immutable attendance logs + current resident presence
-- ---------------------------------------------------------------------
create table public.attendance_logs (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  hostel_id        uuid not null,
  resident_id      uuid not null,
  event_type       public.attendance_event_type not null,
  event_time       timestamptz not null default now(),
  recorded_by      uuid references auth.users (id) on delete set null,
  recording_method public.attendance_recording_method not null default 'manual',
  device_id        uuid references public.entry_exit_devices (id) on delete set null,
  outpass_id       uuid references public.outpasses (id) on delete set null,
  remarks          text,
  created_at       timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict
);

create index attendance_logs_branch_time_idx on public.attendance_logs (organization_id, hostel_id, event_time desc);
create index attendance_logs_resident_time_idx on public.attendance_logs (resident_id, event_time desc);

create or replace function public.attendance_logs_immutable()
returns trigger language plpgsql as $$
begin
  raise exception 'attendance_logs is append-only' using errcode = '42501';
end $$;

create trigger trg_attendance_logs_immutable before update or delete on public.attendance_logs
  for each row execute function public.attendance_logs_immutable();

create table public.resident_presence (
  resident_id        uuid primary key,
  organization_id    uuid not null references public.organizations (id) on delete cascade,
  hostel_id          uuid not null,
  status             public.presence_status not null default 'inside',
  last_event_type    public.attendance_event_type,
  last_event_at      timestamptz,
  last_event_id      uuid references public.attendance_logs (id) on delete set null,
  active_outpass_id  uuid references public.outpasses (id) on delete set null,
  expected_return_at timestamptz,
  updated_at         timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete cascade
);

create index resident_presence_branch_status_idx on public.resident_presence (organization_id, hostel_id, status);
create index resident_presence_overdue_idx on public.resident_presence (expected_return_at)
  where status = 'outside' and expected_return_at is not null;

create trigger trg_resident_presence_updated before update on public.resident_presence
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Leave return records, exceptions & corrections
-- ---------------------------------------------------------------------
create table public.leave_return_records (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  hostel_id        uuid not null,
  leave_request_id uuid not null references public.leave_requests (id) on delete restrict,
  outpass_id       uuid not null references public.outpasses (id) on delete restrict,
  resident_id      uuid not null,
  expected_return  timestamptz not null,
  actual_return    timestamptz not null default now(),
  was_late         boolean not null default false,
  late_minutes     integer not null default 0 check (late_minutes >= 0),
  recorded_by      uuid references auth.users (id) on delete set null,
  remarks          text,
  created_at       timestamptz not null default now(),
  unique (outpass_id),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict
);

create index leave_return_records_branch_idx on public.leave_return_records (organization_id, hostel_id, actual_return desc);

create table public.attendance_exceptions (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  hostel_id         uuid not null,
  resident_id       uuid not null,
  leave_request_id  uuid references public.leave_requests (id) on delete set null,
  outpass_id        uuid references public.outpasses (id) on delete set null,
  attendance_log_id uuid references public.attendance_logs (id) on delete set null,
  exception_type    public.attendance_exception_type not null,
  severity          public.exception_severity not null default 'warning',
  status            public.exception_status not null default 'open',
  detected_at       timestamptz not null default now(),
  details           text,
  resolved_by       uuid references auth.users (id) on delete set null,
  resolved_at       timestamptz,
  resolution_notes  text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict
);

create index attendance_exceptions_branch_status_idx on public.attendance_exceptions (organization_id, hostel_id, status, detected_at desc);
create unique index attendance_exceptions_one_overdue_per_outpass
  on public.attendance_exceptions (outpass_id, exception_type)
  where outpass_id is not null and exception_type = 'overdue_return';

create trigger trg_attendance_exceptions_updated before update on public.attendance_exceptions
  for each row execute function public.set_updated_at();

create table public.attendance_corrections (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  hostel_id         uuid not null,
  resident_id       uuid not null,
  attendance_log_id uuid references public.attendance_logs (id) on delete set null,
  previous_status   public.presence_status not null,
  new_status        public.presence_status not null,
  corrected_time    timestamptz not null default now(),
  reason            text not null check (length(trim(reason)) between 3 and 500),
  corrected_by      uuid not null references auth.users (id) on delete restrict,
  created_at        timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict
);

create index attendance_corrections_branch_idx on public.attendance_corrections (organization_id, hostel_id, created_at desc);

-- ---------------------------------------------------------------------
-- Keep resident_presence & resident_qr_codes synced with residents
-- ---------------------------------------------------------------------
create or replace function public._init_resident_attendance_state()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  insert into public.resident_presence (resident_id, organization_id, hostel_id, status)
  values (new.id, new.organization_id, new.hostel_id, 'inside')
  on conflict (resident_id) do nothing;

  insert into public.resident_qr_codes (organization_id, resident_id, token, is_active)
  values (new.organization_id, new.id, 'HHRES-' || encode(gen_random_bytes(16), 'hex'), true)
  on conflict do nothing;

  return new;
end $$;

create trigger trg_resident_attendance_init after insert on public.residents
  for each row execute function public._init_resident_attendance_state();

create or replace function public._sync_resident_presence_hostel()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.hostel_id is distinct from old.hostel_id then
    update public.resident_presence
       set hostel_id = new.hostel_id
     where resident_id = new.id;
  end if;
  return new;
end $$;

create trigger trg_resident_presence_hostel after update of hostel_id on public.residents
  for each row execute function public._sync_resident_presence_hostel();

-- Backfill existing residents created in Phases 2-4
insert into public.resident_presence (resident_id, organization_id, hostel_id, status)
select r.id, r.organization_id, r.hostel_id, 'inside'
from public.residents r
on conflict (resident_id) do nothing;

insert into public.resident_qr_codes (organization_id, resident_id, token, is_active)
select r.organization_id, r.id, 'HHRES-' || encode(gen_random_bytes(16), 'hex'), true
from public.residents r
where not exists (select 1 from public.resident_qr_codes q where q.resident_id = r.id and q.is_active);

-- ---------------------------------------------------------------------
-- Audit triggers
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'entry_exit_devices', 'resident_qr_codes', 'leave_requests',
    'outpasses', 'attendance_exceptions', 'attendance_corrections'
  ] loop
    execute format(
      'create trigger trg_audit_%1$s after insert or update or delete on public.%1$I
         for each row execute function public.audit_row_change()', t);
  end loop;
end $$;
