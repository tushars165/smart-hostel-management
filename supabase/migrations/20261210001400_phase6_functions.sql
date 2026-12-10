-- =====================================================================
-- HostelHub · Phase 6 · Compliance, Rules, Discipline & Announcements RPCs
-- =====================================================================

-- ---------------------------------------------------------------------
-- Rule acknowledgements (resident self-service)
-- ---------------------------------------------------------------------
create or replace function public.acknowledge_hostel_rule(
  p_rule_id     uuid,
  p_resident_id uuid default null
) returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid  uuid := public._require_uid();
  v_rule public.hostel_rules;
  v_res  public.residents;
  v_id   uuid;
begin
  select * into v_rule from public.hostel_rules where id = p_rule_id;
  if v_rule.id is null or not v_rule.is_active then
    raise exception 'Hostel rule not found or inactive' using errcode = 'P0001';
  end if;

  if p_resident_id is not null then
    select * into v_res from public.residents where id = p_resident_id and organization_id = v_rule.organization_id;
  else
    select * into v_res from public.residents
    where organization_id = v_rule.organization_id and user_id = v_uid and status <> 'left'
    limit 1;
  end if;

  if v_res.id is null or not public.is_assigned_resident(v_res.id) then
    perform public._forbidden('Only an active assigned resident can acknowledge this rule');
  end if;

  if v_rule.hostel_id is not null and v_rule.hostel_id <> v_res.hostel_id then
    raise exception 'This rule applies to another hostel branch' using errcode = 'P0001';
  end if;

  insert into public.rule_acknowledgements (organization_id, hostel_id, rule_id, resident_id, acknowledged_by)
  values (v_res.organization_id, v_res.hostel_id, v_rule.id, v_res.id, v_uid)
  on conflict (rule_id, resident_id) do update set acknowledged_at = public.rule_acknowledgements.acknowledged_at
  returning id into v_id;

  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Report a rule violation (with automatic repeat tracking & escalation)
-- ---------------------------------------------------------------------
create or replace function public.report_rule_violation(
  p_org            uuid,
  p_resident_id    uuid,
  p_title          text,
  p_description    text,
  p_severity       public.violation_severity default 'minor',
  p_rule_id        uuid default null,
  p_occurred_at    timestamptz default now(),
  p_alert_guardian boolean default false
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid        uuid := public._require_uid();
  v_res        public.residents;
  v_rule       public.hostel_rules;
  v_prior      integer;
  v_repeat     integer;
  v_is_repeat  boolean;
  v_escalated  timestamptz := null;
  v_vio        public.rule_violations;
begin
  select * into v_res from public.residents where id = p_resident_id and organization_id = p_org;
  if v_res.id is null then
    raise exception 'Resident not found in this organization' using errcode = 'P0001';
  end if;

  if not public.has_permission(p_org, 'violations.manage', v_res.hostel_id) then
    perform public._forbidden('You do not have permission to report rule violations for this branch');
  end if;

  if p_rule_id is not null then
    select * into v_rule from public.hostel_rules
    where id = p_rule_id and organization_id = p_org
      and (hostel_id is null or hostel_id = v_res.hostel_id);
    if v_rule.id is null then
      raise exception 'Rule does not belong to this resident''s branch' using errcode = 'P0001';
    end if;
  end if;

  select count(*) into v_prior
  from public.rule_violations
  where organization_id = p_org and resident_id = v_res.id and status <> 'dismissed';

  v_repeat := v_prior + 1;
  v_is_repeat := v_prior >= 1;
  if v_is_repeat or p_severity in ('major', 'critical') then
    v_escalated := now();
  end if;

  insert into public.rule_violations (
    organization_id, hostel_id, resident_id, rule_id, violation_number,
    title, description, severity, status, occurred_at, reported_by,
    is_repeat_offense, repeat_count,
    guardian_alerted_at,
    escalated_to_warden_at,
    escalated_by
  ) values (
    p_org, v_res.hostel_id, v_res.id, p_rule_id, '',
    trim(p_title), trim(p_description), p_severity, 'reported', coalesce(p_occurred_at, now()), v_uid,
    v_is_repeat, v_repeat,
    case when p_alert_guardian then now() else null end,
    v_escalated,
    case when v_escalated is not null then v_uid else null end
  )
  returning * into v_vio;

  insert into public.violation_history (
    organization_id, hostel_id, violation_id, from_status, to_status, event_summary, actor_id
  ) values (
    p_org, v_res.hostel_id, v_vio.id, null, 'reported',
    case
      when v_is_repeat then format('Violation #%s reported (repeat offense · auto-escalated)', v_repeat)
      when v_escalated is not null then format('Reported as %s severity (auto-escalated to warden)', p_severity)
      else 'Violation reported'
    end,
    v_uid
  );

  return jsonb_build_object(
    'id', v_vio.id,
    'violation_number', v_vio.violation_number,
    'is_repeat_offense', v_vio.is_repeat_offense,
    'repeat_count', v_vio.repeat_count,
    'escalated', v_escalated is not null
  );
end $$;

create or replace function public.escalate_violation(
  p_violation_id   uuid,
  p_notes          text default null,
  p_alert_guardian boolean default true
) returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid  uuid := public._require_uid();
  v_vio  public.rule_violations;
  v_next public.violation_status;
begin
  select * into v_vio from public.rule_violations where id = p_violation_id for update;
  if v_vio.id is null then
    raise exception 'Violation not found' using errcode = 'P0001';
  end if;

  if not (public.has_permission(v_vio.organization_id, 'violations.manage', v_vio.hostel_id)
          or public.has_permission(v_vio.organization_id, 'discipline.manage', v_vio.hostel_id)) then
    perform public._forbidden();
  end if;

  v_next := case when v_vio.status = 'reported' then 'under_review'::public.violation_status else v_vio.status end;

  update public.rule_violations
     set status = v_next,
         escalated_to_warden_at = coalesce(escalated_to_warden_at, now()),
         escalated_by = coalesce(escalated_by, v_uid),
         guardian_alerted_at = case when p_alert_guardian then coalesce(guardian_alerted_at, now()) else guardian_alerted_at end
   where id = v_vio.id;

  insert into public.violation_history (
    organization_id, hostel_id, violation_id, from_status, to_status, event_summary, actor_id
  ) values (
    v_vio.organization_id, v_vio.hostel_id, v_vio.id, v_vio.status, v_next,
    coalesce(nullif(trim(coalesce(p_notes, '')), ''),
      case when p_alert_guardian then 'Escalated to warden and guardian alerted' else 'Escalated to warden' end),
    v_uid
  );
end $$;

create or replace function public.update_violation_status(
  p_violation_id   uuid,
  p_status         public.violation_status,
  p_notes          text default null,
  p_alert_guardian boolean default false
) returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
  v_vio public.rule_violations;
begin
  select * into v_vio from public.rule_violations where id = p_violation_id for update;
  if v_vio.id is null then
    raise exception 'Violation not found' using errcode = 'P0001';
  end if;

  if not (public.has_permission(v_vio.organization_id, 'violations.manage', v_vio.hostel_id)
          or public.has_permission(v_vio.organization_id, 'discipline.manage', v_vio.hostel_id)) then
    perform public._forbidden();
  end if;

  update public.rule_violations
     set status = p_status,
         guardian_alerted_at = case when p_alert_guardian then coalesce(guardian_alerted_at, now()) else guardian_alerted_at end
   where id = v_vio.id;

  insert into public.violation_history (
    organization_id, hostel_id, violation_id, from_status, to_status, event_summary, actor_id
  ) values (
    v_vio.organization_id, v_vio.hostel_id, v_vio.id, v_vio.status, p_status,
    coalesce(nullif(trim(coalesce(p_notes, '')), ''), 'Status changed to ' || replace(p_status::text, '_', ' ')),
    v_uid
  );
end $$;

-- ---------------------------------------------------------------------
-- Disciplinary actions, fines & appeals
-- ---------------------------------------------------------------------
create or replace function public.issue_disciplinary_action(
  p_violation_id   uuid,
  p_action_type    public.disciplinary_action_type,
  p_summary        text,
  p_fine_amount    numeric default 0,
  p_effective_from date default current_date,
  p_effective_until date default null,
  p_alert_guardian boolean default false
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid  uuid := public._require_uid();
  v_vio  public.rule_violations;
  v_fine numeric(12,2) := round(coalesce(p_fine_amount, 0), 2);
  v_act  public.disciplinary_actions;
begin
  select * into v_vio from public.rule_violations where id = p_violation_id for update;
  if v_vio.id is null then
    raise exception 'Violation not found' using errcode = 'P0001';
  end if;

  if not public.has_permission(v_vio.organization_id, 'discipline.manage', v_vio.hostel_id) then
    perform public._forbidden('You do not have permission to issue disciplinary actions for this branch');
  end if;

  if v_vio.status = 'dismissed' then
    raise exception 'Cannot issue disciplinary action for a dismissed violation' using errcode = 'P0001';
  end if;

  if v_fine < 0 then
    raise exception 'Fine amount cannot be negative' using errcode = 'P0001';
  end if;

  insert into public.disciplinary_actions (
    organization_id, hostel_id, violation_id, resident_id, action_number,
    action_type, fine_amount, fine_status, summary, effective_from, effective_until,
    status, issued_by
  ) values (
    v_vio.organization_id, v_vio.hostel_id, v_vio.id, v_vio.resident_id, '',
    p_action_type, v_fine,
    case when v_fine > 0 then 'pending'::public.fine_billing_status else 'none'::public.fine_billing_status end,
    trim(p_summary), coalesce(p_effective_from, current_date), p_effective_until,
    'active', v_uid
  )
  returning * into v_act;

  update public.rule_violations
     set status = case when status in ('reported', 'under_review', 'appealed') then 'action_taken'::public.violation_status else status end,
         guardian_alerted_at = case when p_alert_guardian then coalesce(guardian_alerted_at, now()) else guardian_alerted_at end
   where id = v_vio.id;

  insert into public.violation_history (
    organization_id, hostel_id, violation_id, from_status, to_status, event_summary, actor_id
  ) values (
    v_vio.organization_id, v_vio.hostel_id, v_vio.id, v_vio.status,
    case when v_vio.status in ('reported', 'under_review', 'appealed') then 'action_taken'::public.violation_status else v_vio.status end,
    format('%s issued (%s)%s',
      replace(p_action_type::text, '_', ' '),
      v_act.action_number,
      case when v_fine > 0 then format(' · fine %s', v_fine) else '' end),
    v_uid
  );

  return jsonb_build_object('id', v_act.id, 'action_number', v_act.action_number, 'fine_status', v_act.fine_status);
end $$;

create or replace function public.bill_disciplinary_fine(p_action_id uuid)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid      uuid := public._require_uid();
  v_act      public.disciplinary_actions;
  v_cat_id   uuid;
  v_due_days integer := 5;
  v_inv_id   uuid;
begin
  select * into v_act from public.disciplinary_actions where id = p_action_id for update;
  if v_act.id is null then
    raise exception 'Disciplinary action not found' using errcode = 'P0001';
  end if;

  if not public.has_permission(v_act.organization_id, 'invoices.manage', v_act.hostel_id) then
    perform public._forbidden('You do not have permission to create invoices for this branch');
  end if;

  if v_act.fine_amount <= 0 then
    raise exception 'This disciplinary action has no fine amount' using errcode = 'P0001';
  end if;
  if v_act.fine_status <> 'pending' or v_act.invoice_id is not null then
    raise exception 'This fine has already been billed or waived' using errcode = 'P0001';
  end if;
  if v_act.status in ('overturned', 'waived') then
    raise exception 'Cannot bill a fine for an overturned or waived action' using errcode = 'P0001';
  end if;

  select id into v_cat_id from public.fee_categories
  where organization_id = v_act.organization_id and kind = 'misc' and is_system
  limit 1;

  select coalesce(due_in_days, 5) into v_due_days
  from public.billing_settings where organization_id = v_act.organization_id;

  v_inv_id := public.create_invoice(
    v_act.resident_id,
    jsonb_build_array(jsonb_build_object(
      'fee_category_id', v_cat_id,
      'description', format('Disciplinary fine (%s): %s', v_act.action_number, left(v_act.summary, 120)),
      'quantity', 1,
      'unit_price', v_act.fine_amount
    )),
    (current_date + v_due_days)::date,
    true,
    format('Issued for disciplinary action %s', v_act.action_number)
  );

  update public.disciplinary_actions
     set fine_status = 'billed', invoice_id = v_inv_id
   where id = v_act.id;

  insert into public.violation_history (
    organization_id, hostel_id, violation_id, from_status, to_status, event_summary, actor_id
  )
  select v_act.organization_id, v_act.hostel_id, v_act.violation_id, v.status, v.status,
         format('Fine %s billed to invoice', v_act.action_number), v_uid
  from public.rule_violations v where v.id = v_act.violation_id;

  return v_inv_id;
end $$;

create or replace function public.appeal_disciplinary_action(
  p_action_id    uuid,
  p_appeal_notes text
) returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
  v_act public.disciplinary_actions;
  v_vio public.rule_violations;
begin
  if length(trim(coalesce(p_appeal_notes, ''))) < 5 then
    raise exception 'Explain the reason for your appeal' using errcode = 'P0001';
  end if;

  select * into v_act from public.disciplinary_actions where id = p_action_id for update;
  if v_act.id is null then
    raise exception 'Disciplinary action not found' using errcode = 'P0001';
  end if;

  if not (public.is_assigned_resident(v_act.resident_id)
          or public.is_linked_guardian(v_act.resident_id, true)) then
    perform public._forbidden('Only the resident or a verified guardian can appeal this action');
  end if;

  if v_act.status <> 'active' then
    raise exception 'Only active disciplinary actions can be appealed' using errcode = 'P0001';
  end if;

  select * into v_vio from public.rule_violations where id = v_act.violation_id for update;

  update public.disciplinary_actions
     set status = 'appealed',
         appeal_notes = trim(p_appeal_notes),
         appealed_at = now()
   where id = v_act.id;

  update public.rule_violations set status = 'appealed' where id = v_vio.id;

  insert into public.violation_history (
    organization_id, hostel_id, violation_id, from_status, to_status, event_summary, actor_id
  ) values (
    v_vio.organization_id, v_vio.hostel_id, v_vio.id, v_vio.status, 'appealed',
    format('Appeal submitted for %s', v_act.action_number), v_uid
  );
end $$;

create or replace function public.decide_disciplinary_appeal(
  p_action_id uuid,
  p_decision  text,
  p_notes     text default null
) returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid      uuid := public._require_uid();
  v_act      public.disciplinary_actions;
  v_vio      public.rule_violations;
  v_vio_next public.violation_status;
begin
  if p_decision not in ('upheld', 'overturned') then
    raise exception 'Decision must be upheld or overturned' using errcode = 'P0001';
  end if;

  select * into v_act from public.disciplinary_actions where id = p_action_id for update;
  if v_act.id is null then
    raise exception 'Disciplinary action not found' using errcode = 'P0001';
  end if;

  if not public.has_permission(v_act.organization_id, 'discipline.manage', v_act.hostel_id) then
    perform public._forbidden();
  end if;

  if v_act.status <> 'appealed' then
    raise exception 'This disciplinary action has no pending appeal' using errcode = 'P0001';
  end if;

  select * into v_vio from public.rule_violations where id = v_act.violation_id for update;
  v_vio_next := case when p_decision = 'overturned' then 'resolved'::public.violation_status else 'action_taken'::public.violation_status end;

  update public.disciplinary_actions
     set status = p_decision::public.disciplinary_status,
         appeal_decided_by = v_uid,
         appeal_decided_at = now(),
         appeal_decision_notes = nullif(trim(coalesce(p_notes, '')), ''),
         fine_status = case when p_decision = 'overturned' and fine_status = 'pending' then 'waived'::public.fine_billing_status else fine_status end
   where id = v_act.id;

  update public.rule_violations set status = v_vio_next where id = v_vio.id;

  insert into public.violation_history (
    organization_id, hostel_id, violation_id, from_status, to_status, event_summary, actor_id
  ) values (
    v_vio.organization_id, v_vio.hostel_id, v_vio.id, v_vio.status, v_vio_next,
    format('Appeal on %s %s%s', v_act.action_number, p_decision,
      case when nullif(trim(coalesce(p_notes, '')), '') is not null then ': ' || trim(p_notes) else '' end),
    v_uid
  );
end $$;

create or replace function public.complete_disciplinary_action(
  p_action_id uuid,
  p_status    text,
  p_notes     text default null
) returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
  v_act public.disciplinary_actions;
begin
  if p_status not in ('completed', 'waived') then
    raise exception 'Status must be completed or waived' using errcode = 'P0001';
  end if;

  select * into v_act from public.disciplinary_actions where id = p_action_id for update;
  if v_act.id is null then
    raise exception 'Disciplinary action not found' using errcode = 'P0001';
  end if;

  if not public.has_permission(v_act.organization_id, 'discipline.manage', v_act.hostel_id) then
    perform public._forbidden();
  end if;

  update public.disciplinary_actions
     set status = p_status::public.disciplinary_status,
         fine_status = case when p_status = 'waived' and fine_status = 'pending' then 'waived'::public.fine_billing_status else fine_status end
   where id = v_act.id;

  insert into public.violation_history (
    organization_id, hostel_id, violation_id, from_status, to_status, event_summary, actor_id
  )
  select v_act.organization_id, v_act.hostel_id, v_act.violation_id, v.status, v.status,
         format('%s marked %s%s', v_act.action_number, p_status,
           case when nullif(trim(coalesce(p_notes, '')), '') is not null then ': ' || trim(p_notes) else '' end),
         v_uid
  from public.rule_violations v where v.id = v_act.violation_id;
end $$;

-- Sync fine_status to 'paid' when its linked invoice is paid
create or replace function public._sync_discipline_fine_paid()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    update public.disciplinary_actions
       set fine_status = 'paid'
     where invoice_id = new.id and fine_status = 'billed';
  end if;
  return new;
end $$;

create trigger trg_invoice_paid_sync_fine after update of status on public.invoices
  for each row execute function public._sync_discipline_fine_paid();

-- ---------------------------------------------------------------------
-- Compliance Summary & Repeat Offender Register
-- ---------------------------------------------------------------------
create or replace function public.get_compliance_summary(
  p_org       uuid,
  p_hostel_id uuid default null
) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_uid uuid := public._require_uid();
begin
  if p_hostel_id is not null then
    if not (public.has_permission(p_org, 'violations.view', p_hostel_id)
            or public.has_permission(p_org, 'discipline.manage', p_hostel_id)
            or public.has_permission(p_org, 'rules.manage', p_hostel_id)) then
      perform public._forbidden();
    end if;
  elsif not (public.has_permission(p_org, 'violations.view')
             or public.has_permission(p_org, 'discipline.manage')
             or public.has_permission(p_org, 'rules.manage')) then
    perform public._forbidden();
  end if;

  return jsonb_build_object(
    'active_rules', (
      select count(*) from public.hostel_rules hr
      where hr.organization_id = p_org and hr.is_active
        and (p_hostel_id is null or hr.hostel_id is null or hr.hostel_id = p_hostel_id)
    ),
    'open_violations', (
      select count(*) from public.rule_violations rv
      where rv.organization_id = p_org
        and (p_hostel_id is null or rv.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, rv.hostel_id)
        and rv.status in ('reported', 'under_review', 'appealed')
    ),
    'repeat_offenders', (
      select count(distinct rv.resident_id) from public.rule_violations rv
      where rv.organization_id = p_org
        and (p_hostel_id is null or rv.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, rv.hostel_id)
        and rv.status <> 'dismissed'
        and rv.is_repeat_offense
    ),
    'pending_appeals', (
      select count(*) from public.disciplinary_actions da
      where da.organization_id = p_org
        and (p_hostel_id is null or da.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, da.hostel_id)
        and da.status = 'appealed'
    ),
    'pending_fines_amount', (
      select coalesce(sum(da.fine_amount), 0) from public.disciplinary_actions da
      where da.organization_id = p_org
        and (p_hostel_id is null or da.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, da.hostel_id)
        and da.fine_status in ('pending', 'billed')
    ),
    'by_severity', coalesce((
      select jsonb_agg(jsonb_build_object('severity', s.sev, 'count', s.cnt))
      from (
        select severity::text as sev, count(*) as cnt
        from public.rule_violations rv
        where rv.organization_id = p_org
          and (p_hostel_id is null or rv.hostel_id = p_hostel_id)
          and public.has_hostel_access(p_org, rv.hostel_id)
          and rv.status <> 'dismissed'
        group by severity
      ) s
    ), '[]'::jsonb),
    'repeat_register', coalesce((
      select jsonb_agg(jsonb_build_object(
        'resident_id', sub.resident_id,
        'full_name', sub.full_name,
        'resident_code', sub.resident_code,
        'hostel_id', sub.hostel_id,
        'violation_count', sub.cnt,
        'latest_at', sub.latest_at,
        'open_count', sub.open_cnt
      ) order by sub.cnt desc, sub.latest_at desc)
      from (
        select rv.resident_id, r.full_name, r.resident_code, rv.hostel_id,
               count(*) as cnt,
               count(*) filter (where rv.status in ('reported', 'under_review', 'appealed')) as open_cnt,
               max(rv.occurred_at) as latest_at
        from public.rule_violations rv
        join public.residents r on r.id = rv.resident_id
        where rv.organization_id = p_org
          and (p_hostel_id is null or rv.hostel_id = p_hostel_id)
          and public.has_hostel_access(p_org, rv.hostel_id)
          and rv.status <> 'dismissed'
        group by rv.resident_id, r.full_name, r.resident_code, rv.hostel_id
        having count(*) >= 2
      ) sub
    ), '[]'::jsonb)
  );
end $$;

-- ---------------------------------------------------------------------
-- Portals: Resident & Guardian Compliance + Announcements
-- ---------------------------------------------------------------------
create or replace function public.get_resident_compliance()
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_uid uuid := public._require_uid();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'organization_id', r.organization_id,
      'resident_id', r.id,
      'rules', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', hr.id, 'title', hr.title, 'description', hr.description,
          'category', hr.category, 'severity', hr.severity,
          'default_fine_amount', hr.default_fine_amount,
          'requires_acknowledgement', hr.requires_acknowledgement,
          'effective_from', hr.effective_from, 'effective_until', hr.effective_until,
          'acknowledged_at', (select ra.acknowledged_at from public.rule_acknowledgements ra
                              where ra.rule_id = hr.id and ra.resident_id = r.id)
        ) order by hr.effective_from desc, hr.title)
        from public.hostel_rules hr
        where hr.organization_id = r.organization_id and hr.is_active
          and hr.effective_from <= current_date
          and (hr.effective_until is null or hr.effective_until >= current_date)
          and (hr.hostel_id is null or hr.hostel_id = r.hostel_id)
      ), '[]'::jsonb),
      'violations', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', rv.id, 'violation_number', rv.violation_number, 'title', rv.title,
          'description', rv.description, 'severity', rv.severity, 'status', rv.status,
          'occurred_at', rv.occurred_at, 'is_repeat_offense', rv.is_repeat_offense,
          'actions', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', da.id, 'action_number', da.action_number, 'action_type', da.action_type,
              'fine_amount', da.fine_amount, 'fine_status', da.fine_status, 'summary', da.summary,
              'status', da.status, 'appeal_notes', da.appeal_notes, 'appeal_decision_notes', da.appeal_decision_notes,
              'issued_at', da.issued_at
            ) order by da.issued_at desc)
            from public.disciplinary_actions da where da.violation_id = rv.id
          ), '[]'::jsonb)
        ) order by rv.occurred_at desc)
        from public.rule_violations rv where rv.resident_id = r.id
      ), '[]'::jsonb),
      'announcements', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', a.id, 'title', a.title, 'body', a.body, 'category', a.category,
          'priority', a.priority, 'is_pinned', a.is_pinned, 'published_at', a.published_at
        ) order by a.is_pinned desc, a.published_at desc)
        from public.announcements a
        where a.organization_id = r.organization_id and a.is_published
          and a.published_at <= now()
          and (a.expires_at is null or a.expires_at > now())
          and (a.hostel_id is null or a.hostel_id = r.hostel_id)
          and a.target_audience in ('all', 'residents')
      ), '[]'::jsonb)
    ))
    from public.residents r
    where r.user_id = v_uid and public.is_assigned_resident(r.id)
  ), '[]'::jsonb);
end $$;

create or replace function public.get_guardian_compliance()
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_uid uuid := public._require_uid();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'resident_id', r.id,
      'organization_id', r.organization_id,
      'full_name', r.full_name,
      'violations', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', rv.id, 'violation_number', rv.violation_number, 'title', rv.title,
          'severity', rv.severity, 'status', rv.status, 'occurred_at', rv.occurred_at,
          'guardian_alerted_at', rv.guardian_alerted_at, 'is_repeat_offense', rv.is_repeat_offense,
          'actions', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', da.id, 'action_number', da.action_number, 'action_type', da.action_type,
              'fine_amount', da.fine_amount, 'fine_status', da.fine_status, 'summary', da.summary,
              'status', da.status
            ) order by da.issued_at desc)
            from public.disciplinary_actions da where da.violation_id = rv.id
          ), '[]'::jsonb)
        ) order by rv.occurred_at desc)
        from public.rule_violations rv where rv.resident_id = r.id
      ), '[]'::jsonb),
      'announcements', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', a.id, 'title', a.title, 'body', a.body, 'category', a.category,
          'priority', a.priority, 'is_pinned', a.is_pinned, 'published_at', a.published_at
        ) order by a.is_pinned desc, a.published_at desc)
        from public.announcements a
        where a.organization_id = r.organization_id and a.is_published
          and a.published_at <= now()
          and (a.expires_at is null or a.expires_at > now())
          and (a.hostel_id is null or a.hostel_id = r.hostel_id)
          and a.target_audience in ('all', 'guardians')
      ), '[]'::jsonb)
    ))
    from public.residents r
    where r.status <> 'left' and public.is_linked_guardian(r.id, true)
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
