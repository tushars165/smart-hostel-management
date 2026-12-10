-- =====================================================================
-- HostelHub · Phase 8 · Notifications, Automation Engine, Reports,
-- Global Search & Razorpay Order / Webhook Verification
-- =====================================================================

-- ---------------------------------------------------------------------
-- Internal helper: enqueue in-app + external channel delivery logs
-- ---------------------------------------------------------------------
create or replace function public._enqueue_notification(
  p_org             uuid,
  p_hostel          uuid,
  p_user_id         uuid,
  p_resident_id     uuid,
  p_event_key       text,
  p_title           text,
  p_body            text,
  p_category        public.notification_category,
  p_priority        public.announcement_priority,
  p_action_url      text,
  p_entity_type     text,
  p_entity_id       uuid,
  p_idempotency_key text
) returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_notif_id   uuid := null;
  v_channels   public.notification_channel[];
  v_ch         public.notification_channel;
  v_email      text;
  v_phone      text;
  v_addr       text;
  v_tpl_id     uuid;
  v_ch_key     text;
  v_enabled    boolean;
begin
  select channels, is_enabled into v_channels, v_enabled
  from public.automation_rules
  where organization_id = p_org and event_key = p_event_key
    and (hostel_id is null or hostel_id = p_hostel)
  order by hostel_id nulls last
  limit 1;

  if v_enabled is false then
    return null;
  end if;

  if v_channels is null or array_length(v_channels, 1) is null then
    v_channels := array['in_app']::public.notification_channel[];
  end if;

  if p_user_id is not null and 'in_app'::public.notification_channel = any (v_channels) then
    -- Idempotent check via notification_logs before inserting visible in-app row
    if not exists (
      select 1 from public.notification_logs where idempotency_key = p_idempotency_key || ':in_app'
    ) then
      insert into public.notifications (
        organization_id, hostel_id, user_id, resident_id, title, body,
        category, priority, action_url, entity_type, entity_id
      ) values (
        p_org, p_hostel, p_user_id, p_resident_id, left(p_title, 200), left(p_body, 1000),
        p_category, p_priority, p_action_url, p_entity_type, p_entity_id
      )
      returning id into v_notif_id;
    end if;
  end if;

  if p_user_id is not null then
    select email, phone into v_email, v_phone from public.profiles where id = p_user_id;
  elsif p_resident_id is not null then
    select email, phone into v_email, v_phone from public.residents where id = p_resident_id;
  end if;

  foreach v_ch in array v_channels loop
    v_ch_key := p_idempotency_key || ':' || v_ch::text;
    v_addr := case when v_ch = 'email' then v_email when v_ch in ('sms', 'whatsapp') then v_phone else p_user_id::text end;

    select id into v_tpl_id from public.notification_templates
    where event_key = p_event_key and channel = v_ch and is_active
      and (organization_id = p_org or organization_id is null)
    order by organization_id nulls last
    limit 1;

    insert into public.notification_logs (
      organization_id, notification_id, template_id, event_key, channel,
      recipient_user_id, recipient_address, payload, status, attempts,
      idempotency_key, sent_at
    ) values (
      p_org,
      case when v_ch = 'in_app' then v_notif_id else null end,
      v_tpl_id,
      p_event_key,
      v_ch,
      p_user_id,
      v_addr,
      jsonb_build_object('title', p_title, 'body', p_body, 'action_url', p_action_url, 'entity_type', p_entity_type, 'entity_id', p_entity_id),
      case when v_ch = 'in_app' then 'sent'::public.notification_delivery_status else 'queued'::public.notification_delivery_status end,
      case when v_ch = 'in_app' then 1 else 0 end,
      v_ch_key,
      case when v_ch = 'in_app' then now() else null end
    )
    on conflict (idempotency_key) do nothing;
  end loop;

  return v_notif_id;
end $$;

-- ---------------------------------------------------------------------
-- Seed default automation rules for an organization
-- ---------------------------------------------------------------------
create or replace function public.seed_org_automation_rules(p_org uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  insert into public.automation_rules (organization_id, event_key, name, description, channels, is_enabled)
  values
    (p_org, 'rent_due_5d',            'Rent due reminder (5 days before)', 'Remind residents 5 days before invoice due date', array['in_app','email']::public.notification_channel[], true),
    (p_org, 'rent_due_today',         'Rent due today reminder',           'Remind residents on the invoice due date', array['in_app','email']::public.notification_channel[], true),
    (p_org, 'rent_overdue_1d',        'Rent overdue (1 day)',              'Notify resident when invoice passes due date', array['in_app','email']::public.notification_channel[], true),
    (p_org, 'rent_overdue_7d',        'Rent overdue escalation (7 days)',  'Escalate overdue invoice to accountant & guardian', array['in_app','email']::public.notification_channel[], true),
    (p_org, 'rent_overdue_15d',       'Rent overdue escalation (15 days)', 'Escalate overdue invoice to admin & guardian', array['in_app','email']::public.notification_channel[], true),
    (p_org, 'leave_pending_guardian', 'Leave approval needed (guardian)',  'Notify verified guardian when leave is submitted', array['in_app','email']::public.notification_channel[], true),
    (p_org, 'leave_pending_warden',   'Leave approval needed (warden)',    'Notify branch wardens after guardian approval', array['in_app']::public.notification_channel[], true),
    (p_org, 'leave_approved',         'Leave approved & outpass ready',    'Notify resident when outpass is issued', array['in_app']::public.notification_channel[], true),
    (p_org, 'leave_rejected',         'Leave rejected',                    'Notify resident when leave is rejected', array['in_app']::public.notification_channel[], true),
    (p_org, 'leave_late_return',      'Late return alert',                 'Alert wardens & guardians on overdue outpass return', array['in_app','email']::public.notification_channel[], true),
    (p_org, 'violation_reported',     'Rule violation reported',           'Notify resident when a violation is logged', array['in_app']::public.notification_channel[], true),
    (p_org, 'warning_issued',         'Disciplinary warning issued',       'Notify resident & guardian on warning', array['in_app','email']::public.notification_channel[], true),
    (p_org, 'fine_issued',            'Disciplinary fine issued',          'Notify resident & guardian on fine', array['in_app','email']::public.notification_channel[], true),
    (p_org, 'repeat_violation',       'Repeat violation escalation',       'Alert wardens & guardians on repeat offense', array['in_app','email']::public.notification_channel[], true),
    (p_org, 'agreement_expiring',     'Agreement expiry alert',            'Notify staff & resident 15 days before agreement end', array['in_app']::public.notification_channel[], true),
    (p_org, 'document_expiring',      'Document expiry alert',             'Notify staff & resident 15 days before ID/doc expiry', array['in_app']::public.notification_channel[], true),
    (p_org, 'maintenance_overdue',    'Maintenance ticket overdue (>48h)', 'Alert maintenance managers on stale open tickets', array['in_app']::public.notification_channel[], true),
    (p_org, 'inventory_low',          'Kitchen inventory low stock',       'Alert kitchen manager when stock drops below reorder level', array['in_app']::public.notification_channel[], true),
    (p_org, 'emergency_announcement', 'Emergency announcement broadcast',  'Deliver emergency alerts to target audience', array['in_app','email']::public.notification_channel[], true)
  on conflict (organization_id, hostel_id, event_key) do nothing;
end $$;

-- Seed for existing organizations + auto-seed on new org creation
do $$
declare v_o record;
begin
  for v_o in select id from public.organizations loop
    perform public.seed_org_automation_rules(v_o.id);
  end loop;
end $$;

create or replace function public._org_seed_automations()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.seed_org_automation_rules(new.id);
  return new;
end $$;

create trigger trg_org_seed_automations after insert on public.organizations
  for each row execute function public._org_seed_automations();

-- ---------------------------------------------------------------------
-- Event-driven notification triggers (Leave, Compliance, Announcements)
-- ---------------------------------------------------------------------
create or replace function public._notify_on_leave_change()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  v_res public.residents;
  v_g   record;
  v_w   record;
begin
  select * into v_res from public.residents where id = new.resident_id;

  if tg_op = 'INSERT' and new.status = 'pending_guardian' then
    for v_g in
      select g.user_id from public.resident_guardians rg
      join public.guardians g on g.id = rg.guardian_id
      where rg.resident_id = new.resident_id and g.user_id is not null and g.verification_status = 'verified'
    loop
      perform public._enqueue_notification(
        new.organization_id, new.hostel_id, v_g.user_id, new.resident_id,
        'leave_pending_guardian',
        'Leave approval needed: ' || v_res.full_name,
        format('%s requested leave (%s) to %s.', v_res.full_name, new.request_number, new.destination),
        'leave', 'important', '/', 'leave_requests', new.id,
        'leave_pg:' || new.id::text || ':' || v_g.user_id::text
      );
    end loop;
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status = 'pending_warden' then
      for v_w in
        select distinct m.user_id from public.member_roles mr
        join public.organization_members m on m.id = mr.member_id
        join public.roles r on r.id = mr.role_id
        where mr.organization_id = new.organization_id and m.status = 'active'
          and r.key in ('warden', 'hostel_admin') and (r.scope = 'organization' or mr.hostel_id = new.hostel_id)
      loop
        perform public._enqueue_notification(
          new.organization_id, new.hostel_id, v_w.user_id, new.resident_id,
          'leave_pending_warden',
          'Warden approval needed: ' || v_res.full_name,
          format('Guardian approved %s (%s). Ready for warden sign-off.', new.request_number, v_res.full_name),
          'leave', 'important', '/leave', 'leave_requests', new.id,
          'leave_pw:' || new.id::text || ':' || v_w.user_id::text
        );
      end loop;
    elsif new.status in ('approved', 'rejected') and v_res.user_id is not null then
      perform public._enqueue_notification(
        new.organization_id, new.hostel_id, v_res.user_id, new.resident_id,
        case when new.status = 'approved' then 'leave_approved' else 'leave_rejected' end,
        case when new.status = 'approved' then 'Leave approved (' || new.request_number || ')' else 'Leave rejected (' || new.request_number || ')' end,
        case when new.status = 'approved' then 'Your digital QR outpass is now active.' else coalesce(new.rejected_reason, 'Your leave request was rejected.') end,
        'leave', 'normal', '/', 'leave_requests', new.id,
        'leave_dec:' || new.id::text || ':' || new.status::text
      );
    end if;
  end if;
  return new;
end $$;

create trigger trg_notify_leave after insert or update of status on public.leave_requests
  for each row execute function public._notify_on_leave_change();

create or replace function public._notify_on_violation()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  v_res public.residents;
  v_g   record;
begin
  select * into v_res from public.residents where id = new.resident_id;
  if v_res.user_id is not null then
    perform public._enqueue_notification(
      new.organization_id, new.hostel_id, v_res.user_id, new.resident_id,
      case when new.is_repeat_offense then 'repeat_violation' else 'violation_reported' end,
      format('Rule violation %s: %s', new.violation_number, new.title),
      new.description,
      'compliance',
      case when new.severity in ('major', 'critical') then 'emergency'::public.announcement_priority else 'important'::public.announcement_priority end,
      '/', 'rule_violations', new.id,
      'vio:' || new.id::text || ':' || v_res.user_id::text
    );
  end if;

  if new.is_repeat_offense or new.guardian_alerted_at is not null then
    for v_g in
      select g.user_id from public.resident_guardians rg
      join public.guardians g on g.id = rg.guardian_id
      where rg.resident_id = new.resident_id and g.user_id is not null and g.verification_status = 'verified'
    loop
      perform public._enqueue_notification(
        new.organization_id, new.hostel_id, v_g.user_id, new.resident_id,
        'repeat_violation',
        format('Compliance alert for %s (%s)', v_res.full_name, new.violation_number),
        new.title || ': ' || new.description,
        'compliance', 'important', '/', 'rule_violations', new.id,
        'vio_g:' || new.id::text || ':' || v_g.user_id::text
      );
    end loop;
  end if;
  return new;
end $$;

create trigger trg_notify_violation after insert on public.rule_violations
  for each row execute function public._notify_on_violation();

create or replace function public._notify_on_discipline()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  v_res public.residents;
  v_key text := case when new.fine_amount > 0 then 'fine_issued' else 'warning_issued' end;
begin
  select * into v_res from public.residents where id = new.resident_id;
  if v_res.user_id is not null then
    perform public._enqueue_notification(
      new.organization_id, new.hostel_id, v_res.user_id, new.resident_id,
      v_key,
      format('Disciplinary action %s', new.action_number),
      new.summary,
      'compliance', 'important', '/', 'disciplinary_actions', new.id,
      'act:' || new.id::text || ':' || v_res.user_id::text
    );
  end if;
  return new;
end $$;

create trigger trg_notify_discipline after insert on public.disciplinary_actions
  for each row execute function public._notify_on_discipline();

-- ---------------------------------------------------------------------
-- Scheduled Notification & Automation Processor (Cron)
-- ---------------------------------------------------------------------
create or replace function public.process_notifications_and_automations()
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_queued integer := 0;
  v_inv    record;
  v_res    record;
  v_ag     record;
  v_doc    record;
  v_mnt    record;
  v_item   record;
  v_staff  record;
  v_days   integer;
  v_key    text;
begin
  -- 1. Rent reminders: 5 days before, due date, 1d/7d/15d overdue
  for v_inv in
    select i.id, i.organization_id, i.hostel_id, i.resident_id, i.invoice_number, i.due_date, i.balance,
           r.full_name, r.user_id
    from public.invoices i
    join public.residents r on r.id = i.resident_id
    where i.status in ('issued', 'partially_paid', 'overdue') and i.balance > 0
  loop
    v_days := (v_inv.due_date - current_date);
    v_key := null;
    if v_days = 5 then v_key := 'rent_due_5d';
    elsif v_days = 0 then v_key := 'rent_due_today';
    elsif v_days = -1 then v_key := 'rent_overdue_1d';
    elsif v_days = -7 then v_key := 'rent_overdue_7d';
    elsif v_days <= -15 then v_key := 'rent_overdue_15d';
    end if;

    if v_key is not null then
      if v_inv.user_id is not null then
        perform public._enqueue_notification(
          v_inv.organization_id, v_inv.hostel_id, v_inv.user_id, v_inv.resident_id,
          v_key,
          format('Invoice %s · %s', v_inv.invoice_number, replace(v_key, '_', ' ')),
          format('Balance %s due on %s.', v_inv.balance, v_inv.due_date),
          'rent',
          case when v_days < 0 then 'important'::public.announcement_priority else 'normal'::public.announcement_priority end,
          '/', 'invoices', v_inv.id,
          v_key || ':' || v_inv.id::text || ':' || current_date::text
        );
        v_queued := v_queued + 1;
      end if;

      -- Escalate 7d / 15d overdue to staff
      if v_key in ('rent_overdue_7d', 'rent_overdue_15d') then
        for v_staff in
          select distinct m.user_id from public.member_roles mr
          join public.organization_members m on m.id = mr.member_id
          join public.roles r on r.id = mr.role_id
          where mr.organization_id = v_inv.organization_id and m.status = 'active'
            and r.key in ('org_owner', 'org_admin', 'accountant', 'hostel_admin')
            and (r.scope = 'organization' or mr.hostel_id = v_inv.hostel_id)
        loop
          perform public._enqueue_notification(
            v_inv.organization_id, v_inv.hostel_id, v_staff.user_id, v_inv.resident_id,
            v_key,
            format('Overdue alert: %s (%s)', v_inv.full_name, v_inv.invoice_number),
            format('Balance %s overdue since %s.', v_inv.balance, v_inv.due_date),
            'rent', 'emergency', '/defaulters', 'invoices', v_inv.id,
            v_key || ':staff:' || v_inv.id::text || ':' || v_staff.user_id::text
          );
          v_queued := v_queued + 1;
        end loop;
      end if;
    end if;
  end loop;

  -- 2. Agreement expiry within 15 days
  for v_ag in
    select a.id, a.organization_id, a.hostel_id, a.resident_id, a.agreement_number, a.end_date, r.full_name, r.user_id
    from public.resident_agreements a
    join public.residents r on r.id = a.resident_id
    where a.status = 'active' and a.end_date is not null
      and a.end_date between current_date and (current_date + 15)
  loop
    if v_ag.user_id is not null then
      perform public._enqueue_notification(
        v_ag.organization_id, v_ag.hostel_id, v_ag.user_id, v_ag.resident_id,
        'agreement_expiring',
        'Agreement expiring soon: ' || v_ag.agreement_number,
        format('Your rental agreement expires on %s.', v_ag.end_date),
        'system', 'important', '/', 'resident_agreements', v_ag.id,
        'ag_exp:' || v_ag.id::text
      );
      v_queued := v_queued + 1;
    end if;
  end loop;

  -- 3. Document expiry within 15 days
  for v_doc in
    select d.id, d.organization_id, r.hostel_id, d.resident_id, d.title, d.expires_on, r.user_id
    from public.resident_documents d
    join public.residents r on r.id = d.resident_id
    where d.expires_on is not null and d.expires_on between current_date and (current_date + 15)
  loop
    if v_doc.user_id is not null then
      perform public._enqueue_notification(
        v_doc.organization_id, v_doc.hostel_id, v_doc.user_id, v_doc.resident_id,
        'document_expiring',
        'Document expiring soon: ' || v_doc.title,
        format('Your uploaded document expires on %s.', v_doc.expires_on),
        'system', 'normal', '/', 'resident_documents', v_doc.id,
        'doc_exp:' || v_doc.id::text
      );
      v_queued := v_queued + 1;
    end if;
  end loop;

  -- 4. Maintenance open > 48 hours
  for v_mnt in
    select mr.id, mr.organization_id, mr.hostel_id, mr.request_number, mr.title
    from public.maintenance_requests mr
    where mr.status in ('open', 'assigned', 'in_progress') and mr.created_at < now() - interval '48 hours'
  loop
    for v_staff in
      select distinct m.user_id from public.member_roles mr2
      join public.organization_members m on m.id = mr2.member_id
      join public.roles r on r.id = mr2.role_id
      where mr2.organization_id = v_mnt.organization_id and m.status = 'active'
        and r.key in ('org_owner', 'org_admin', 'hostel_admin')
        and (r.scope = 'organization' or mr2.hostel_id = v_mnt.hostel_id)
    loop
      perform public._enqueue_notification(
        v_mnt.organization_id, v_mnt.hostel_id, v_staff.user_id, null,
        'maintenance_overdue',
        'Maintenance overdue: ' || v_mnt.request_number,
        v_mnt.title || ' has been open for over 48 hours.',
        'maintenance', 'important', '/maintenance', 'maintenance_requests', v_mnt.id,
        'mnt_od:' || v_mnt.id::text || ':' || v_staff.user_id::text
      );
      v_queued := v_queued + 1;
    end loop;
  end loop;

  -- 5. Inventory low stock
  for v_item in
    select i.id, i.organization_id, i.hostel_id, i.name, i.current_qty, i.unit
    from public.inventory_items i
    where i.is_active and i.current_qty <= i.reorder_level
  loop
    for v_staff in
      select distinct m.user_id from public.member_roles mr3
      join public.organization_members m on m.id = mr3.member_id
      join public.roles r on r.id = mr3.role_id
      where mr3.organization_id = v_item.organization_id and m.status = 'active'
        and r.key in ('org_owner', 'org_admin', 'kitchen_manager')
        and (r.scope = 'organization' or mr3.hostel_id = v_item.hostel_id)
    loop
      perform public._enqueue_notification(
        v_item.organization_id, v_item.hostel_id, v_staff.user_id, null,
        'inventory_low',
        'Low kitchen stock: ' || v_item.name,
        format('Only %s %s remaining.', v_item.current_qty, v_item.unit),
        'kitchen', 'important', '/inventory', 'inventory_items', v_item.id,
        'inv_low:' || v_item.id::text || ':' || current_date::text || ':' || v_staff.user_id::text
      );
      v_queued := v_queued + 1;
    end loop;
  end loop;

  return jsonb_build_object('queued_events', v_queued);
end $$;

-- ---------------------------------------------------------------------
-- Notification read & retry RPCs
-- ---------------------------------------------------------------------
create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns integer language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid   uuid := public._require_uid();
  v_count integer;
begin
  update public.notifications
     set read_at = now()
   where user_id = v_uid and read_at is null
     and (p_ids is null or id = any (p_ids));
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function public.record_notification_delivery(
  p_log_id              uuid,
  p_success             boolean,
  p_error               text default null,
  p_provider_message_id text default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_log      public.notification_logs;
  v_attempts integer;
  v_next_st  public.notification_delivery_status;
  v_retry_at timestamptz := null;
begin
  select * into v_log from public.notification_logs where id = p_log_id for update;
  if v_log.id is null then
    raise exception 'Notification log not found' using errcode = 'P0001';
  end if;

  if auth.uid() is not null and not public.has_permission(v_log.organization_id, 'notifications.manage') then
    perform public._forbidden();
  end if;

  v_attempts := v_log.attempts + 1;
  if p_success then
    v_next_st := 'sent';
  elsif v_attempts >= v_log.max_attempts then
    v_next_st := 'failed';
  else
    v_next_st := 'retrying';
    v_retry_at := now() + (v_attempts * interval '5 minutes');
  end if;

  update public.notification_logs
     set status = v_next_st,
         attempts = v_attempts,
         next_retry_at = v_retry_at,
         last_error = case when p_success then null else coalesce(nullif(trim(coalesce(p_error, '')), ''), 'Delivery failed') end,
         provider_message_id = coalesce(p_provider_message_id, provider_message_id),
         sent_at = case when p_success then now() else sent_at end
   where id = v_log.id;

  return jsonb_build_object('id', v_log.id, 'status', v_next_st, 'attempts', v_attempts, 'next_retry_at', v_retry_at);
end $$;

-- ---------------------------------------------------------------------
-- Razorpay Order Creation, HMAC Verification & Webhook Capture
-- ---------------------------------------------------------------------
create or replace function public.create_razorpay_order(
  p_org           uuid,
  p_purpose       public.payment_order_purpose,
  p_invoice_id    uuid default null,
  p_plan_code     text default null,
  p_billing_cycle public.billing_cycle default 'monthly'
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid      uuid := public._require_uid();
  v_inv      public.invoices;
  v_plan     public.plans;
  v_amount   numeric(12,2);
  v_currency text := 'INR';
  v_order_id text := 'order_hh_' || encode(gen_random_bytes(10), 'hex');
  v_row      public.payment_orders;
begin
  if p_purpose = 'invoice' then
    select * into v_inv from public.invoices where id = p_invoice_id and organization_id = p_org;
    if v_inv.id is null then
      raise exception 'Invoice not found' using errcode = 'P0001';
    end if;
    if not (public.has_permission(p_org, 'payments.record', v_inv.hostel_id)
            or public.is_assigned_resident(v_inv.resident_id)) then
      perform public._forbidden();
    end if;
    if v_inv.status not in ('issued', 'partially_paid', 'overdue') or v_inv.balance <= 0 then
      raise exception 'This invoice has no payable balance' using errcode = 'P0001';
    end if;
    v_amount := v_inv.balance;
    select currency into v_currency from public.organization_settings where organization_id = p_org;
  else
    if not public.has_permission(p_org, 'subscription.manage') then
      perform public._forbidden();
    end if;
    select * into v_plan from public.plans where code = p_plan_code and is_active;
    if v_plan.id is null then
      raise exception 'Plan not found' using errcode = 'P0001';
    end if;
    v_amount := case when p_billing_cycle = 'yearly' then v_plan.price_yearly else v_plan.price_monthly end;
    if v_amount is null or v_amount <= 0 then
      raise exception 'This plan does not have an online price configured' using errcode = 'P0001';
    end if;
    v_currency := v_plan.currency;
  end if;

  insert into public.payment_orders (
    organization_id, purpose, invoice_id, resident_id, plan_id, billing_cycle,
    amount, currency, provider, provider_order_id, status, created_by
  ) values (
    p_org, p_purpose, p_invoice_id, v_inv.resident_id, v_plan.id,
    case when p_purpose = 'subscription' then p_billing_cycle else null end,
    v_amount, coalesce(v_currency, 'INR'), 'razorpay', v_order_id, 'created', v_uid
  )
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'provider_order_id', v_row.provider_order_id,
    'amount', v_row.amount,
    'amount_paise', round(v_row.amount * 100)::bigint,
    'currency', v_row.currency,
    'purpose', v_row.purpose
  );
end $$;

create or replace function public.verify_razorpay_signature(
  p_order_id   text,
  p_payment_id text,
  p_signature  text,
  p_secret     text
) returns boolean language sql immutable security definer set search_path = public, extensions as $$
  select encode(
    hmac(convert_to(p_order_id || '|' || p_payment_id, 'utf8'), convert_to(p_secret, 'utf8'), 'sha256'),
    'hex'
  ) = lower(trim(p_signature));
$$;

-- Server-only settlement called by razorpay-webhook Edge Function (service_role)
create or replace function public.process_razorpay_capture(
  p_provider_order_id   text,
  p_provider_payment_id text,
  p_signature           text,
  p_webhook_payload     jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_order   public.payment_orders;
  v_inv     public.invoices;
  v_set     public.billing_settings;
  v_pay     public.payments;
  v_plan    public.plans;
  v_sub     public.subscriptions;
  v_take    numeric(12,2);
begin
  select * into v_order from public.payment_orders where provider_order_id = p_provider_order_id for update;
  if v_order.id is null then
    raise exception 'Payment order not found' using errcode = 'P0001';
  end if;

  if v_order.status = 'captured' then
    return jsonb_build_object('duplicate', true, 'order_id', v_order.id, 'status', v_order.status);
  end if;

  update public.payment_orders
     set status = 'captured',
         provider_payment_id = p_provider_payment_id,
         provider_signature = p_signature,
         webhook_payload = coalesce(p_webhook_payload, '{}'::jsonb),
         captured_at = now()
   where id = v_order.id;

  if v_order.purpose = 'invoice' and v_order.invoice_id is not null then
    select * into v_inv from public.invoices where id = v_order.invoice_id for update;
    v_set := public._billing(v_order.organization_id);

    insert into public.payments (
      organization_id, hostel_id, resident_id, receipt_number, purpose,
      amount, unallocated, method, reference, paid_on, notes, idempotency_key
    ) values (
      v_order.organization_id, v_inv.hostel_id, v_inv.resident_id,
      public._doc_number(v_order.organization_id, v_set.receipt_prefix, 'receipt'),
      'invoice', v_order.amount, v_order.amount, 'razorpay', p_provider_payment_id,
      current_date, 'Online Razorpay payment', 'rzp-' || p_provider_payment_id
    )
    on conflict (organization_id, idempotency_key) where idempotency_key is not null do nothing
    returning * into v_pay;

    if v_pay.id is not null and v_inv.balance > 0 then
      v_take := least(v_pay.unallocated, v_inv.balance);
      insert into public.payment_allocations (organization_id, payment_id, invoice_id, amount)
      values (v_order.organization_id, v_pay.id, v_inv.id, v_take);
      update public.payments set unallocated = unallocated - v_take where id = v_pay.id;
      perform public._recalc_invoice(v_inv.id);
    end if;
  elsif v_order.purpose = 'subscription' and v_order.plan_id is not null then
    select * into v_plan from public.plans where id = v_order.plan_id;
    select * into v_sub from public.subscriptions
    where organization_id = v_order.organization_id and status in ('trialing', 'active', 'past_due')
    for update;

    if v_sub.id is not null then
      update public.subscriptions
         set status = 'cancelled', ended_at = now(), end_reason = 'plan_changed'
       where id = v_sub.id;
    end if;

    insert into public.subscriptions (
      organization_id, plan_id, status, billing_cycle, price, currency,
      current_period_start, current_period_end, external_provider, external_subscription_id
    ) values (
      v_order.organization_id, v_plan.id, 'active', coalesce(v_order.billing_cycle, 'monthly'),
      v_order.amount, v_order.currency, now(),
      now() + case when coalesce(v_order.billing_cycle, 'monthly') = 'yearly' then interval '1 year' else interval '1 month' end,
      'razorpay', p_provider_payment_id
    );
  end if;

  return jsonb_build_object('duplicate', false, 'order_id', v_order.id, 'status', 'captured');
end $$;

-- ---------------------------------------------------------------------
-- Centralized Reports Dataset (all 16 reports from Section 19)
-- ---------------------------------------------------------------------
create or replace function public.get_report_dataset(
  p_org        uuid,
  p_report_key text,
  p_hostel_id  uuid default null,
  p_start_date date default null,
  p_end_date   date default null
) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_uid   uuid := public._require_uid();
  v_start date := coalesce(p_start_date, (current_date - interval '30 days')::date);
  v_end   date := coalesce(p_end_date, current_date);
begin
  if p_hostel_id is not null then
    if not public.has_permission(p_org, 'reports.view', p_hostel_id) then
      perform public._forbidden('You do not have permission to view reports for this branch');
    end if;
  elsif not public.has_permission(p_org, 'reports.view') then
    perform public._forbidden('You do not have permission to view reports');
  end if;

  if p_report_key = 'occupancy' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'branch', h.name, 'code', h.code,
        'rooms', (select count(*) from public.rooms ro where ro.hostel_id = h.id),
        'total_beds', (select count(*) from public.beds b where b.hostel_id = h.id),
        'occupied_beds', (select count(*) from public.beds b where b.hostel_id = h.id and b.status = 'occupied'),
        'available_beds', (select count(*) from public.beds b where b.hostel_id = h.id and b.status = 'available')
      ) order by h.name)
      from public.hostels h
      where h.organization_id = p_org and (p_hostel_id is null or h.id = p_hostel_id)
        and public.has_hostel_access(p_org, h.id)
    ), '[]'::jsonb);

  elsif p_report_key = 'available_rooms' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'branch', h.name, 'room_number', ro.room_number, 'sharing', ro.sharing,
        'monthly_rent', ro.monthly_rent, 'security_deposit', ro.security_deposit,
        'available_beds', (select count(*) from public.beds b where b.room_id = ro.id and b.status = 'available')
      ) order by h.name, ro.room_number)
      from public.rooms ro
      join public.hostels h on h.id = ro.hostel_id
      where ro.organization_id = p_org and (p_hostel_id is null or ro.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, ro.hostel_id)
        and exists (select 1 from public.beds b where b.room_id = ro.id and b.status = 'available')
    ), '[]'::jsonb);

  elsif p_report_key = 'resident_directory' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', r.resident_code, 'full_name', r.full_name, 'branch', h.name,
        'phone', r.phone, 'email', r.email, 'status', r.status, 'joined_on', r.joined_on
      ) order by r.full_name)
      from public.residents r
      join public.hostels h on h.id = r.hostel_id
      where r.organization_id = p_org and (p_hostel_id is null or r.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, r.hostel_id)
    ), '[]'::jsonb);

  elsif p_report_key = 'attendance' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'event_time', l.event_time, 'resident', r.full_name, 'code', r.resident_code,
        'branch', h.name, 'event_type', l.event_type, 'method', l.recording_method, 'remarks', l.remarks
      ) order by l.event_time desc)
      from public.attendance_logs l
      join public.residents r on r.id = l.resident_id
      join public.hostels h on h.id = l.hostel_id
      where l.organization_id = p_org and (p_hostel_id is null or l.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, l.hostel_id)
        and l.event_time::date between v_start and v_end
    ), '[]'::jsonb);

  elsif p_report_key = 'leave_history' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'request_number', lr.request_number, 'resident', r.full_name, 'branch', h.name,
        'leave_type', lr.leave_type, 'destination', lr.destination,
        'departure_time', lr.departure_time, 'expected_return', lr.expected_return, 'status', lr.status
      ) order by lr.created_at desc)
      from public.leave_requests lr
      join public.residents r on r.id = lr.resident_id
      join public.hostels h on h.id = lr.hostel_id
      where lr.organization_id = p_org and (p_hostel_id is null or lr.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, lr.hostel_id)
        and lr.created_at::date between v_start and v_end
    ), '[]'::jsonb);

  elsif p_report_key = 'late_returns' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'resident', r.full_name, 'branch', h.name, 'expected_return', lrr.expected_return,
        'actual_return', lrr.actual_return, 'late_minutes', lrr.late_minutes
      ) order by lrr.actual_return desc)
      from public.leave_return_records lrr
      join public.residents r on r.id = lrr.resident_id
      join public.hostels h on h.id = lrr.hostel_id
      where lrr.organization_id = p_org and lrr.was_late
        and (p_hostel_id is null or lrr.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, lrr.hostel_id)
        and lrr.actual_return::date between v_start and v_end
    ), '[]'::jsonb);

  elsif p_report_key = 'rent_collection' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'receipt_number', p.receipt_number, 'paid_on', p.paid_on, 'resident', r.full_name,
        'branch', h.name, 'method', p.method, 'purpose', p.purpose, 'amount', p.amount, 'status', p.status
      ) order by p.paid_on desc)
      from public.payments p
      join public.residents r on r.id = p.resident_id
      join public.hostels h on h.id = p.hostel_id
      where p.organization_id = p_org and (p_hostel_id is null or p.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, p.hostel_id)
        and p.paid_on between v_start and v_end
    ), '[]'::jsonb);

  elsif p_report_key = 'defaulters' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'invoice_number', i.invoice_number, 'resident', r.full_name, 'phone', r.phone,
        'branch', h.name, 'due_date', i.due_date, 'balance', i.balance,
        'days_overdue', (current_date - i.due_date), 'escalation', i.escalation
      ) order by i.due_date)
      from public.invoices i
      join public.residents r on r.id = i.resident_id
      join public.hostels h on h.id = i.hostel_id
      where i.organization_id = p_org and i.status = 'overdue' and i.balance > 0
        and (p_hostel_id is null or i.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, i.hostel_id)
    ), '[]'::jsonb);

  elsif p_report_key = 'revenue' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'invoice_number', i.invoice_number, 'issue_date', i.issue_date, 'resident', r.full_name,
        'branch', h.name, 'total', i.total, 'amount_paid', i.amount_paid, 'balance', i.balance, 'status', i.status
      ) order by i.created_at desc)
      from public.invoices i
      join public.residents r on r.id = i.resident_id
      join public.hostels h on h.id = i.hostel_id
      where i.organization_id = p_org and i.status not in ('draft', 'cancelled')
        and (p_hostel_id is null or i.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, i.hostel_id)
        and coalesce(i.issue_date, i.created_at::date) between v_start and v_end
    ), '[]'::jsonb);

  elsif p_report_key = 'expenses' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'expense_date', e.expense_date, 'title', e.title, 'category', ec.name,
        'branch', coalesce(h.name, 'Organization'), 'vendor', e.vendor, 'amount', e.amount
      ) order by e.expense_date desc)
      from public.expenses e
      join public.expense_categories ec on ec.id = e.category_id
      left join public.hostels h on h.id = e.hostel_id
      where e.organization_id = p_org and (p_hostel_id is null or e.hostel_id = p_hostel_id)
        and (e.hostel_id is null or public.has_hostel_access(p_org, e.hostel_id))
        and e.expense_date between v_start and v_end
    ), '[]'::jsonb);

  elsif p_report_key = 'deposits' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'resident', r.full_name, 'branch', h.name, 'required', sd.amount_required,
        'collected', sd.amount_collected, 'refunded', sd.amount_refunded,
        'deducted', sd.amount_deducted, 'status', sd.status
      ) order by sd.created_at desc)
      from public.security_deposits sd
      join public.residents r on r.id = sd.resident_id
      join public.hostels h on h.id = sd.hostel_id
      where sd.organization_id = p_org and (p_hostel_id is null or sd.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, sd.hostel_id)
    ), '[]'::jsonb);

  elsif p_report_key = 'violations' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'violation_number', rv.violation_number, 'occurred_at', rv.occurred_at, 'resident', r.full_name,
        'branch', h.name, 'title', rv.title, 'severity', rv.severity, 'status', rv.status,
        'repeat_count', rv.repeat_count
      ) order by rv.occurred_at desc)
      from public.rule_violations rv
      join public.residents r on r.id = rv.resident_id
      join public.hostels h on h.id = rv.hostel_id
      where rv.organization_id = p_org and (p_hostel_id is null or rv.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, rv.hostel_id)
        and rv.occurred_at::date between v_start and v_end
    ), '[]'::jsonb);

  elsif p_report_key = 'maintenance' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'request_number', mr.request_number, 'created_at', mr.created_at, 'branch', h.name,
        'category', mr.category, 'priority', mr.priority, 'title', mr.title, 'status', mr.status
      ) order by mr.created_at desc)
      from public.maintenance_requests mr
      join public.hostels h on h.id = mr.hostel_id
      where mr.organization_id = p_org and (p_hostel_id is null or mr.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, mr.hostel_id)
        and mr.created_at::date between v_start and v_end
    ), '[]'::jsonb);

  elsif p_report_key = 'kitchen_expenses' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'expense_date', fe.expense_date, 'branch', h.name, 'title', fe.title,
        'category', fe.category, 'vendor', fe.vendor, 'amount', fe.amount
      ) order by fe.expense_date desc)
      from public.food_expenses fe
      join public.hostels h on h.id = fe.hostel_id
      where fe.organization_id = p_org and (p_hostel_id is null or fe.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, fe.hostel_id)
        and fe.expense_date between v_start and v_end
    ), '[]'::jsonb);

  elsif p_report_key = 'visitors' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'pass_code', vl.pass_code, 'visitor', v.full_name, 'phone', v.phone,
        'branch', h.name, 'purpose', vl.purpose, 'entry_time', vl.entry_time,
        'exit_time', vl.exit_time, 'status', vl.status
      ) order by vl.entry_time desc)
      from public.visitor_logs vl
      join public.visitors v on v.id = vl.visitor_id
      join public.hostels h on h.id = vl.hostel_id
      where vl.organization_id = p_org and (p_hostel_id is null or vl.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, vl.hostel_id)
        and vl.entry_time::date between v_start and v_end
    ), '[]'::jsonb);

  elsif p_report_key = 'staff_attendance' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'shift_date', ss.shift_date, 'staff', sp.full_name, 'employee_code', sp.employee_code,
        'department', sp.department, 'branch', h.name, 'shift_name', ss.shift_name,
        'attendance_status', ss.attendance_status
      ) order by ss.shift_date desc)
      from public.staff_shifts ss
      join public.staff_profiles sp on sp.id = ss.staff_id
      join public.hostels h on h.id = ss.hostel_id
      where ss.organization_id = p_org and (p_hostel_id is null or ss.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, ss.hostel_id)
        and ss.shift_date between v_start and v_end
    ), '[]'::jsonb);
  end if;

  raise exception 'Unknown report key: %', p_report_key using errcode = 'P0001';
end $$;

-- ---------------------------------------------------------------------
-- Global Search RPC
-- ---------------------------------------------------------------------
create or replace function public.global_search(p_org uuid, p_query text)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
  v_q   text := '%' || trim(coalesce(p_query, '')) || '%';
begin
  if length(trim(coalesce(p_query, ''))) < 2 then
    return '[]'::jsonb;
  end if;
  if not public.is_organization_member(p_org) then
    perform public._forbidden();
  end if;

  return coalesce((
    select jsonb_agg(x) from (
      (select 'resident' as kind, r.id, r.full_name as label, r.resident_code as sublabel, '/residents/' || r.id::text as url
       from public.residents r
       where r.organization_id = p_org
         and (public.has_permission(p_org, 'residents.view', r.hostel_id)
              or public.has_permission(p_org, 'residents.view_basic', r.hostel_id))
         and (r.full_name ilike v_q or r.resident_code ilike v_q or coalesce(r.phone, '') ilike v_q)
       limit 5)
      union all
      (select 'invoice' as kind, i.id, i.invoice_number as label, r.full_name || ' · ' || i.status::text as sublabel, '/invoices/' || i.id::text as url
       from public.invoices i
       join public.residents r on r.id = i.resident_id
       where i.organization_id = p_org
         and public.has_permission(p_org, 'finance.view', i.hostel_id)
         and (i.invoice_number ilike v_q or r.full_name ilike v_q)
       limit 5)
      union all
      (select 'hostel' as kind, h.id, h.name as label, h.code || coalesce(' · ' || h.city, '') as sublabel, '/hostels/' || h.id::text as url
       from public.hostels h
       where h.organization_id = p_org
         and public.has_permission(p_org, 'hostels.view', h.id)
         and (h.name ilike v_q or h.code ilike v_q or coalesce(h.city, '') ilike v_q)
       limit 4)
      union all
      (select 'maintenance' as kind, mr.id, mr.request_number || ' · ' || mr.title as label, mr.status::text as sublabel, '/maintenance' as url
       from public.maintenance_requests mr
       where mr.organization_id = p_org
         and public.has_permission(p_org, 'maintenance.view', mr.hostel_id)
         and (mr.request_number ilike v_q or mr.title ilike v_q)
       limit 4)
    ) x
  ), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- Function privileges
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

-- Every 30 minutes on Supabase when pg_cron is installed
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('hostelhub-notifications', '*/30 * * * *', 'select public.process_notifications_and_automations()');
  end if;
end $$;
