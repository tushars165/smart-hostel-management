-- =====================================================================
-- HostelHub · Phase 8 · Notifications, Templates, Automations,
-- Delivery Logs, Documents & Razorpay Payment Orders
-- =====================================================================

create type public.notification_channel as enum ('in_app', 'email', 'sms', 'whatsapp');
create type public.notification_delivery_status as enum ('queued', 'sent', 'retrying', 'failed', 'cancelled');
create type public.notification_category as enum (
  'rent', 'leave', 'attendance', 'compliance', 'maintenance', 'kitchen', 'subscription', 'system'
);
create type public.payment_order_purpose as enum ('invoice', 'subscription');
create type public.payment_order_status as enum ('created', 'authorized', 'captured', 'failed', 'refunded');

-- ---------------------------------------------------------------------
-- In-app notifications (per user)
-- ---------------------------------------------------------------------
create table public.notifications (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid,
  user_id         uuid not null references auth.users (id) on delete cascade,
  resident_id     uuid,
  title           text not null check (length(trim(title)) between 2 and 200),
  body            text not null check (length(trim(body)) between 2 and 1000),
  category        public.notification_category not null default 'system',
  priority        public.announcement_priority not null default 'normal',
  action_url      text,
  entity_type     text,
  entity_id       uuid,
  read_at         timestamptz,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete cascade
);

create index notifications_user_unread_idx on public.notifications (user_id, created_at desc) where read_at is null;
create index notifications_org_created_idx on public.notifications (organization_id, created_at desc);

-- ---------------------------------------------------------------------
-- Notification templates (system defaults when organization_id is null)
-- ---------------------------------------------------------------------
create table public.notification_templates (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete cascade,
  event_key       text not null check (length(trim(event_key)) between 2 and 80),
  channel         public.notification_channel not null,
  subject         text,
  body_template   text not null check (length(trim(body_template)) between 2 and 2000),
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique nulls not distinct (organization_id, event_key, channel)
);

create trigger trg_notification_templates_updated before update on public.notification_templates
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Automation rules (timezone-aware per-organization event schedules)
-- ---------------------------------------------------------------------
create table public.automation_rules (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid,
  event_key       text not null check (length(trim(event_key)) between 2 and 80),
  name            text not null check (length(trim(name)) between 2 and 120),
  description     text,
  channels        public.notification_channel[] not null default array['in_app']::public.notification_channel[],
  is_enabled      boolean not null default true,
  timezone        text not null default 'Asia/Kolkata',
  send_hour       integer not null default 9 check (send_hour between 0 and 23),
  config          jsonb not null default '{}'::jsonb,
  last_run_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique nulls not distinct (organization_id, hostel_id, event_key),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete cascade
);

create index automation_rules_org_idx on public.automation_rules (organization_id, is_enabled);
create trigger trg_automation_rules_updated before update on public.automation_rules
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Notification delivery logs (idempotent + retry tracking)
-- ---------------------------------------------------------------------
create table public.notification_logs (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations (id) on delete cascade,
  notification_id     uuid references public.notifications (id) on delete set null,
  template_id         uuid references public.notification_templates (id) on delete set null,
  event_key           text not null,
  channel             public.notification_channel not null,
  recipient_user_id   uuid references auth.users (id) on delete set null,
  recipient_address   text,
  payload             jsonb not null default '{}'::jsonb,
  status              public.notification_delivery_status not null default 'queued',
  attempts            integer not null default 0 check (attempts >= 0),
  max_attempts        integer not null default 3 check (max_attempts >= 1),
  next_retry_at       timestamptz,
  last_error          text,
  idempotency_key     text not null unique,
  provider_message_id text,
  sent_at             timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index notification_logs_org_idx on public.notification_logs (organization_id, created_at desc);
create index notification_logs_retry_idx on public.notification_logs (status, next_retry_at)
  where status in ('queued', 'retrying');

create trigger trg_notification_logs_updated before update on public.notification_logs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Razorpay payment orders (for rent invoices & SaaS subscriptions)
-- ---------------------------------------------------------------------
create table public.payment_orders (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations (id) on delete cascade,
  purpose             public.payment_order_purpose not null,
  invoice_id          uuid references public.invoices (id) on delete restrict,
  resident_id         uuid references public.residents (id) on delete restrict,
  plan_id             uuid references public.plans (id) on delete restrict,
  billing_cycle       public.billing_cycle,
  amount              numeric(12,2) not null check (amount > 0),
  currency            text not null default 'INR',
  provider            text not null default 'razorpay',
  provider_order_id   text not null unique,
  provider_payment_id text unique,
  provider_signature  text,
  status              public.payment_order_status not null default 'created',
  webhook_payload     jsonb not null default '{}'::jsonb,
  created_by          uuid references auth.users (id) on delete set null,
  captured_at         timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index payment_orders_org_idx on public.payment_orders (organization_id, created_at desc);
create trigger trg_payment_orders_updated before update on public.payment_orders
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- General organization & branch documents (Section 4K)
-- ---------------------------------------------------------------------
create table public.documents (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  hostel_id       uuid,
  title           text not null check (length(trim(title)) between 2 and 160),
  category        text not null default 'general',
  storage_path    text not null unique,
  file_name       text,
  mime_type       text,
  size_bytes      bigint,
  uploaded_by     uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, hostel_id) references public.hostels (organization_id, id) on delete cascade
);

create index documents_org_idx on public.documents (organization_id, hostel_id, created_at desc);

-- ---------------------------------------------------------------------
-- Seed default notification templates
-- ---------------------------------------------------------------------
insert into public.notification_templates (organization_id, event_key, channel, subject, body_template) values
  (null, 'rent_due_5d',           'in_app', 'Rent due in 5 days',           'Invoice {{invoice_number}} for {{amount}} is due on {{due_date}}.'),
  (null, 'rent_due_today',        'in_app', 'Rent due today',               'Invoice {{invoice_number}} for {{amount}} is due today ({{due_date}}).'),
  (null, 'rent_overdue_1d',       'in_app', 'Rent overdue',                 'Invoice {{invoice_number}} ({{amount}}) is now overdue since {{due_date}}.'),
  (null, 'rent_overdue_7d',       'in_app', '7 days overdue escalation',    'Invoice {{invoice_number}} for {{resident_name}} is 7 days overdue.'),
  (null, 'rent_overdue_15d',      'in_app', '15 days overdue escalation',   'Invoice {{invoice_number}} for {{resident_name}} is 15 days overdue.'),
  (null, 'leave_pending_guardian','in_app', 'Leave approval needed',        '{{resident_name}} submitted leave {{request_number}} to {{destination}}.'),
  (null, 'leave_pending_warden',  'in_app', 'Warden leave approval needed', '{{resident_name}} leave {{request_number}} was approved by guardian.'),
  (null, 'leave_approved',        'in_app', 'Leave approved',               'Your leave {{request_number}} is approved. Outpass {{outpass_code}} is ready.'),
  (null, 'leave_rejected',        'in_app', 'Leave rejected',               'Leave {{request_number}} was rejected.'),
  (null, 'leave_late_return',     'in_app', 'Late return alert',            '{{resident_name}} returned late on outpass {{outpass_code}}.'),
  (null, 'violation_reported',    'in_app', 'Rule violation reported',      'Violation {{violation_number}} reported for {{resident_name}}: {{title}}.'),
  (null, 'warning_issued',        'in_app', 'Disciplinary warning issued',  'Action {{action_number}} issued for {{resident_name}}.'),
  (null, 'fine_issued',           'in_app', 'Disciplinary fine issued',     'Fine {{action_number}} of {{fine_amount}} issued for {{resident_name}}.'),
  (null, 'repeat_violation',      'in_app', 'Repeat violation escalated',   '{{resident_name}} has {{repeat_count}} violations and was auto-escalated.'),
  (null, 'agreement_expiring',    'in_app', 'Agreement expiring soon',      'Agreement {{agreement_number}} for {{resident_name}} expires on {{end_date}}.'),
  (null, 'document_expiring',     'in_app', 'Document expiring soon',       'Document {{title}} for {{resident_name}} expires on {{expires_on}}.'),
  (null, 'maintenance_overdue',   'in_app', 'Maintenance ticket overdue',   'Ticket {{request_number}} ({{title}}) has been open for over 48 hours.'),
  (null, 'inventory_low',         'in_app', 'Low kitchen inventory',        '{{item_name}} is low ({{current_qty}} {{unit}} remaining).'),
  (null, 'emergency_announcement','in_app', 'Emergency announcement',       '{{title}}: {{body}}');

-- Audit triggers
do $$
declare t text;
begin
  foreach t in array array['notification_templates', 'automation_rules', 'payment_orders', 'documents'] loop
    execute format(
      'create trigger trg_audit_%1$s after insert or update or delete on public.%1$I
         for each row execute function public.audit_row_change()', t);
  end loop;
end $$;
