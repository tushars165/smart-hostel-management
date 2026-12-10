-- =====================================================================
-- HostelHub · Phase 6 · Hostel Rules, Violations, Discipline & Announcements
-- =====================================================================

create type public.rule_category as enum (
  'entry_exit', 'curfew', 'visitors', 'smoking', 'alcohol', 'noise',
  'cleanliness', 'kitchen', 'food_timings', 'room_maintenance', 'guest_policy', 'other'
);
create type public.violation_severity as enum ('minor', 'moderate', 'major', 'critical');
create type public.violation_status as enum (
  'reported', 'under_review', 'action_taken', 'appealed', 'dismissed', 'resolved'
);
create type public.disciplinary_action_type as enum (
  'verbal_warning', 'written_warning', 'fine', 'community_service',
  'curfew_restriction', 'parent_meeting', 'suspension', 'expulsion', 'other'
);
create type public.disciplinary_status as enum (
  'active', 'appealed', 'upheld', 'overturned', 'completed', 'waived'
);
create type public.fine_billing_status as enum ('none', 'pending', 'billed', 'paid', 'waived');
create type public.announcement_category as enum (
  'general', 'maintenance', 'mess', 'compliance', 'emergency', 'event'
);
create type public.announcement_priority as enum ('normal', 'important', 'emergency');
create type public.announcement_audience as enum ('all', 'residents', 'guardians', 'staff');

-- ---------------------------------------------------------------------
-- Hostel Rules (organization-wide when hostel_id is null, or branch-specific)
-- ---------------------------------------------------------------------
create table public.hostel_rules (
  id                      uuid primary key default gen_random_uuid(),
  organization_id         uuid not null references public.organizations (id) on delete cascade,
  hostel_id               uuid,
  category                public.rule_category not null default 'other',
  title                   text not null check (length(trim(title)) between 3 and 160),
  description             text not null check (length(trim(description)) between 5 and 2000),
  severity                public.violation_severity not null default 'minor',
  default_fine_amount     numeric(12,2) not null default 0 check (default_fine_amount >= 0),
  requires_acknowledgement boolean not null default true,
  effective_from          date not null default current_date,
  effective_until         date,
  is_active               boolean not null default true,
  created_by              uuid references auth.users (id) on delete set null,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  check (effective_until is null or effective_until >= effective_from),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete cascade
);

create index hostel_rules_org_idx on public.hostel_rules (organization_id, is_active, effective_from);
create index hostel_rules_branch_idx on public.hostel_rules (hostel_id) where hostel_id is not null;

create trigger trg_hostel_rules_updated before update on public.hostel_rules
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Digital Rule Acknowledgements by Residents
-- ---------------------------------------------------------------------
create table public.rule_acknowledgements (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid not null,
  rule_id         uuid not null references public.hostel_rules (id) on delete cascade,
  resident_id     uuid not null,
  acknowledged_by uuid not null references auth.users (id) on delete restrict,
  acknowledged_at timestamptz not null default now(),
  unique (rule_id, resident_id),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete cascade
);

create index rule_ack_resident_idx on public.rule_acknowledgements (resident_id, acknowledged_at desc);

-- ---------------------------------------------------------------------
-- Rule Violations
-- ---------------------------------------------------------------------
create table public.rule_violations (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid not null references public.organizations (id) on delete cascade,
  hostel_id              uuid not null,
  resident_id            uuid not null,
  rule_id                uuid references public.hostel_rules (id) on delete set null,
  violation_number       text not null,
  title                  text not null check (length(trim(title)) between 3 and 160),
  description            text not null check (length(trim(description)) between 3 and 2000),
  severity               public.violation_severity not null default 'minor',
  status                 public.violation_status not null default 'reported',
  occurred_at            timestamptz not null default now(),
  reported_by            uuid references auth.users (id) on delete set null,
  is_repeat_offense      boolean not null default false,
  repeat_count           integer not null default 1 check (repeat_count >= 1),
  guardian_alerted_at    timestamptz,
  escalated_to_warden_at timestamptz,
  escalated_by           uuid references auth.users (id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (organization_id, violation_number),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict
);

create index rule_violations_branch_status_idx on public.rule_violations (organization_id, hostel_id, status, occurred_at desc);
create index rule_violations_resident_idx on public.rule_violations (resident_id, occurred_at desc);

create or replace function public._violation_assign_number()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.violation_number is null or trim(new.violation_number) = '' then
    new.violation_number := 'VIO-' || lpad(public._next_number(new.organization_id, 'violation')::text, 5, '0');
  end if;
  return new;
end $$;

create trigger trg_violation_number before insert on public.rule_violations
  for each row execute function public._violation_assign_number();
create trigger trg_rule_violations_updated before update on public.rule_violations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Violation Evidence (stored in private resident-documents bucket)
-- ---------------------------------------------------------------------
create table public.violation_evidence (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid not null,
  violation_id    uuid not null references public.rule_violations (id) on delete cascade,
  resident_id     uuid not null,
  storage_path    text not null unique,
  file_name       text,
  mime_type       text,
  size_bytes      bigint,
  caption         text,
  uploaded_by     uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict
);

create index violation_evidence_vio_idx on public.violation_evidence (violation_id, created_at);

-- ---------------------------------------------------------------------
-- Disciplinary Actions, Fines & Appeals
-- ---------------------------------------------------------------------
create table public.disciplinary_actions (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references public.organizations (id) on delete cascade,
  hostel_id             uuid not null,
  violation_id          uuid not null references public.rule_violations (id) on delete restrict,
  resident_id           uuid not null,
  action_number         text not null,
  action_type           public.disciplinary_action_type not null,
  fine_amount           numeric(12,2) not null default 0 check (fine_amount >= 0),
  fine_status           public.fine_billing_status not null default 'none',
  invoice_id            uuid references public.invoices (id) on delete set null,
  summary               text not null check (length(trim(summary)) between 3 and 1000),
  effective_from        date not null default current_date,
  effective_until       date,
  status                public.disciplinary_status not null default 'active',
  appeal_notes          text,
  appealed_at           timestamptz,
  appeal_decided_by     uuid references auth.users (id) on delete set null,
  appeal_decided_at     timestamptz,
  appeal_decision_notes text,
  issued_by             uuid not null references auth.users (id) on delete restrict,
  issued_at             timestamptz not null default now(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (organization_id, action_number),
  check (effective_until is null or effective_until >= effective_from),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict
);

create index disciplinary_actions_branch_status_idx on public.disciplinary_actions (organization_id, hostel_id, status, issued_at desc);
create index disciplinary_actions_resident_idx on public.disciplinary_actions (resident_id, issued_at desc);

create or replace function public._discipline_assign_number()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.action_number is null or trim(new.action_number) = '' then
    new.action_number := 'ACT-' || lpad(public._next_number(new.organization_id, 'discipline')::text, 5, '0');
  end if;
  return new;
end $$;

create trigger trg_discipline_number before insert on public.disciplinary_actions
  for each row execute function public._discipline_assign_number();
create trigger trg_disciplinary_actions_updated before update on public.disciplinary_actions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Immutable Violation History
-- ---------------------------------------------------------------------
create table public.violation_history (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid not null,
  violation_id    uuid not null references public.rule_violations (id) on delete cascade,
  from_status     public.violation_status,
  to_status       public.violation_status not null,
  event_summary   text not null,
  actor_id        uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict
);

create index violation_history_vio_idx on public.violation_history (violation_id, created_at);

create or replace function public.violation_history_immutable()
returns trigger language plpgsql as $$
begin
  raise exception 'violation_history is append-only' using errcode = '42501';
end $$;

create trigger trg_violation_history_immutable before update or delete on public.violation_history
  for each row execute function public.violation_history_immutable();

-- ---------------------------------------------------------------------
-- Announcements (org-wide or branch-specific, targeted by audience)
-- ---------------------------------------------------------------------
create table public.announcements (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid,
  title           text not null check (length(trim(title)) between 3 and 160),
  body            text not null check (length(trim(body)) between 3 and 4000),
  category        public.announcement_category not null default 'general',
  priority        public.announcement_priority not null default 'normal',
  target_audience public.announcement_audience not null default 'all',
  is_pinned       boolean not null default false,
  is_published    boolean not null default true,
  published_at    timestamptz not null default now(),
  expires_at      timestamptz,
  published_by    uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (expires_at is null or expires_at > published_at),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete cascade
);

create index announcements_org_pub_idx on public.announcements (organization_id, is_published, is_pinned desc, published_at desc);

create trigger trg_announcements_updated before update on public.announcements
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Audit triggers
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'hostel_rules', 'rule_violations', 'violation_evidence',
    'disciplinary_actions', 'announcements'
  ] loop
    execute format(
      'create trigger trg_audit_%1$s after insert or update or delete on public.%1$I
         for each row execute function public.audit_row_change()', t);
  end loop;
end $$;
