-- =====================================================================
-- HostelHub · Phase 3 · Residents, guardians, documents, agreements
--
-- Extends the minimal `residents` table from Phase 2 and adds guardians
-- (one guardian can be linked to many residents), emergency contacts,
-- private documents, rental agreements, and two append-only histories:
-- status changes and transfers.
--
-- Identity numbers are stored masked (last 4 characters only). The full
-- number lives only on the uploaded ID document in private storage.
-- =====================================================================

create type public.id_document_type as enum ('aadhaar', 'passport', 'driving_licence', 'voter_id', 'pan', 'other');
create type public.occupation_type as enum ('student', 'working', 'other');
create type public.verification_status as enum ('unverified', 'verified', 'rejected');
create type public.resident_document_type as enum (
  'id_proof', 'address_proof', 'photo', 'institution_id', 'agreement', 'police_verification', 'medical', 'other');
create type public.agreement_status as enum ('draft', 'active', 'ended', 'cancelled');

-- ---------------------------------------------------------------------
-- Per-organization counters (resident codes, agreement numbers, and
-- invoice numbers in Phase 4). Internal: no client access.
-- ---------------------------------------------------------------------
create table public.org_counters (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  key             text not null,
  value           bigint not null default 0,
  primary key (organization_id, key)
);
alter table public.org_counters enable row level security;

create or replace function public._next_number(p_org uuid, p_key text)
returns bigint language sql security definer set search_path = public, extensions as $$
  insert into public.org_counters (organization_id, key, value) values (p_org, p_key, 1)
  on conflict (organization_id, key) do update set value = public.org_counters.value + 1
  returning value;
$$;

-- ---------------------------------------------------------------------
-- Residents: full profile
-- ---------------------------------------------------------------------
alter table public.residents
  add column resident_code          text,
  add column photo_path             text,
  add column date_of_birth          date check (date_of_birth is null or date_of_birth >= '1900-01-01'),
  add column address_line           text,
  add column city                   text,
  add column state                  text,
  add column pin_code               text check (pin_code is null or pin_code ~ '^[0-9]{6}$'),
  add column id_type                public.id_document_type,
  add column id_number_masked       text check (id_number_masked is null or id_number_masked ~ '^X*[A-Za-z0-9]{0,4}$'),
  add column occupation             public.occupation_type,
  add column institution_name       text,
  add column course_or_designation  text,
  add column blood_group            text check (blood_group is null or blood_group in ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  add column medical_notes          text,
  add column joined_on              date not null default current_date,
  add column left_on                date;

create or replace function public._resident_assign_code()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.resident_code is null then
    new.resident_code := 'RES-' || lpad(public._next_number(new.organization_id, 'resident')::text, 5, '0');
  end if;
  return new;
end $$;
create trigger trg_residents_code before insert on public.residents
  for each row execute function public._resident_assign_code();

-- Backfill residents created in Phase 2.
update public.residents r set resident_code = 'RES-' || lpad(public._next_number(r.organization_id, 'resident')::text, 5, '0')
where resident_code is null;
alter table public.residents alter column resident_code set not null;
alter table public.residents add constraint residents_org_code_key unique (organization_id, resident_code);
create index residents_user_idx on public.residents (user_id) where user_id is not null;

-- ---------------------------------------------------------------------
-- Guardians (organization-level people) and their links to residents
-- ---------------------------------------------------------------------
create table public.guardians (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations (id) on delete cascade,
  user_id              uuid references auth.users (id) on delete set null,
  full_name            text not null check (length(trim(full_name)) between 2 and 120),
  phone                text not null check (length(trim(phone)) between 6 and 20),
  email                text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  address              text,
  occupation           text,
  verification_status  public.verification_status not null default 'unverified',
  verification_method  text,
  verification_note    text,
  verified_at          timestamptz,
  verified_by          uuid references auth.users (id) on delete set null,
  created_by           uuid default auth.uid() references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, phone)
);
create index guardians_user_idx on public.guardians (user_id) where user_id is not null;
create trigger trg_guardians_updated before update on public.guardians
  for each row execute function public.set_updated_at();

-- A guardian's permissions on a resident. can_approve_leave only takes
-- effect while the guardian is verified (see is_linked_guardian()).
create table public.resident_guardians (
  organization_id   uuid not null,
  resident_id       uuid not null,
  guardian_id       uuid not null,
  relationship      text not null check (length(trim(relationship)) between 2 and 40),
  is_primary        boolean not null default false,
  can_approve_leave boolean not null default true,
  receives_alerts   boolean not null default true,
  created_at        timestamptz not null default now(),
  primary key (resident_id, guardian_id),
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete cascade,
  foreign key (organization_id, guardian_id) references public.guardians (organization_id, id) on delete cascade
);
create index resident_guardians_guardian_idx on public.resident_guardians (guardian_id);
create unique index resident_guardians_one_primary on public.resident_guardians (resident_id) where is_primary;

create table public.resident_emergency_contacts (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  resident_id     uuid not null,
  name            text not null check (length(trim(name)) between 2 and 120),
  relationship    text,
  phone           text not null check (length(trim(phone)) between 6 and 20),
  alt_phone       text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete cascade
);
create index resident_emergency_contacts_resident_idx on public.resident_emergency_contacts (resident_id);
create trigger trg_resident_emergency_updated before update on public.resident_emergency_contacts
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Documents (files in the private "resident-documents" bucket)
-- ---------------------------------------------------------------------
create table public.resident_documents (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  resident_id     uuid not null,
  doc_type        public.resident_document_type not null,
  title           text not null check (length(trim(title)) between 1 and 120),
  storage_path    text not null unique,
  file_name       text,
  mime_type       text,
  size_bytes      integer check (size_bytes is null or size_bytes between 1 and 10485760),
  expires_on      date,
  verified_at     timestamptz,
  verified_by     uuid references auth.users (id) on delete set null,
  uploaded_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete cascade
);
create index resident_documents_resident_idx on public.resident_documents (resident_id);
create index resident_documents_expiry_idx on public.resident_documents (organization_id, expires_on) where expires_on is not null;

-- ---------------------------------------------------------------------
-- Agreements
-- ---------------------------------------------------------------------
create table public.resident_agreements (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null,
  resident_id         uuid not null,
  hostel_id           uuid not null,
  allocation_id       uuid references public.bed_allocations (id) on delete restrict,
  agreement_number    text,
  status              public.agreement_status not null default 'draft',
  start_date          date not null,
  end_date            date,
  monthly_rent        numeric(12,2) not null check (monthly_rent >= 0),
  security_deposit    numeric(12,2) not null default 0 check (security_deposit >= 0),
  notice_period_days  integer not null default 30 check (notice_period_days between 0 and 365),
  lock_in_months      integer not null default 0 check (lock_in_months between 0 and 60),
  terms               text not null default '',
  signed_on           date,
  document_id         uuid references public.resident_documents (id) on delete set null,
  created_by          uuid default auth.uid() references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (end_date is null or end_date >= start_date),
  check (status <> 'active' or signed_on is not null),
  unique (organization_id, agreement_number),
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict,
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict
);
create unique index resident_agreements_one_active on public.resident_agreements (resident_id) where status = 'active';
create index resident_agreements_org_status_idx on public.resident_agreements (organization_id, status, end_date);
create trigger trg_resident_agreements_updated before update on public.resident_agreements
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Append-only histories
-- ---------------------------------------------------------------------
create table public.resident_status_history (
  id              bigint generated always as identity primary key,
  organization_id uuid not null,
  resident_id     uuid not null,
  from_status     public.resident_status,
  to_status       public.resident_status not null,
  reason          text,
  changed_by      uuid,
  changed_at      timestamptz not null default now(),
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete cascade
);
create index resident_status_history_resident_idx on public.resident_status_history (resident_id, changed_at desc);

create table public.resident_transfers (
  id                 bigint generated always as identity primary key,
  organization_id    uuid not null,
  resident_id        uuid not null,
  from_allocation_id uuid not null references public.bed_allocations (id) on delete restrict,
  to_allocation_id   uuid not null references public.bed_allocations (id) on delete restrict,
  from_hostel_id     uuid not null,
  to_hostel_id       uuid not null,
  transfer_date      date not null,
  reason             text,
  transferred_by     uuid,
  created_at         timestamptz not null default now(),
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict
);
create index resident_transfers_resident_idx on public.resident_transfers (resident_id, transfer_date desc);

create or replace function public._history_immutable()
returns trigger language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end $$;
create trigger trg_resident_status_history_immutable before update or delete on public.resident_status_history
  for each row execute function public._history_immutable();
create trigger trg_resident_transfers_immutable before update or delete on public.resident_transfers
  for each row execute function public._history_immutable();

-- Portal invitations remember which resident / guardian they unlock.
alter table public.organization_invitations
  add column resident_id uuid,
  add column guardian_id uuid,
  add constraint organization_invitations_resident_fkey foreign key (organization_id, resident_id)
    references public.residents (organization_id, id) on delete cascade,
  add constraint organization_invitations_guardian_fkey foreign key (organization_id, guardian_id)
    references public.guardians (organization_id, id) on delete cascade;

-- ---------------------------------------------------------------------
-- Audit
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['guardians', 'resident_guardians', 'resident_emergency_contacts', 'resident_documents', 'resident_agreements']
  loop
    execute format(
      'create trigger trg_audit_%1$s after insert or update or delete on public.%1$I
         for each row execute function public.audit_row_change()', t);
  end loop;
end $$;
