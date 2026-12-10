-- =====================================================================
-- HostelHub · Guardian Portal Enhancements
-- 1) Track hostel-out requests outside default operating/curfew timings
--    and allow verified guardians to explicitly approve them.
-- 2) Return detailed attendance logs, 30-day summary, exceptions, and
--    hostel operating hours to verified guardians.
-- 3) Return defaulter alerts, escalation status, reminders, and itemized
--    late/due fees in get_guardian_finance().
-- =====================================================================

alter table public.leave_requests
  add column if not exists outside_default_timings boolean not null default false,
  add column if not exists timing_note text,
  add column if not exists guardian_timing_approved boolean not null default false;

-- Evaluates departure & expected return against hostel_operating_hours in the org timezone.
-- Falls back to default gate window (06:00 - 22:00) when operating hours are not yet configured for a weekday.
create or replace function public._evaluate_hostel_out_timing(
  p_org       uuid,
  p_hostel_id uuid,
  p_dep       timestamptz,
  p_ret       timestamptz
) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_tz       text := 'Asia/Kolkata';
  v_dep_loc  timestamp;
  v_ret_loc  timestamp;
  v_dep_h    public.hostel_operating_hours;
  v_ret_h    public.hostel_operating_hours;
  v_open     time;
  v_cutoff   time;
  v_reasons  text[] := '{}';
begin
  select coalesce(nullif(trim(timezone), ''), 'Asia/Kolkata') into v_tz
  from public.organization_settings where organization_id = p_org;

  v_dep_loc := p_dep at time zone v_tz;
  v_ret_loc := p_ret at time zone v_tz;

  -- Check departure timing
  select * into v_dep_h from public.hostel_operating_hours
  where hostel_id = p_hostel_id and day_of_week = extract(dow from v_dep_loc)::int;

  if v_dep_h.id is not null then
    if v_dep_h.is_closed then
      v_reasons := array_append(v_reasons, 'Departure falls on a closed hostel day');
    else
      v_open := v_dep_h.opens_at;
      v_cutoff := coalesce(v_dep_h.curfew_at, v_dep_h.closes_at);
      if v_open is not null and v_dep_loc::time < v_open then
        v_reasons := array_append(v_reasons, format('Departure (%s) is before gate opens (%s)', to_char(v_dep_loc, 'HH24:MI'), to_char(v_open, 'HH24:MI')));
      elsif v_cutoff is not null and v_dep_loc::time > v_cutoff then
        v_reasons := array_append(v_reasons, format('Departure (%s) is after default closing/curfew (%s)', to_char(v_dep_loc, 'HH24:MI'), to_char(v_cutoff, 'HH24:MI')));
      end if;
    end if;
  else
    if v_dep_loc::time < time '06:00' or v_dep_loc::time > time '22:00' then
      v_reasons := array_append(v_reasons, format('Departure (%s) is outside default hours (06:00–22:00)', to_char(v_dep_loc, 'HH24:MI')));
    end if;
  end if;

  -- Check expected return timing
  select * into v_ret_h from public.hostel_operating_hours
  where hostel_id = p_hostel_id and day_of_week = extract(dow from v_ret_loc)::int;

  if v_ret_h.id is not null then
    if v_ret_h.is_closed then
      v_reasons := array_append(v_reasons, 'Expected return falls on a closed hostel day');
    else
      v_open := v_ret_h.opens_at;
      v_cutoff := coalesce(v_ret_h.curfew_at, v_ret_h.closes_at);
      if v_open is not null and v_ret_loc::time < v_open then
        v_reasons := array_append(v_reasons, format('Expected return (%s) is before gate opens (%s)', to_char(v_ret_loc, 'HH24:MI'), to_char(v_open, 'HH24:MI')));
      elsif v_cutoff is not null and v_ret_loc::time > v_cutoff then
        v_reasons := array_append(v_reasons, format('Expected return (%s) is after default closing/curfew (%s)', to_char(v_ret_loc, 'HH24:MI'), to_char(v_cutoff, 'HH24:MI')));
      end if;
    end if;
  else
    if v_ret_loc::time < time '06:00' or v_ret_loc::time > time '22:00' then
      v_reasons := array_append(v_reasons, format('Expected return (%s) is outside default hours (06:00–22:00)', to_char(v_ret_loc, 'HH24:MI')));
    end if;
  end if;

  return jsonb_build_object(
    'outside', coalesce(array_length(v_reasons, 1), 0) > 0,
    'note', nullif(array_to_string(v_reasons, ' · '), '')
  );
end $$;

-- Update submit_leave_request to detect and record outside-default-timings requests.
create or replace function public.submit_leave_request(
  p_resident_id          uuid,
  p_leave_type           public.leave_type,
  p_reason               text,
  p_destination          text,
  p_departure_time       timestamptz,
  p_expected_return      timestamptz,
  p_contact_during_leave text,
  p_supporting_doc_path  text default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid    uuid := public._require_uid();
  v_res    public.residents;
  v_req    public.leave_requests;
  v_timing jsonb;
begin
  select * into v_res from public.residents where id = p_resident_id;
  if v_res.id is null then
    raise exception 'Resident not found' using errcode = 'P0001';
  end if;
  if v_res.status <> 'active' then
    raise exception 'Only active residents can apply for leave' using errcode = 'P0001';
  end if;

  if not (public.is_assigned_resident(v_res.id)
          or public.has_permission(v_res.organization_id, 'leave.approve', v_res.hostel_id)) then
    perform public._forbidden();
  end if;

  if p_expected_return <= p_departure_time then
    raise exception 'Expected return time must be after departure time' using errcode = 'P0001';
  end if;

  if p_supporting_doc_path is not null and not (p_supporting_doc_path like v_res.organization_id::text || '/' || v_res.id::text || '/leave/%') then
    raise exception 'Invalid supporting document path' using errcode = 'P0001';
  end if;

  v_timing := public._evaluate_hostel_out_timing(v_res.organization_id, v_res.hostel_id, p_departure_time, p_expected_return);

  insert into public.leave_requests (
    organization_id, hostel_id, resident_id, leave_type, reason, destination,
    departure_time, expected_return, contact_during_leave, supporting_doc_path,
    outside_default_timings, timing_note, status, submitted_by
  ) values (
    v_res.organization_id, v_res.hostel_id, v_res.id, p_leave_type, trim(p_reason), trim(p_destination),
    p_departure_time, p_expected_return, trim(p_contact_during_leave), p_supporting_doc_path,
    coalesce((v_timing ->> 'outside')::boolean, false), v_timing ->> 'note', 'pending_guardian', v_uid
  )
  returning * into v_req;

  return jsonb_build_object(
    'id', v_req.id,
    'request_number', v_req.request_number,
    'status', v_req.status,
    'outside_default_timings', v_req.outside_default_timings,
    'timing_note', v_req.timing_note
  );
end $$;

-- Drop prior 3-arg overload so default 4th argument never creates ambiguous overload calls.
drop function if exists public.decide_leave_guardian(uuid, public.approval_decision, text);

-- Allow verified guardians (with can_approve_leave) to explicitly approve outside-default-timings requests.
create or replace function public.decide_leave_guardian(
  p_leave_request_id        uuid,
  p_decision                public.approval_decision,
  p_remarks                 text default null,
  p_approve_outside_timings boolean default true
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid              uuid := public._require_uid();
  v_lr               public.leave_requests;
  v_guardian_id      uuid;
  v_can_approve      boolean;
  v_next_status      public.leave_status;
  v_timing_approved  boolean := false;
  v_final_remarks    text;
begin
  select * into v_lr from public.leave_requests where id = p_leave_request_id for update;
  if v_lr.id is null then
    raise exception 'Leave request not found' using errcode = 'P0001';
  end if;

  if not public.is_linked_guardian(v_lr.resident_id, true) then
    perform public._forbidden('Only a verified linked guardian can approve or reject this request');
  end if;

  select g.id, rg.can_approve_leave into v_guardian_id, v_can_approve
  from public.resident_guardians rg
  join public.guardians g on g.id = rg.guardian_id
  where rg.resident_id = v_lr.resident_id and g.user_id = v_uid and g.verification_status = 'verified'
  limit 1;

  if not coalesce(v_can_approve, false) then
    perform public._forbidden('Leave approval is disabled for your guardian link');
  end if;

  if v_lr.status <> 'pending_guardian' then
    raise exception 'Leave request is no longer awaiting guardian approval (status: %)', v_lr.status using errcode = 'P0001';
  end if;

  if p_decision = 'approved' and v_lr.outside_default_timings then
    if not coalesce(p_approve_outside_timings, false) then
      raise exception 'Confirm approval for hostel exit/return outside default timings' using errcode = 'P0001';
    end if;
    v_timing_approved := true;
  end if;

  v_next_status := case when p_decision = 'approved' then 'pending_warden' else 'rejected' end;
  v_final_remarks := nullif(trim(coalesce(p_remarks, '')), '');
  if v_timing_approved then
    v_final_remarks := trim(both ' · ' from concat_ws(' · ', 'Approved outside default hostel timings', v_final_remarks));
  end if;

  insert into public.leave_approvals (
    organization_id, hostel_id, leave_request_id, stage, decision, actor_user_id, guardian_id, remarks
  ) values (
    v_lr.organization_id, v_lr.hostel_id, v_lr.id, 'guardian', p_decision, v_uid, v_guardian_id, v_final_remarks
  );

  update public.leave_requests
     set status = v_next_status,
         guardian_decided_at = now(),
         guardian_timing_approved = v_timing_approved,
         rejected_reason = case when p_decision = 'rejected' then v_final_remarks else rejected_reason end
   where id = v_lr.id;

  return jsonb_build_object(
    'id', v_lr.id,
    'status', v_next_status,
    'guardian_timing_approved', v_timing_approved
  );
end $$;

-- Update get_guardian_finance() with defaulter alerts, escalation, and itemized due/late fees.
create or replace function public.get_guardian_finance()
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_uid uuid := public._require_uid();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'resident_id', r.id,
      'organization_id', r.organization_id,
      'full_name', r.full_name,
      'hostel_name', (select h.name from public.hostels h where h.id = r.hostel_id),
      'outstanding', (select coalesce(sum(balance), 0) from public.invoices where resident_id = r.id and status in ('issued', 'partially_paid', 'overdue')),
      'overdue', (select coalesce(sum(balance), 0) from public.invoices where resident_id = r.id and status = 'overdue'),
      'late_fees_due', (select coalesce(sum(late_fee_total), 0) from public.invoices where resident_id = r.id and status in ('issued', 'partially_paid', 'overdue')),
      'late_fees_all_time', (select coalesce(sum(late_fee_total), 0) from public.invoices where resident_id = r.id and status <> 'cancelled'),
      'overdue_invoices_count', (select count(*) from public.invoices where resident_id = r.id and status = 'overdue'),
      'days_overdue', (select coalesce(max(greatest(0, current_date - due_date)), 0) from public.invoices where resident_id = r.id and status = 'overdue'),
      'is_defaulter', exists (select 1 from public.invoices where resident_id = r.id and status = 'overdue'),
      'escalation', coalesce((select max(escalation)::text from public.invoices where resident_id = r.id and status = 'overdue'), 'none'),
      'last_reminder_at', (select max(last_reminder_at) from public.invoices where resident_id = r.id and status in ('issued', 'partially_paid', 'overdue')),
      'reminder_count', (select coalesce(sum(reminder_count), 0) from public.invoices where resident_id = r.id and status = 'overdue'),
      'next_due_date', (select min(due_date) from public.invoices where resident_id = r.id and status in ('issued', 'partially_paid', 'overdue')),
      'last_payment', (select jsonb_build_object('amount', amount, 'paid_on', paid_on, 'receipt_number', receipt_number)
                       from public.payments where resident_id = r.id and status = 'completed' and purpose = 'invoice'
                       order by paid_on desc, created_at desc limit 1),
      'due_invoices', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', i.id,
          'invoice_number', i.invoice_number,
          'status', i.status,
          'issue_date', i.issue_date,
          'due_date', i.due_date,
          'subtotal', i.subtotal,
          'discount_total', i.discount_total,
          'tax_total', i.tax_total,
          'late_fee_total', i.late_fee_total,
          'total', i.total,
          'amount_paid', i.amount_paid,
          'balance', i.balance,
          'days_overdue', case when i.status = 'overdue' then greatest(0, current_date - i.due_date) else 0 end,
          'escalation', i.escalation,
          'last_reminder_at', i.last_reminder_at,
          'reminder_count', i.reminder_count,
          'items', coalesce((
            select jsonb_agg(jsonb_build_object(
              'description', ii.description,
              'kind', ii.kind,
              'amount', ii.amount
            ) order by ii.sort_order, ii.created_at)
            from public.invoice_items ii where ii.invoice_id = i.id
          ), '[]'::jsonb)
        ) order by (i.status = 'overdue') desc, i.due_date asc)
        from public.invoices i
        where i.resident_id = r.id and (i.status in ('issued', 'partially_paid', 'overdue') or i.late_fee_total > 0)
      ), '[]'::jsonb)
    ))
    from public.residents r
    where r.status <> 'left' and public.is_linked_guardian(r.id, true)
  ), '[]'::jsonb);
end $$;

revoke execute on function public._evaluate_hostel_out_timing(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public._evaluate_hostel_out_timing(uuid, uuid, timestamptz, timestamptz) to service_role;
grant execute on function public.submit_leave_request(uuid, public.leave_type, text, text, timestamptz, timestamptz, text, text) to authenticated, service_role;
grant execute on function public.decide_leave_guardian(uuid, public.approval_decision, text, boolean) to authenticated, service_role;
grant execute on function public.get_guardian_finance() to authenticated, service_role;
grant execute on function public.get_guardian_attendance_leave() to authenticated, service_role;

-- Update get_guardian_attendance_leave() with full attendance, summary, exceptions, operating hours & timing flags.
create or replace function public.get_guardian_attendance_leave()
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_uid uuid := public._require_uid();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'resident_id', r.id,
      'organization_id', r.organization_id,
      'hostel_id', r.hostel_id,
      'hostel_name', (select h.name from public.hostels h where h.id = r.hostel_id),
      'full_name', r.full_name,
      'presence', (
        select jsonb_build_object(
          'status', rp.status,
          'last_event_type', rp.last_event_type,
          'last_event_at', rp.last_event_at,
          'expected_return_at', rp.expected_return_at
        )
        from public.resident_presence rp where rp.resident_id = r.id
      ),
      'operating_hours', coalesce((
        select jsonb_agg(jsonb_build_object(
          'day_of_week', oh.day_of_week,
          'opens_at', oh.opens_at,
          'closes_at', oh.closes_at,
          'curfew_at', oh.curfew_at,
          'is_closed', oh.is_closed
        ) order by oh.day_of_week)
        from public.hostel_operating_hours oh where oh.hostel_id = r.hostel_id
      ), '[]'::jsonb),
      'attendance_summary', jsonb_build_object(
        'check_ins_30d', (select count(*) from public.attendance_logs where resident_id = r.id and event_type = 'check_in' and event_time >= now() - interval '30 days'),
        'check_outs_30d', (select count(*) from public.attendance_logs where resident_id = r.id and event_type = 'check_out' and event_time >= now() - interval '30 days'),
        'late_returns_30d', (select count(*) from public.attendance_exceptions where resident_id = r.id and exception_type in ('late_return', 'overdue_return', 'curfew_breach') and created_at >= now() - interval '30 days'),
        'open_exceptions', (select count(*) from public.attendance_exceptions where resident_id = r.id and status = 'open')
      ),
      'recent_logs', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', l.id, 'event_type', l.event_type, 'event_time', l.event_time,
          'recording_method', l.recording_method, 'remarks', l.remarks
        ) order by l.event_time desc)
        from (select * from public.attendance_logs where resident_id = r.id order by event_time desc limit 20) l
      ), '[]'::jsonb),
      'attendance_exceptions', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', ex.id, 'exception_type', ex.exception_type, 'status', ex.status,
          'details', ex.details, 'resolution_notes', ex.resolution_notes, 'occurred_at', ex.created_at
        ) order by ex.created_at desc)
        from (select * from public.attendance_exceptions where resident_id = r.id order by created_at desc limit 10) ex
      ), '[]'::jsonb),
      'leave_requests', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', lr.id, 'request_number', lr.request_number, 'leave_type', lr.leave_type,
          'reason', lr.reason, 'destination', lr.destination,
          'departure_time', lr.departure_time, 'expected_return', lr.expected_return,
          'contact_during_leave', lr.contact_during_leave, 'supporting_doc_path', lr.supporting_doc_path,
          'outside_default_timings', lr.outside_default_timings,
          'timing_note', lr.timing_note,
          'guardian_timing_approved', lr.guardian_timing_approved,
          'status', lr.status, 'rejected_reason', lr.rejected_reason, 'created_at', lr.created_at,
          'outpass_code', (select op.outpass_code from public.outpasses op where op.leave_request_id = lr.id),
          'outpass_status', (select op.status from public.outpasses op where op.leave_request_id = lr.id)
        ) order by lr.created_at desc)
        from (select * from public.leave_requests where resident_id = r.id order by created_at desc limit 20) lr
      ), '[]'::jsonb)
    ))
    from public.residents r
    where r.status <> 'left' and public.is_linked_guardian(r.id, true)
  ), '[]'::jsonb);
end $$;

revoke execute on function public._evaluate_hostel_out_timing(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public._evaluate_hostel_out_timing(uuid, uuid, timestamptz, timestamptz) to service_role;
grant execute on function public.submit_leave_request(uuid, public.leave_type, text, text, timestamptz, timestamptz, text, text) to authenticated, service_role;
grant execute on function public.decide_leave_guardian(uuid, public.approval_decision, text, boolean) to authenticated, service_role;
grant execute on function public.get_guardian_finance() to authenticated, service_role;
grant execute on function public.get_guardian_attendance_leave() to authenticated, service_role;
