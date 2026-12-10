-- =====================================================================
-- HostelHub · Phase 5 · Attendance, QR Scanning, Leave & Outpass RPCs
-- =====================================================================

-- ---------------------------------------------------------------------
-- Internal transactional attendance recorder
-- ---------------------------------------------------------------------
create or replace function public._record_attendance_tx(
  p_org         uuid,
  p_resident_id uuid,
  p_event_type  public.attendance_event_type,
  p_method      public.attendance_recording_method,
  p_device_id   uuid,
  p_outpass_id  uuid,
  p_remarks     text,
  p_actor       uuid
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_now          timestamptz := now();
  v_res          public.residents;
  v_pres         public.resident_presence;
  v_log_id       uuid;
  v_op_id        uuid := p_outpass_id;
  v_op           public.outpasses;
  v_lr           public.leave_requests;
  v_was_late     boolean := false;
  v_late_mins    integer := 0;
  v_completed_op uuid := null;
  v_expected_ret timestamptz := null;
begin
  select * into v_res from public.residents
  where id = p_resident_id and organization_id = p_org
  for update;

  if v_res.id is null then
    raise exception 'Resident not found in this organization' using errcode = 'P0001';
  end if;
  if v_res.status = 'left' then
    raise exception 'Cannot record attendance for a resident who has moved out' using errcode = 'P0001';
  end if;
  if v_res.status = 'inactive' and p_event_type = 'check_out' then
    raise exception 'Resident is inactive' using errcode = 'P0001';
  end if;

  if p_device_id is not null then
    update public.entry_exit_devices
       set last_seen_at = v_now
     where id = p_device_id and organization_id = p_org and hostel_id = v_res.hostel_id and is_active;
    if not found then
      raise exception 'Device is not active for this hostel branch' using errcode = 'P0001';
    end if;
  end if;

  insert into public.resident_presence (resident_id, organization_id, hostel_id, status)
  values (v_res.id, v_res.organization_id, v_res.hostel_id, 'inside')
  on conflict (resident_id) do nothing;

  select * into v_pres from public.resident_presence
  where resident_id = v_res.id
  for update;

  if p_event_type = 'check_in' and v_pres.status = 'inside' then
    raise exception 'Resident is already checked in (inside)' using errcode = 'P0001';
  end if;
  if p_event_type = 'check_out' and v_pres.status = 'outside' then
    raise exception 'Resident is already checked out (outside)' using errcode = 'P0001';
  end if;

  if p_event_type = 'check_in' and v_op_id is null then
    v_op_id := v_pres.active_outpass_id;
  end if;

  insert into public.attendance_logs (
    organization_id, hostel_id, resident_id, event_type, event_time,
    recorded_by, recording_method, device_id, outpass_id, remarks
  ) values (
    v_res.organization_id, v_res.hostel_id, v_res.id, p_event_type, v_now,
    p_actor, p_method, p_device_id, v_op_id, nullif(trim(coalesce(p_remarks, '')), '')
  )
  returning id into v_log_id;

  if p_event_type = 'check_in' then
    if v_op_id is not null then
      select * into v_op from public.outpasses where id = v_op_id for update;
      if v_op.id is not null and v_op.status = 'used_exit' then
        select * into v_lr from public.leave_requests where id = v_op.leave_request_id for update;
        v_was_late := v_now > v_lr.expected_return;
        v_late_mins := greatest(0, floor(extract(epoch from (v_now - v_lr.expected_return)) / 60)::int);

        insert into public.leave_return_records (
          organization_id, hostel_id, leave_request_id, outpass_id, resident_id,
          expected_return, actual_return, was_late, late_minutes, recorded_by, remarks
        ) values (
          v_res.organization_id, v_res.hostel_id, v_lr.id, v_op.id, v_res.id,
          v_lr.expected_return, v_now, v_was_late, v_late_mins, p_actor,
          nullif(trim(coalesce(p_remarks, '')), '')
        ) on conflict (outpass_id) do nothing;

        update public.outpasses
           set status = 'completed', return_logged_at = v_now, return_logged_by = p_actor
         where id = v_op.id;

        update public.leave_requests
           set status = 'completed'
         where id = v_lr.id and status in ('approved', 'overdue_return');

        if v_was_late then
          insert into public.attendance_exceptions (
            organization_id, hostel_id, resident_id, leave_request_id, outpass_id, attendance_log_id,
            exception_type, severity, details
          ) values (
            v_res.organization_id, v_res.hostel_id, v_res.id, v_lr.id, v_op.id, v_log_id,
            'late_return',
            case when v_late_mins > 120 then 'critical'::public.exception_severity else 'warning'::public.exception_severity end,
            format('Returned %s minute(s) after expected return (%s)', v_late_mins, to_char(v_lr.expected_return, 'YYYY-MM-DD HH24:MI TZ'))
          );
        end if;

        v_completed_op := v_op.id;
      end if;
    end if;

    update public.resident_presence
       set hostel_id = v_res.hostel_id,
           status = 'inside',
           last_event_type = 'check_in',
           last_event_at = v_now,
           last_event_id = v_log_id,
           active_outpass_id = null,
           expected_return_at = null
     where resident_id = v_res.id;
  else
    if v_op_id is not null then
      select expected_return into v_expected_ret
      from public.leave_requests lr
      join public.outpasses op on op.leave_request_id = lr.id
      where op.id = v_op_id;
    end if;

    update public.resident_presence
       set hostel_id = v_res.hostel_id,
           status = 'outside',
           last_event_type = 'check_out',
           last_event_at = v_now,
           last_event_id = v_log_id,
           active_outpass_id = v_op_id,
           expected_return_at = v_expected_ret
     where resident_id = v_res.id;
  end if;

  return jsonb_build_object(
    'log_id', v_log_id,
    'resident_id', v_res.id,
    'hostel_id', v_res.hostel_id,
    'event_type', p_event_type,
    'event_time', v_now,
    'presence_status', case when p_event_type = 'check_in' then 'inside' else 'outside' end,
    'was_late', v_was_late,
    'late_minutes', v_late_mins,
    'completed_outpass_id', v_completed_op
  );
end $$;

-- ---------------------------------------------------------------------
-- Manual / direct attendance entry
-- ---------------------------------------------------------------------
create or replace function public.record_attendance(
  p_org         uuid,
  p_resident_id uuid,
  p_event_type  public.attendance_event_type,
  p_method      public.attendance_recording_method default 'manual',
  p_device_id   uuid default null,
  p_remarks     text default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid    uuid := public._require_uid();
  v_hostel uuid;
begin
  if p_method = 'system' then
    raise exception 'Invalid recording method' using errcode = 'P0001';
  end if;

  select hostel_id into v_hostel from public.residents
  where id = p_resident_id and organization_id = p_org;
  if v_hostel is null then
    raise exception 'Resident not found in this organization' using errcode = 'P0001';
  end if;

  if not public.has_permission(p_org, 'attendance.record', v_hostel) then
    perform public._forbidden('You do not have permission to record attendance for this branch');
  end if;

  return public._record_attendance_tx(p_org, p_resident_id, p_event_type, p_method, p_device_id, null, p_remarks, v_uid);
end $$;

-- ---------------------------------------------------------------------
-- Unified gate QR scanner (resident QR or outpass QR)
-- ---------------------------------------------------------------------
create or replace function public.scan_qr_gate(
  p_org       uuid,
  p_qr_token  text,
  p_action    text default 'auto',
  p_device_id uuid default null,
  p_remarks   text default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid        uuid := public._require_uid();
  v_token      text := trim(coalesce(p_qr_token, ''));
  v_qr         public.resident_qr_codes;
  v_op         public.outpasses;
  v_lr         public.leave_requests;
  v_res        public.residents;
  v_pres       public.resident_presence;
  v_event      public.attendance_event_type;
  v_tx         jsonb;
  v_room       text;
  v_scan_kind  text;
  v_op_code    text := null;
begin
  if v_token = '' then
    raise exception 'Enter or scan a QR token' using errcode = 'P0001';
  end if;
  if p_action not in ('auto', 'check_in', 'check_out') then
    raise exception 'Invalid scan action' using errcode = 'P0001';
  end if;

  -- 1. Try active resident QR code
  select * into v_qr from public.resident_qr_codes
  where token = v_token and organization_id = p_org and is_active;

  if v_qr.id is not null then
    select * into v_res from public.residents where id = v_qr.resident_id;
    if not public.has_permission(p_org, 'attendance.record', v_res.hostel_id) then
      perform public._forbidden('You do not have permission to record attendance for this branch');
    end if;

    select * into v_pres from public.resident_presence where resident_id = v_res.id;
    if p_action = 'auto' then
      v_event := case when coalesce(v_pres.status, 'inside') = 'inside' then 'check_out' else 'check_in' end;
    else
      v_event := p_action::public.attendance_event_type;
    end if;

    v_tx := public._record_attendance_tx(p_org, v_res.id, v_event, 'qr_scan', p_device_id, null, p_remarks, v_uid);
    v_scan_kind := 'resident_qr';
  else
    -- 2. Try outpass QR token
    select * into v_op from public.outpasses
    where qr_token = v_token and organization_id = p_org
    for update;

    if v_op.id is null then
      raise exception 'Invalid or unrecognized QR code for this organization' using errcode = 'P0001';
    end if;

    select * into v_res from public.residents where id = v_op.resident_id;
    if not (public.has_permission(p_org, 'outpass.verify', v_res.hostel_id)
            or public.has_permission(p_org, 'attendance.record', v_res.hostel_id)) then
      perform public._forbidden('You do not have permission to verify outpasses for this branch');
    end if;

    select * into v_lr from public.leave_requests where id = v_op.leave_request_id for update;

    if v_op.status = 'revoked' then
      raise exception 'Outpass % has been revoked', v_op.outpass_code using errcode = 'P0001';
    elsif v_op.status = 'expired' then
      raise exception 'Outpass % has expired', v_op.outpass_code using errcode = 'P0001';
    elsif v_op.status = 'completed' then
      raise exception 'Outpass % has already been completed', v_op.outpass_code using errcode = 'P0001';
    elsif v_op.status = 'active' then
      if p_action = 'check_in' then
        raise exception 'Outpass % has not been used for exit yet', v_op.outpass_code using errcode = 'P0001';
      end if;
      if v_lr.status <> 'approved' then
        raise exception 'Leave request % is not approved (status: %)', v_lr.request_number, v_lr.status using errcode = 'P0001';
      end if;
      if now() > v_op.valid_until then
        raise exception 'Outpass % expired at %', v_op.outpass_code, to_char(v_op.valid_until, 'YYYY-MM-DD HH24:MI') using errcode = 'P0001';
      end if;
      if now() < v_op.valid_from - interval '2 hours' then
        raise exception 'Outpass % is not valid until %', v_op.outpass_code, to_char(v_op.valid_from, 'YYYY-MM-DD HH24:MI') using errcode = 'P0001';
      end if;

      update public.outpasses
         set status = 'used_exit', exit_logged_at = now(), exit_logged_by = v_uid
       where id = v_op.id;

      v_tx := public._record_attendance_tx(
        p_org, v_res.id, 'check_out', 'outpass_qr', p_device_id, v_op.id,
        coalesce(nullif(trim(coalesce(p_remarks, '')), ''), 'Gate exit verified on ' || v_op.outpass_code),
        v_uid
      );
    elsif v_op.status = 'used_exit' then
      if p_action = 'check_out' then
        raise exception 'Outpass % was already used for exit', v_op.outpass_code using errcode = 'P0001';
      end if;
      v_tx := public._record_attendance_tx(
        p_org, v_res.id, 'check_in', 'outpass_qr', p_device_id, v_op.id,
        coalesce(nullif(trim(coalesce(p_remarks, '')), ''), 'Gate return on ' || v_op.outpass_code),
        v_uid
      );
    end if;

    v_scan_kind := 'outpass_qr';
    v_op_code := v_op.outpass_code;
  end if;

  select 'Room ' || ro.room_number || ' · Bed ' || b.label into v_room
  from public.bed_allocations a
  join public.beds b on b.id = a.bed_id
  join public.rooms ro on ro.id = b.room_id
  where a.resident_id = v_res.id and a.status = 'active';

  return v_tx || jsonb_build_object(
    'scan_kind', v_scan_kind,
    'outpass_code', v_op_code,
    'resident_name', v_res.full_name,
    'resident_code', v_res.resident_code,
    'photo_path', v_res.photo_path,
    'room', v_room
  );
end $$;

-- ---------------------------------------------------------------------
-- Rotate resident QR token
-- ---------------------------------------------------------------------
create or replace function public.rotate_resident_qr(p_resident_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid   uuid := public._require_uid();
  v_res   public.residents;
  v_token text := 'HHRES-' || encode(gen_random_bytes(16), 'hex');
  v_id    uuid;
begin
  select * into v_res from public.residents where id = p_resident_id;
  if v_res.id is null then
    raise exception 'Resident not found' using errcode = 'P0001';
  end if;

  if not (public.is_assigned_resident(v_res.id)
          or public.has_permission(v_res.organization_id, 'residents.manage', v_res.hostel_id)
          or public.has_permission(v_res.organization_id, 'attendance.record', v_res.hostel_id)) then
    perform public._forbidden();
  end if;

  update public.resident_qr_codes
     set is_active = false, rotated_at = now()
   where resident_id = v_res.id and is_active;

  insert into public.resident_qr_codes (organization_id, resident_id, token, is_active, created_by)
  values (v_res.organization_id, v_res.id, v_token, true, v_uid)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'token', v_token);
end $$;

-- ---------------------------------------------------------------------
-- Warden presence correction & exception management
-- ---------------------------------------------------------------------
create or replace function public.correct_resident_presence(
  p_resident_id    uuid,
  p_new_status     public.presence_status,
  p_reason         text,
  p_corrected_time timestamptz default now()
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid    uuid := public._require_uid();
  v_res    public.residents;
  v_pres   public.resident_presence;
  v_event  public.attendance_event_type;
  v_log_id uuid;
  v_corr   uuid;
begin
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Provide a reason for the attendance correction' using errcode = 'P0001';
  end if;

  select * into v_res from public.residents where id = p_resident_id for update;
  if v_res.id is null then
    raise exception 'Resident not found' using errcode = 'P0001';
  end if;

  if not (public.has_permission(v_res.organization_id, 'leave.approve', v_res.hostel_id)
          or public.has_permission(v_res.organization_id, 'residents.manage', v_res.hostel_id)) then
    perform public._forbidden('You do not have permission to correct attendance for this branch');
  end if;

  insert into public.resident_presence (resident_id, organization_id, hostel_id, status)
  values (v_res.id, v_res.organization_id, v_res.hostel_id, 'inside')
  on conflict (resident_id) do nothing;

  select * into v_pres from public.resident_presence where resident_id = v_res.id for update;
  if v_pres.status = p_new_status then
    raise exception 'Resident is already marked %', p_new_status using errcode = 'P0001';
  end if;

  v_event := case when p_new_status = 'inside' then 'check_in' else 'check_out' end;

  insert into public.attendance_logs (
    organization_id, hostel_id, resident_id, event_type, event_time,
    recorded_by, recording_method, remarks
  ) values (
    v_res.organization_id, v_res.hostel_id, v_res.id, v_event, coalesce(p_corrected_time, now()),
    v_uid, 'manual', 'Correction: ' || trim(p_reason)
  )
  returning id into v_log_id;

  insert into public.attendance_corrections (
    organization_id, hostel_id, resident_id, attendance_log_id,
    previous_status, new_status, corrected_time, reason, corrected_by
  ) values (
    v_res.organization_id, v_res.hostel_id, v_res.id, v_log_id,
    v_pres.status, p_new_status, coalesce(p_corrected_time, now()), trim(p_reason), v_uid
  )
  returning id into v_corr;

  update public.resident_presence
     set status = p_new_status,
         last_event_type = v_event,
         last_event_at = coalesce(p_corrected_time, now()),
         last_event_id = v_log_id,
         active_outpass_id = case when p_new_status = 'inside' then null else active_outpass_id end,
         expected_return_at = case when p_new_status = 'inside' then null else expected_return_at end
   where resident_id = v_res.id;

  return jsonb_build_object('correction_id', v_corr, 'log_id', v_log_id, 'status', p_new_status);
end $$;

create or replace function public.report_attendance_exception(
  p_org            uuid,
  p_resident_id    uuid,
  p_exception_type public.attendance_exception_type,
  p_severity       public.exception_severity default 'warning',
  p_details        text default null
) returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
  v_res public.residents;
  v_id  uuid;
begin
  select * into v_res from public.residents where id = p_resident_id and organization_id = p_org;
  if v_res.id is null then
    raise exception 'Resident not found in this organization' using errcode = 'P0001';
  end if;

  if not (public.has_permission(p_org, 'attendance.record', v_res.hostel_id)
          or public.has_permission(p_org, 'leave.approve', v_res.hostel_id)) then
    perform public._forbidden();
  end if;

  insert into public.attendance_exceptions (
    organization_id, hostel_id, resident_id, exception_type, severity, details
  ) values (
    p_org, v_res.hostel_id, v_res.id, p_exception_type, p_severity, nullif(trim(coalesce(p_details, '')), '')
  )
  returning id into v_id;

  return v_id;
end $$;

create or replace function public.resolve_attendance_exception(
  p_exception_id uuid,
  p_status       public.exception_status,
  p_notes        text default null
) returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
  v_ex  public.attendance_exceptions;
begin
  select * into v_ex from public.attendance_exceptions where id = p_exception_id for update;
  if v_ex.id is null then
    raise exception 'Exception not found' using errcode = 'P0001';
  end if;

  if not (public.has_permission(v_ex.organization_id, 'leave.approve', v_ex.hostel_id)
          or public.has_permission(v_ex.organization_id, 'attendance.record', v_ex.hostel_id)) then
    perform public._forbidden();
  end if;

  update public.attendance_exceptions
     set status = p_status,
         resolved_by = case when p_status = 'resolved' then v_uid else resolved_by end,
         resolved_at = case when p_status = 'resolved' then now() else resolved_at end,
         resolution_notes = coalesce(nullif(trim(coalesce(p_notes, '')), ''), resolution_notes)
   where id = v_ex.id;
end $$;

-- ---------------------------------------------------------------------
-- Leave request workflow (Resident -> Verified Guardian -> Warden -> Outpass)
-- ---------------------------------------------------------------------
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
  v_uid uuid := public._require_uid();
  v_res public.residents;
  v_req public.leave_requests;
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

  insert into public.leave_requests (
    organization_id, hostel_id, resident_id, leave_type, reason, destination,
    departure_time, expected_return, contact_during_leave, supporting_doc_path,
    status, submitted_by
  ) values (
    v_res.organization_id, v_res.hostel_id, v_res.id, p_leave_type, trim(p_reason), trim(p_destination),
    p_departure_time, p_expected_return, trim(p_contact_during_leave), p_supporting_doc_path,
    'pending_guardian', v_uid
  )
  returning * into v_req;

  return jsonb_build_object('id', v_req.id, 'request_number', v_req.request_number, 'status', v_req.status);
end $$;

create or replace function public.decide_leave_guardian(
  p_leave_request_id uuid,
  p_decision         public.approval_decision,
  p_remarks          text default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid         uuid := public._require_uid();
  v_lr          public.leave_requests;
  v_guardian_id uuid;
  v_next_status public.leave_status;
begin
  select * into v_lr from public.leave_requests where id = p_leave_request_id for update;
  if v_lr.id is null then
    raise exception 'Leave request not found' using errcode = 'P0001';
  end if;

  if not public.is_linked_guardian(v_lr.resident_id, true) then
    perform public._forbidden('Only a verified linked guardian can approve or reject this request');
  end if;

  if v_lr.status <> 'pending_guardian' then
    raise exception 'Leave request is no longer awaiting guardian approval (status: %)', v_lr.status using errcode = 'P0001';
  end if;

  select g.id into v_guardian_id
  from public.resident_guardians rg
  join public.guardians g on g.id = rg.guardian_id
  where rg.resident_id = v_lr.resident_id and g.user_id = v_uid and g.verification_status = 'verified'
  limit 1;

  v_next_status := case when p_decision = 'approved' then 'pending_warden' else 'rejected' end;

  insert into public.leave_approvals (
    organization_id, hostel_id, leave_request_id, stage, decision, actor_user_id, guardian_id, remarks
  ) values (
    v_lr.organization_id, v_lr.hostel_id, v_lr.id, 'guardian', p_decision, v_uid, v_guardian_id,
    nullif(trim(coalesce(p_remarks, '')), '')
  );

  update public.leave_requests
     set status = v_next_status,
         guardian_decided_at = now(),
         rejected_reason = case when p_decision = 'rejected' then nullif(trim(coalesce(p_remarks, '')), '') else rejected_reason end
   where id = v_lr.id;

  return jsonb_build_object('id', v_lr.id, 'status', v_next_status);
end $$;

create or replace function public.decide_leave_warden(
  p_leave_request_id uuid,
  p_decision         public.approval_decision,
  p_remarks          text default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid         uuid := public._require_uid();
  v_lr          public.leave_requests;
  v_next_status public.leave_status;
  v_op          public.outpasses;
begin
  select * into v_lr from public.leave_requests where id = p_leave_request_id for update;
  if v_lr.id is null then
    raise exception 'Leave request not found' using errcode = 'P0001';
  end if;

  if not public.has_permission(v_lr.organization_id, 'leave.approve', v_lr.hostel_id) then
    perform public._forbidden('You do not have permission to approve leave requests for this branch');
  end if;

  if v_lr.status = 'pending_guardian' then
    raise exception 'Guardian approval is required before warden approval' using errcode = 'P0001';
  end if;
  if v_lr.status <> 'pending_warden' then
    raise exception 'Leave request is not awaiting warden approval (status: %)', v_lr.status using errcode = 'P0001';
  end if;

  v_next_status := case when p_decision = 'approved' then 'approved' else 'rejected' end;

  insert into public.leave_approvals (
    organization_id, hostel_id, leave_request_id, stage, decision, actor_user_id, remarks
  ) values (
    v_lr.organization_id, v_lr.hostel_id, v_lr.id, 'warden', p_decision, v_uid,
    nullif(trim(coalesce(p_remarks, '')), '')
  );

  update public.leave_requests
     set status = v_next_status,
         warden_decided_at = now(),
         rejected_reason = case when p_decision = 'rejected' then nullif(trim(coalesce(p_remarks, '')), '') else rejected_reason end
   where id = v_lr.id;

  if p_decision = 'approved' then
    insert into public.outpasses (
      organization_id, hostel_id, resident_id, leave_request_id, outpass_code, qr_token,
      status, valid_from, valid_until
    ) values (
      v_lr.organization_id, v_lr.hostel_id, v_lr.resident_id, v_lr.id, '', '',
      'active', v_lr.departure_time, v_lr.expected_return
    )
    returning * into v_op;
  end if;

  return jsonb_build_object(
    'id', v_lr.id,
    'status', v_next_status,
    'outpass_id', v_op.id,
    'outpass_code', v_op.outpass_code
  );
end $$;

create or replace function public.cancel_leave_request(
  p_leave_request_id uuid,
  p_reason           text default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
  v_lr  public.leave_requests;
  v_op  public.outpasses;
begin
  select * into v_lr from public.leave_requests where id = p_leave_request_id for update;
  if v_lr.id is null then
    raise exception 'Leave request not found' using errcode = 'P0001';
  end if;

  if not (public.is_assigned_resident(v_lr.resident_id)
          or public.has_permission(v_lr.organization_id, 'leave.approve', v_lr.hostel_id)) then
    perform public._forbidden();
  end if;

  if v_lr.status not in ('pending_guardian', 'pending_warden', 'approved') then
    raise exception 'Only pending or approved leave requests can be cancelled' using errcode = 'P0001';
  end if;

  select * into v_op from public.outpasses where leave_request_id = v_lr.id for update;
  if v_op.id is not null and v_op.status = 'used_exit' then
    raise exception 'Resident has already exited on this outpass; record return instead' using errcode = 'P0001';
  end if;

  if v_op.id is not null and v_op.status = 'active' then
    update public.outpasses
       set status = 'revoked', revoked_by = v_uid, revoked_at = now(),
           revoke_reason = coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Leave request cancelled')
     where id = v_op.id;
  end if;

  update public.leave_requests
     set status = 'cancelled',
         cancelled_at = now(),
         rejected_reason = coalesce(nullif(trim(coalesce(p_reason, '')), ''), rejected_reason)
   where id = v_lr.id;

  return jsonb_build_object('id', v_lr.id, 'status', 'cancelled');
end $$;

create or replace function public.revoke_outpass(
  p_outpass_id uuid,
  p_reason     text
) returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
  v_op  public.outpasses;
begin
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Provide a reason to revoke the outpass' using errcode = 'P0001';
  end if;

  select * into v_op from public.outpasses where id = p_outpass_id for update;
  if v_op.id is null then
    raise exception 'Outpass not found' using errcode = 'P0001';
  end if;

  if not (public.has_permission(v_op.organization_id, 'leave.approve', v_op.hostel_id)
          or public.has_permission(v_op.organization_id, 'outpass.verify', v_op.hostel_id)) then
    perform public._forbidden();
  end if;

  if v_op.status <> 'active' then
    raise exception 'Only active outpasses can be revoked' using errcode = 'P0001';
  end if;

  update public.outpasses
     set status = 'revoked', revoked_by = v_uid, revoked_at = now(), revoke_reason = trim(p_reason)
   where id = v_op.id;
end $$;

-- ---------------------------------------------------------------------
-- Summary & Dashboard RPC
-- ---------------------------------------------------------------------
create or replace function public.get_attendance_summary(
  p_org       uuid,
  p_hostel_id uuid default null
) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
begin
  if p_hostel_id is not null then
    if not (public.has_permission(p_org, 'attendance.view', p_hostel_id)
            or public.has_permission(p_org, 'leave.approve', p_hostel_id)
            or public.has_permission(p_org, 'outpass.verify', p_hostel_id)) then
      perform public._forbidden();
    end if;
  elsif not (public.has_permission(p_org, 'attendance.view')
             or public.has_permission(p_org, 'leave.approve')
             or public.has_permission(p_org, 'outpass.verify')) then
    perform public._forbidden();
  end if;

  return jsonb_build_object(
    'inside', (
      select count(*) from public.resident_presence rp
      join public.residents r on r.id = rp.resident_id
      where rp.organization_id = p_org and r.status = 'active'
        and (p_hostel_id is null or rp.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, rp.hostel_id)
        and rp.status = 'inside'
    ),
    'outside', (
      select count(*) from public.resident_presence rp
      join public.residents r on r.id = rp.resident_id
      where rp.organization_id = p_org and r.status = 'active'
        and (p_hostel_id is null or rp.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, rp.hostel_id)
        and rp.status = 'outside'
    ),
    'today_check_ins', (
      select count(*) from public.attendance_logs l
      where l.organization_id = p_org
        and (p_hostel_id is null or l.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, l.hostel_id)
        and l.event_type = 'check_in'
        and l.event_time >= date_trunc('day', now())
    ),
    'today_check_outs', (
      select count(*) from public.attendance_logs l
      where l.organization_id = p_org
        and (p_hostel_id is null or l.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, l.hostel_id)
        and l.event_type = 'check_out'
        and l.event_time >= date_trunc('day', now())
    ),
    'pending_guardian', (
      select count(*) from public.leave_requests lr
      where lr.organization_id = p_org
        and (p_hostel_id is null or lr.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, lr.hostel_id)
        and lr.status = 'pending_guardian'
    ),
    'pending_warden', (
      select count(*) from public.leave_requests lr
      where lr.organization_id = p_org
        and (p_hostel_id is null or lr.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, lr.hostel_id)
        and lr.status = 'pending_warden'
    ),
    'active_outpasses', (
      select count(*) from public.outpasses op
      where op.organization_id = p_org
        and (p_hostel_id is null or op.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, op.hostel_id)
        and op.status in ('active', 'used_exit')
    ),
    'overdue_returns', (
      select count(*) from public.leave_requests lr
      where lr.organization_id = p_org
        and (p_hostel_id is null or lr.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, lr.hostel_id)
        and (lr.status = 'overdue_return' or (lr.status = 'approved' and lr.expected_return < now()
             and exists (select 1 from public.outpasses op where op.leave_request_id = lr.id and op.status = 'used_exit')))
    ),
    'open_exceptions', (
      select count(*) from public.attendance_exceptions ex
      where ex.organization_id = p_org
        and (p_hostel_id is null or ex.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, ex.hostel_id)
        and ex.status <> 'resolved'
    ),
    'daily_trend', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', to_char(d::date, 'YYYY-MM-DD'),
        'check_ins', (
          select count(*) from public.attendance_logs l
          where l.organization_id = p_org
            and (p_hostel_id is null or l.hostel_id = p_hostel_id)
            and public.has_hostel_access(p_org, l.hostel_id)
            and l.event_type = 'check_in'
            and l.event_time >= d and l.event_time < d + interval '1 day'
        ),
        'check_outs', (
          select count(*) from public.attendance_logs l
          where l.organization_id = p_org
            and (p_hostel_id is null or l.hostel_id = p_hostel_id)
            and public.has_hostel_access(p_org, l.hostel_id)
            and l.event_type = 'check_out'
            and l.event_time >= d and l.event_time < d + interval '1 day'
        )
      ) order by d)
      from generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') d
    ), '[]'::jsonb)
  );
end $$;

-- ---------------------------------------------------------------------
-- Portals: Resident & Guardian attendance + leave RPCs
-- ---------------------------------------------------------------------
create or replace function public.get_resident_attendance_leave()
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_uid uuid := public._require_uid();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'organization_id', r.organization_id,
      'resident_id', r.id,
      'qr_token', (select q.token from public.resident_qr_codes q where q.resident_id = r.id and q.is_active limit 1),
      'has_verified_guardian', exists (
        select 1 from public.resident_guardians rg
        join public.guardians g on g.id = rg.guardian_id
        where rg.resident_id = r.id and g.verification_status = 'verified'
      ),
      'presence', (
        select jsonb_build_object(
          'status', rp.status,
          'last_event_type', rp.last_event_type,
          'last_event_at', rp.last_event_at,
          'expected_return_at', rp.expected_return_at
        )
        from public.resident_presence rp where rp.resident_id = r.id
      ),
      'logs', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', l.id, 'event_type', l.event_type, 'event_time', l.event_time,
          'recording_method', l.recording_method, 'remarks', l.remarks
        ) order by l.event_time desc)
        from (select * from public.attendance_logs where resident_id = r.id order by event_time desc limit 20) l
      ), '[]'::jsonb),
      'leave_requests', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', lr.id, 'request_number', lr.request_number, 'leave_type', lr.leave_type,
          'reason', lr.reason, 'destination', lr.destination,
          'departure_time', lr.departure_time, 'expected_return', lr.expected_return,
          'contact_during_leave', lr.contact_during_leave, 'supporting_doc_path', lr.supporting_doc_path,
          'status', lr.status, 'rejected_reason', lr.rejected_reason, 'created_at', lr.created_at,
          'approvals', coalesce((
            select jsonb_agg(jsonb_build_object(
              'stage', la.stage, 'decision', la.decision, 'remarks', la.remarks, 'decided_at', la.decided_at
            ) order by la.decided_at)
            from public.leave_approvals la where la.leave_request_id = lr.id
          ), '[]'::jsonb),
          'outpass', (
            select jsonb_build_object(
              'id', op.id, 'outpass_code', op.outpass_code, 'qr_token', op.qr_token,
              'status', op.status, 'valid_from', op.valid_from, 'valid_until', op.valid_until,
              'exit_logged_at', op.exit_logged_at, 'return_logged_at', op.return_logged_at
            )
            from public.outpasses op where op.leave_request_id = lr.id
          )
        ) order by lr.created_at desc)
        from (select * from public.leave_requests where resident_id = r.id order by created_at desc limit 20) lr
      ), '[]'::jsonb)
    ))
    from public.residents r
    where r.user_id = v_uid and public.is_assigned_resident(r.id)
  ), '[]'::jsonb);
end $$;

create or replace function public.get_guardian_attendance_leave()
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_uid uuid := public._require_uid();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'resident_id', r.id,
      'organization_id', r.organization_id,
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
      'recent_logs', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', l.id, 'event_type', l.event_type, 'event_time', l.event_time, 'recording_method', l.recording_method
        ) order by l.event_time desc)
        from (select * from public.attendance_logs where resident_id = r.id order by event_time desc limit 10) l
      ), '[]'::jsonb),
      'leave_requests', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', lr.id, 'request_number', lr.request_number, 'leave_type', lr.leave_type,
          'reason', lr.reason, 'destination', lr.destination,
          'departure_time', lr.departure_time, 'expected_return', lr.expected_return,
          'contact_during_leave', lr.contact_during_leave, 'supporting_doc_path', lr.supporting_doc_path,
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

-- ---------------------------------------------------------------------
-- Scheduled job: expire unused outpasses & flag overdue returns
-- ---------------------------------------------------------------------
create or replace function public.process_attendance_and_leave()
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_expired  integer := 0;
  v_overdue  integer := 0;
  v_rec      record;
begin
  -- Expire active outpasses that were never used before valid_until
  update public.outpasses
     set status = 'expired'
   where status = 'active' and valid_until < now();
  get diagnostics v_expired = row_count;

  -- Flag overdue returns where resident exited and valid_until has passed
  for v_rec in
    select op.id as outpass_id, op.organization_id, op.hostel_id, op.resident_id,
           op.leave_request_id, op.outpass_code, lr.expected_return
    from public.outpasses op
    join public.leave_requests lr on lr.id = op.leave_request_id
    where op.status = 'used_exit' and lr.expected_return < now()
  loop
    update public.leave_requests
       set status = 'overdue_return'
     where id = v_rec.leave_request_id and status = 'approved';

    insert into public.attendance_exceptions (
      organization_id, hostel_id, resident_id, leave_request_id, outpass_id,
      exception_type, severity, details
    ) values (
      v_rec.organization_id, v_rec.hostel_id, v_rec.resident_id, v_rec.leave_request_id, v_rec.outpass_id,
      'overdue_return', 'critical',
      format('Outpass %s overdue: expected return was %s', v_rec.outpass_code, to_char(v_rec.expected_return, 'YYYY-MM-DD HH24:MI TZ'))
    )
    on conflict (outpass_id, exception_type) where outpass_id is not null and exception_type = 'overdue_return'
    do nothing;

    v_overdue := v_overdue + 1;
  end loop;

  return jsonb_build_object('expired_outpasses', v_expired, 'overdue_returns', v_overdue);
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

-- Every 15 minutes on Supabase when pg_cron is installed
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('hostelhub-attendance-leave', '*/15 * * * *', 'select public.process_attendance_and_leave()');
  end if;
end $$;
