-- =====================================================================
-- HostelHub · Phase 5 · Attendance, Leave & Outpass RLS, Storage, Realtime
-- =====================================================================

alter table public.entry_exit_devices    enable row level security;
alter table public.resident_qr_codes     enable row level security;
alter table public.leave_requests        enable row level security;
alter table public.leave_approvals       enable row level security;
alter table public.outpasses             enable row level security;
alter table public.attendance_logs       enable row level security;
alter table public.resident_presence     enable row level security;
alter table public.leave_return_records  enable row level security;
alter table public.attendance_exceptions enable row level security;
alter table public.attendance_corrections enable row level security;

-- Helper: can the caller see leave / outpass records on a branch?
create or replace function public.can_view_branch_leave(p_org uuid, p_hostel uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select public.has_permission(p_org, 'leave.approve', p_hostel)
      or public.has_permission(p_org, 'outpass.verify', p_hostel)
      or public.has_permission(p_org, 'attendance.view', p_hostel);
$$;

-- entry_exit_devices
create policy devices_select on public.entry_exit_devices for select to authenticated
  using (public.has_permission(organization_id, 'attendance.view', hostel_id)
      or public.has_permission(organization_id, 'hostels.view', hostel_id));
create policy devices_insert on public.entry_exit_devices for insert to authenticated
  with check (public.has_permission(organization_id, 'hostels.manage', hostel_id)
           or public.has_permission(organization_id, 'attendance.record', hostel_id));
create policy devices_update on public.entry_exit_devices for update to authenticated
  using (public.has_permission(organization_id, 'hostels.manage', hostel_id)
      or public.has_permission(organization_id, 'attendance.record', hostel_id))
  with check (public.has_permission(organization_id, 'hostels.manage', hostel_id)
           or public.has_permission(organization_id, 'attendance.record', hostel_id));
create policy devices_delete on public.entry_exit_devices for delete to authenticated
  using (public.has_permission(organization_id, 'hostels.manage', hostel_id));

-- resident_qr_codes (only staff with attendance.view/residents.view or the resident themselves)
create policy resident_qr_select on public.resident_qr_codes for select to authenticated
  using (public.resident_permission(resident_id, 'attendance.view')
      or public.resident_permission(resident_id, 'residents.view')
      or public.is_assigned_resident(resident_id));

-- resident_presence
create policy presence_select on public.resident_presence for select to authenticated
  using (public.has_permission(organization_id, 'attendance.view', hostel_id)
      or public.is_assigned_resident(resident_id)
      or public.is_linked_guardian(resident_id, true));

-- attendance_logs (append-only; writes go through SECURITY DEFINER RPCs)
create policy attendance_logs_select on public.attendance_logs for select to authenticated
  using (public.has_permission(organization_id, 'attendance.view', hostel_id)
      or public.is_assigned_resident(resident_id)
      or public.is_linked_guardian(resident_id, true));

-- attendance_exceptions
create policy exceptions_select on public.attendance_exceptions for select to authenticated
  using (public.has_permission(organization_id, 'attendance.view', hostel_id)
      or public.has_permission(organization_id, 'leave.approve', hostel_id)
      or public.is_assigned_resident(resident_id));

-- attendance_corrections
create policy corrections_select on public.attendance_corrections for select to authenticated
  using (public.has_permission(organization_id, 'attendance.view', hostel_id)
      or public.has_permission(organization_id, 'leave.approve', hostel_id));

-- leave_requests
create policy leave_requests_select on public.leave_requests for select to authenticated
  using (public.can_view_branch_leave(organization_id, hostel_id)
      or public.is_assigned_resident(resident_id)
      or public.is_linked_guardian(resident_id, true));

-- leave_approvals
create policy leave_approvals_select on public.leave_approvals for select to authenticated
  using (public.can_view_branch_leave(organization_id, hostel_id)
      or exists (
        select 1 from public.leave_requests lr
        where lr.id = leave_request_id
          and (public.is_assigned_resident(lr.resident_id) or public.is_linked_guardian(lr.resident_id, true))
      ));

-- outpasses
create policy outpasses_select on public.outpasses for select to authenticated
  using (public.can_view_branch_leave(organization_id, hostel_id)
      or public.is_assigned_resident(resident_id)
      or public.is_linked_guardian(resident_id, true));

-- leave_return_records
create policy leave_returns_select on public.leave_return_records for select to authenticated
  using (public.can_view_branch_leave(organization_id, hostel_id)
      or public.is_assigned_resident(resident_id)
      or public.is_linked_guardian(resident_id, true));

-- ---------------------------------------------------------------------
-- Grants (least privilege)
-- ---------------------------------------------------------------------
revoke all on
  public.entry_exit_devices, public.resident_qr_codes, public.leave_requests, public.leave_approvals,
  public.outpasses, public.attendance_logs, public.resident_presence, public.leave_return_records,
  public.attendance_exceptions, public.attendance_corrections
from anon, authenticated;

grant select on
  public.entry_exit_devices, public.resident_qr_codes, public.leave_requests, public.leave_approvals,
  public.outpasses, public.attendance_logs, public.resident_presence, public.leave_return_records,
  public.attendance_exceptions, public.attendance_corrections
to authenticated;

grant insert (organization_id, hostel_id, name, device_code, location_label, device_type, is_active)
  on public.entry_exit_devices to authenticated;
grant update (name, location_label, device_type, is_active)
  on public.entry_exit_devices to authenticated;
grant delete on public.entry_exit_devices to authenticated;

grant all on
  public.entry_exit_devices, public.resident_qr_codes, public.leave_requests, public.leave_approvals,
  public.outpasses, public.attendance_logs, public.resident_presence, public.leave_return_records,
  public.attendance_exceptions, public.attendance_corrections
to service_role;

-- ---------------------------------------------------------------------
-- Extend private resident-documents bucket paths for Phase 5:
--   {org}/{resident}/leave/{file}  supporting docs for leave requests
--   {org}/{resident}/photo/{file}  also visible to attendance/security staff
-- ---------------------------------------------------------------------
create or replace function public.can_access_resident_file(p_name text, p_write boolean)
returns boolean language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_parts    text[] := string_to_array(p_name, '/');
  v_len      integer := coalesce(array_length(v_parts, 1), 0);
  v_org      uuid;
  v_resident uuid;
  v_kind     text;
begin
  if not (v_len = 3 or (v_len = 4 and v_parts[3] in ('photo', 'leave'))) then
    return false;
  end if;
  begin
    v_org := v_parts[1]::uuid;
    v_resident := v_parts[2]::uuid;
  exception when invalid_text_representation then
    return false;
  end;
  if not exists (select 1 from public.residents where id = v_resident and organization_id = v_org) then
    return false;
  end if;

  v_kind := case when v_len = 4 then v_parts[3] else 'doc' end;

  if p_write then
    if v_kind = 'leave' then
      return public.is_assigned_resident(v_resident)
          or public.resident_permission(v_resident, 'leave.approve')
          or public.resident_permission(v_resident, 'residents.manage');
    end if;
    return public.resident_permission(v_resident, 'residents.manage');
  end if;

  if public.is_assigned_resident(v_resident) then
    return true;
  end if;

  if v_kind = 'photo' then
    return public.resident_permission(v_resident, 'residents.view')
        or public.resident_permission(v_resident, 'residents.view_basic')
        or public.resident_permission(v_resident, 'attendance.view')
        or public.resident_permission(v_resident, 'allocations.manage')
        or public.is_linked_guardian(v_resident, true);
  end if;

  if v_kind = 'leave' then
    return public.resident_permission(v_resident, 'leave.approve')
        or public.resident_permission(v_resident, 'attendance.view')
        or public.resident_permission(v_resident, 'documents.view')
        or public.is_linked_guardian(v_resident, true);
  end if;

  return public.resident_permission(v_resident, 'documents.view');
end $$;

-- ---------------------------------------------------------------------
-- Realtime publication for live dashboards
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table
  public.resident_presence,
  public.attendance_logs,
  public.leave_requests,
  public.outpasses,
  public.attendance_exceptions;
