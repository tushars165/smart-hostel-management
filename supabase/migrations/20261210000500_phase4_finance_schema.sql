-- =====================================================================
-- HostelHub · Phase 4 · Rent, invoices, payments, deposits, defaulters
--
-- Money is numeric(12,2). Invoices and payments are never deleted:
-- invoices are cancelled, payments are voided, and money going back to a
-- resident is a refund row. Totals on invoices are maintained by the
-- database from their items and payment allocations.
--
-- No tax rate or price is hardcoded: tax rates, charge amounts and late
-- fee rules are configured per organization.
-- =====================================================================

create type public.invoice_status as enum ('draft', 'issued', 'partially_paid', 'paid', 'overdue', 'cancelled');
create type public.invoice_kind as enum ('monthly', 'one_time');
create type public.fee_kind as enum ('rent', 'electricity', 'water', 'food', 'laundry', 'maintenance', 'misc', 'late_fee', 'discount');
create type public.payment_method as enum ('cash', 'upi', 'bank_transfer', 'card', 'cheque', 'razorpay', 'deposit_adjustment');
create type public.payment_purpose as enum ('invoice', 'deposit');
create type public.payment_status as enum ('completed', 'voided');
create type public.deposit_status as enum ('pending', 'held', 'settled');
create type public.late_fee_type as enum ('none', 'fixed', 'percent');
create type public.escalation_level as enum ('none', 'accountant', 'admin');

-- ---------------------------------------------------------------------
-- Configuration
-- ---------------------------------------------------------------------
create table public.billing_settings (
  organization_id     uuid primary key references public.organizations (id) on delete cascade,
  invoice_day         integer not null default 1 check (invoice_day between 1 and 28),
  due_in_days         integer not null default 5 check (due_in_days between 0 and 60),
  late_fee_type       public.late_fee_type not null default 'none',
  late_fee_value      numeric(12,2) not null default 0 check (late_fee_value >= 0),
  late_fee_grace_days integer not null default 0 check (late_fee_grace_days between 0 and 60),
  late_fee_max        numeric(12,2) check (late_fee_max is null or late_fee_max >= 0),
  prorate_first_month boolean not null default true,
  auto_generate       boolean not null default false,
  receipt_prefix      text not null default 'RCPT' check (receipt_prefix ~ '^[A-Z0-9-]{1,10}$'),
  updated_at          timestamptz not null default now(),
  check (late_fee_type <> 'percent' or late_fee_value <= 100)
);
create trigger trg_billing_settings_updated before update on public.billing_settings
  for each row execute function public.set_updated_at();

create table public.tax_rates (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name            text not null check (length(trim(name)) between 1 and 60),
  rate_percent    numeric(5,2) not null check (rate_percent between 0 and 100),
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  unique (organization_id, name),
  unique (organization_id, id)
);

create table public.fee_categories (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind            public.fee_kind not null,
  name            text not null check (length(trim(name)) between 1 and 60),
  default_amount  numeric(12,2) check (default_amount is null or default_amount >= 0),
  tax_rate_id     uuid,
  is_system       boolean not null default false,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  unique (organization_id, name),
  unique (organization_id, id),
  foreign key (organization_id, tax_rate_id) references public.tax_rates (organization_id, id) on delete restrict
);

-- Recurring monthly charges for a branch (food, laundry, maintenance…),
-- optionally only for one room type. Rent itself comes from the bed
-- allocation.
create table public.rent_structures (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hostel_id       uuid not null,
  fee_category_id uuid not null,
  room_type_id    uuid references public.room_types (id) on delete cascade,
  amount          numeric(12,2) not null check (amount >= 0),
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete cascade,
  foreign key (organization_id, fee_category_id) references public.fee_categories (organization_id, id) on delete restrict
);
create index rent_structures_hostel_idx on public.rent_structures (hostel_id) where is_active;
create trigger trg_rent_structures_updated before update on public.rent_structures
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Invoices
-- ---------------------------------------------------------------------
create table public.invoices (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null,
  hostel_id         uuid not null,
  resident_id       uuid not null,
  allocation_id     uuid references public.bed_allocations (id) on delete restrict,
  invoice_number    text not null,
  kind              public.invoice_kind not null default 'one_time',
  status            public.invoice_status not null default 'draft',
  period_start      date,
  period_end        date,
  issue_date        date,
  due_date          date not null,
  subtotal          numeric(12,2) not null default 0,
  discount_total    numeric(12,2) not null default 0,
  tax_total         numeric(12,2) not null default 0,
  late_fee_total    numeric(12,2) not null default 0,
  total             numeric(12,2) not null default 0,
  amount_paid       numeric(12,2) not null default 0,
  balance           numeric(12,2) generated always as (total - amount_paid) stored,
  notes             text,
  last_reminder_at  timestamptz,
  reminder_count    integer not null default 0,
  escalation        public.escalation_level not null default 'none',
  cancelled_reason  text,
  cancelled_at      timestamptz,
  cancelled_by      uuid references auth.users (id) on delete set null,
  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (organization_id, invoice_number),
  unique (organization_id, id),
  check (period_end is null or period_start is null or period_end >= period_start),
  check (kind <> 'monthly' or period_start is not null),
  check (total >= 0 and amount_paid >= 0),
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict,
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict
);
-- One monthly invoice per resident per billing period.
create unique index invoices_one_monthly_per_period on public.invoices (resident_id, period_start)
  where kind = 'monthly' and status <> 'cancelled';
create index invoices_org_status_due_idx on public.invoices (organization_id, status, due_date);
create index invoices_hostel_idx on public.invoices (hostel_id, status);
create index invoices_resident_idx on public.invoices (resident_id, due_date desc);
create trigger trg_invoices_updated before update on public.invoices
  for each row execute function public.set_updated_at();

create table public.invoice_items (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  invoice_id       uuid not null,
  fee_category_id  uuid,
  kind             public.fee_kind not null,
  description      text not null check (length(trim(description)) between 1 and 200),
  quantity         numeric(10,2) not null default 1 check (quantity > 0),
  unit_price       numeric(12,2) not null check (unit_price >= 0),
  discount         numeric(12,2) not null default 0 check (discount >= 0),
  tax_rate_percent numeric(5,2) not null default 0 check (tax_rate_percent between 0 and 100),
  tax_name         text,
  tax_amount       numeric(12,2) not null default 0,
  amount           numeric(12,2) not null,
  sort_order       integer not null default 0,
  created_at       timestamptz not null default now(),
  check (discount <= round(quantity * unit_price, 2)),
  foreign key (organization_id, invoice_id) references public.invoices (organization_id, id) on delete cascade,
  foreign key (organization_id, fee_category_id) references public.fee_categories (organization_id, id) on delete restrict
);
create index invoice_items_invoice_idx on public.invoice_items (invoice_id);

create table public.late_fees (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  invoice_id      uuid not null,
  invoice_item_id uuid references public.invoice_items (id) on delete set null,
  amount          numeric(12,2) not null check (amount > 0),
  rule            jsonb not null default '{}'::jsonb,
  applied_on      date not null default current_date,
  is_automatic    boolean not null default true,
  waived_at       timestamptz,
  waived_by       uuid references auth.users (id) on delete set null,
  waived_reason   text,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, invoice_id) references public.invoices (organization_id, id) on delete restrict
);
-- The automatic late fee is applied once per invoice.
create unique index late_fees_one_auto_per_invoice on public.late_fees (invoice_id) where is_automatic;

create table public.invoice_reminders (
  id              bigint generated always as identity primary key,
  organization_id uuid not null,
  invoice_id      uuid not null,
  channel         text not null check (channel in ('call', 'sms', 'whatsapp', 'email', 'in_person', 'in_app')),
  note            text,
  sent_by         uuid references auth.users (id) on delete set null,
  sent_at         timestamptz not null default now(),
  foreign key (organization_id, invoice_id) references public.invoices (organization_id, id) on delete restrict
);
create index invoice_reminders_invoice_idx on public.invoice_reminders (invoice_id, sent_at desc);

-- ---------------------------------------------------------------------
-- Security deposits (one per stay; carried across transfers)
-- ---------------------------------------------------------------------
create table public.security_deposits (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null,
  hostel_id         uuid not null,
  resident_id       uuid not null,
  allocation_id     uuid references public.bed_allocations (id) on delete restrict,
  amount_required   numeric(12,2) not null check (amount_required >= 0),
  amount_collected  numeric(12,2) not null default 0 check (amount_collected >= 0),
  amount_deducted   numeric(12,2) not null default 0 check (amount_deducted >= 0),
  amount_adjusted   numeric(12,2) not null default 0 check (amount_adjusted >= 0),
  amount_refunded   numeric(12,2) not null default 0 check (amount_refunded >= 0),
  status            public.deposit_status not null default 'pending',
  deduction_notes   text,
  settled_at        timestamptz,
  settled_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (organization_id, id),
  check (amount_deducted + amount_adjusted + amount_refunded <= amount_collected),
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict,
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict
);
create unique index security_deposits_one_open on public.security_deposits (resident_id) where status <> 'settled';
create index security_deposits_org_status_idx on public.security_deposits (organization_id, status);
create trigger trg_security_deposits_updated before update on public.security_deposits
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Payments, allocations to invoices, refunds
-- ---------------------------------------------------------------------
create table public.payments (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null,
  hostel_id         uuid not null,
  resident_id       uuid not null,
  receipt_number    text not null,
  purpose           public.payment_purpose not null default 'invoice',
  deposit_id        uuid,
  amount            numeric(12,2) not null check (amount > 0),
  unallocated       numeric(12,2) not null default 0 check (unallocated >= 0),
  method            public.payment_method not null,
  reference         text,
  paid_on           date not null default current_date,
  notes             text,
  status            public.payment_status not null default 'completed',
  idempotency_key   text,
  void_reason       text,
  voided_at         timestamptz,
  voided_by         uuid references auth.users (id) on delete set null,
  received_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  unique (organization_id, receipt_number),
  unique (organization_id, id),
  check (unallocated <= amount),
  check ((purpose = 'deposit') = (deposit_id is not null)),
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict,
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict,
  foreign key (organization_id, deposit_id) references public.security_deposits (organization_id, id) on delete restrict
);
-- Duplicate protection: a retried submission (same key) and the same
-- UPI / bank / card reference recorded twice are both refused.
create unique index payments_idempotency on public.payments (organization_id, idempotency_key) where idempotency_key is not null;
create unique index payments_unique_reference on public.payments (organization_id, method, lower(reference))
  where reference is not null and status = 'completed' and method in ('upi', 'bank_transfer', 'card', 'cheque', 'razorpay');
create index payments_org_date_idx on public.payments (organization_id, paid_on desc);
create index payments_resident_idx on public.payments (resident_id, paid_on desc);
create index payments_hostel_idx on public.payments (hostel_id, paid_on desc);

create table public.payment_allocations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  payment_id      uuid not null,
  invoice_id      uuid not null,
  amount          numeric(12,2) not null check (amount > 0),
  created_at      timestamptz not null default now(),
  foreign key (organization_id, payment_id) references public.payments (organization_id, id) on delete restrict,
  foreign key (organization_id, invoice_id) references public.invoices (organization_id, id) on delete restrict
);
create index payment_allocations_invoice_idx on public.payment_allocations (invoice_id);
create index payment_allocations_payment_idx on public.payment_allocations (payment_id);

create table public.payment_refunds (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  resident_id     uuid not null,
  refund_number   text not null,
  payment_id      uuid,
  deposit_id      uuid,
  amount          numeric(12,2) not null check (amount > 0),
  method          public.payment_method not null check (method <> 'deposit_adjustment'),
  reference       text,
  refunded_on     date not null default current_date,
  reason          text not null check (length(trim(reason)) > 0),
  refunded_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (organization_id, refund_number),
  check (num_nonnulls(payment_id, deposit_id) = 1),
  foreign key (organization_id, resident_id) references public.residents (organization_id, id) on delete restrict,
  foreign key (organization_id, payment_id) references public.payments (organization_id, id) on delete restrict,
  foreign key (organization_id, deposit_id) references public.security_deposits (organization_id, id) on delete restrict
);
create index payment_refunds_resident_idx on public.payment_refunds (resident_id);

-- ---------------------------------------------------------------------
-- Expenses
-- ---------------------------------------------------------------------
create table public.expense_categories (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name            text not null check (length(trim(name)) between 1 and 60),
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  unique (organization_id, name),
  unique (organization_id, id)
);

create table public.expenses (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hostel_id       uuid,
  category_id     uuid not null,
  amount          numeric(12,2) not null check (amount > 0),
  spent_on        date not null default current_date,
  vendor          text,
  description     text not null check (length(trim(description)) between 1 and 300),
  payment_method  public.payment_method check (payment_method is null or payment_method <> 'deposit_adjustment'),
  reference       text,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (organization_id, category_id) references public.expense_categories (organization_id, id) on delete restrict,
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete restrict
);
create index expenses_org_date_idx on public.expenses (organization_id, spent_on desc);
create index expenses_hostel_idx on public.expenses (hostel_id, spent_on desc);
create trigger trg_expenses_updated before update on public.expenses
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Defaults for every organization (no amounts and no tax rates: those
-- are set by the organization).
-- ---------------------------------------------------------------------
create or replace function public._seed_finance_defaults(p_org uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  insert into public.billing_settings (organization_id) values (p_org) on conflict do nothing;
  insert into public.fee_categories (organization_id, kind, name, is_system) values
    (p_org, 'rent', 'Rent', true),
    (p_org, 'electricity', 'Electricity', true),
    (p_org, 'water', 'Water', true),
    (p_org, 'food', 'Food / mess', true),
    (p_org, 'laundry', 'Laundry', true),
    (p_org, 'maintenance', 'Maintenance', true),
    (p_org, 'misc', 'Miscellaneous', true),
    (p_org, 'late_fee', 'Late fee', true),
    (p_org, 'discount', 'Discount', true)
  on conflict (organization_id, name) do nothing;
  insert into public.expense_categories (organization_id, name) values
    (p_org, 'Food & groceries'), (p_org, 'Electricity'), (p_org, 'Water'), (p_org, 'Maintenance & repairs'),
    (p_org, 'Salaries'), (p_org, 'Rent & lease'), (p_org, 'Housekeeping'), (p_org, 'Internet'), (p_org, 'Other')
  on conflict (organization_id, name) do nothing;
end $$;

create or replace function public._org_finance_defaults()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._seed_finance_defaults(new.id);
  return new;
end $$;
create trigger trg_organizations_finance_defaults after insert on public.organizations
  for each row execute function public._org_finance_defaults();

select public._seed_finance_defaults(id) from public.organizations;

-- ---------------------------------------------------------------------
-- Audit
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['billing_settings', 'tax_rates', 'fee_categories', 'rent_structures', 'invoices', 'invoice_items',
                           'late_fees', 'security_deposits', 'payments', 'payment_allocations', 'payment_refunds',
                           'expense_categories', 'expenses']
  loop
    execute format(
      'create trigger trg_audit_%1$s after insert or update or delete on public.%1$I
         for each row execute function public.audit_row_change()', t);
  end loop;
end $$;
