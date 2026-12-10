-- =====================================================================
-- HostelHub · Phase 7 · Operations RLS, Grants, Storage & Realtime
-- =====================================================================

alter table public.meal_plans                  enable row level security;
alter table public.resident_meal_subscriptions enable row level security;
alter table public.food_menus                  enable row level security;
alter table public.meal_attendance             enable row level security;
alter table public.food_preferences            enable row level security;
alter table public.meal_feedback               enable row level security;
alter table public.inventory_items             enable row level security;
alter table public.inventory_transactions      enable row level security;
alter table public.food_expenses               enable row level security;
alter table public.maintenance_requests        enable row level security;
alter table public.maintenance_updates         enable row level security;
alter table public.visitors                    enable row level security;
alter table public.visitor_logs                enable row level security;
alter table public.staff_profiles              enable row level security;
alter table public.staff_shifts                enable row level security;

-- Allow custom organization facilities & amenities management + maintenance flags
create policy facilities_org_write on public.facilities for all to authenticated
  using (organization_id is not null and public.has_org_permission(organization_id, 'hostels.manage'))
  with check (organization_id is not null and public.has_org_permission(organization_id, 'hostels.manage'));

create policy amenities_org_write on public.amenities for all to authenticated
  using (organization_id is not null and public.has_org_permission(organization_id, 'hostels.manage'))
  with check (organization_id is not null and public.has_org_permission(organization_id, 'hostels.manage'));

grant insert (organization_id, key, name, category, sort_order) on public.facilities to authenticated;
grant update (name, category, sort_order) on public.facilities to authenticated;
grant delete on public.facilities to authenticated;

grant insert (organization_id, key, name, sort_order) on public.amenities to authenticated;
grant update (name, sort_order) on public.amenities to authenticated;
grant delete on public.amenities to authenticated;

grant insert (maintenance_status, last_serviced_on) on public.hostel_facilities to authenticated;
grant update (maintenance_status, last_serviced_on) on public.hostel_facilities to authenticated;

-- Helper: can the caller see branch kitchen data?
create or replace function public.can_view_kitchen(p_org uuid, p_hostel uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select
    case
      when p_hostel is null then public.is_organization_member(p_org)
      else
        public.has_permission(p_org, 'kitchen.manage', p_hostel)
        or public.has_permission(p_org, 'inventory.manage', p_hostel)
        or public.has_permission(p_org, 'hostels.view', p_hostel)
        or exists (
          select 1 from public.residents r
          where r.organization_id = p_org and r.hostel_id = p_hostel
            and (public.is_assigned_resident(r.id) or public.is_linked_guardian(r.id, true))
        )
    end;
$$;

-- meal_plans
create policy meal_plans_select on public.meal_plans for select to authenticated
  using (public.can_view_kitchen(organization_id, hostel_id));
create policy meal_plans_write on public.meal_plans for all to authenticated
  using (
    case
      when hostel_id is null then public.has_org_permission(organization_id, 'kitchen.manage')
      else public.has_permission(organization_id, 'kitchen.manage', hostel_id)
    end
  )
  with check (
    case
      when hostel_id is null then public.has_org_permission(organization_id, 'kitchen.manage')
      else public.has_permission(organization_id, 'kitchen.manage', hostel_id)
    end
  );

-- resident_meal_subscriptions
create policy meal_subs_select on public.resident_meal_subscriptions for select to authenticated
  using (
    public.has_permission(organization_id, 'kitchen.manage', hostel_id)
    or public.has_permission(organization_id, 'finance.view', hostel_id)
    or public.is_assigned_resident(resident_id)
    or public.is_linked_guardian(resident_id, true)
  );
create policy meal_subs_write on public.resident_meal_subscriptions for all to authenticated
  using (public.has_permission(organization_id, 'kitchen.manage', hostel_id))
  with check (public.has_permission(organization_id, 'kitchen.manage', hostel_id));

-- food_menus
create policy food_menus_select on public.food_menus for select to authenticated
  using (public.can_view_kitchen(organization_id, hostel_id));
create policy food_menus_write on public.food_menus for all to authenticated
  using (public.has_permission(organization_id, 'kitchen.manage', hostel_id))
  with check (public.has_permission(organization_id, 'kitchen.manage', hostel_id));

-- meal_attendance
create policy meal_att_select on public.meal_attendance for select to authenticated
  using (
    public.has_permission(organization_id, 'kitchen.manage', hostel_id)
    or public.is_assigned_resident(resident_id)
    or public.is_linked_guardian(resident_id, true)
  );

-- food_preferences
create policy food_pref_select on public.food_preferences for select to authenticated
  using (
    public.has_permission(organization_id, 'kitchen.manage', hostel_id)
    or public.is_assigned_resident(resident_id)
    or public.is_linked_guardian(resident_id, true)
  );

-- meal_feedback
create policy meal_feedback_select on public.meal_feedback for select to authenticated
  using (
    public.has_permission(organization_id, 'kitchen.manage', hostel_id)
    or public.is_assigned_resident(resident_id)
  );

-- inventory_items & inventory_transactions
create policy inventory_items_select on public.inventory_items for select to authenticated
  using (
    public.has_permission(organization_id, 'inventory.manage', hostel_id)
    or public.has_permission(organization_id, 'kitchen.manage', hostel_id)
  );
create policy inventory_items_write on public.inventory_items for all to authenticated
  using (public.has_permission(organization_id, 'inventory.manage', hostel_id))
  with check (public.has_permission(organization_id, 'inventory.manage', hostel_id));

create policy inventory_txns_select on public.inventory_transactions for select to authenticated
  using (
    public.has_permission(organization_id, 'inventory.manage', hostel_id)
    or public.has_permission(organization_id, 'kitchen.manage', hostel_id)
  );

-- food_expenses
create policy food_expenses_select on public.food_expenses for select to authenticated
  using (
    public.has_permission(organization_id, 'kitchen.manage', hostel_id)
    or public.has_permission(organization_id, 'expenses.manage', hostel_id)
    or public.has_permission(organization_id, 'finance.view', hostel_id)
  );
create policy food_expenses_write on public.food_expenses for all to authenticated
  using (
    public.has_permission(organization_id, 'kitchen.manage', hostel_id)
    or public.has_permission(organization_id, 'expenses.manage', hostel_id)
  )
  with check (
    public.has_permission(organization_id, 'kitchen.manage', hostel_id)
    or public.has_permission(organization_id, 'expenses.manage', hostel_id)
  );

-- maintenance_requests & maintenance_updates
create policy maint_req_select on public.maintenance_requests for select to authenticated
  using (
    public.has_permission(organization_id, 'maintenance.view', hostel_id)
    or public.has_permission(organization_id, 'maintenance.manage', hostel_id)
    or (resident_id is not null and public.is_assigned_resident(resident_id))
  );
create policy maint_upd_select on public.maintenance_updates for select to authenticated
  using (
    public.has_permission(organization_id, 'maintenance.view', hostel_id)
    or public.has_permission(organization_id, 'maintenance.manage', hostel_id)
    or exists (
      select 1 from public.maintenance_requests mr
      where mr.id = request_id and mr.resident_id is not null and public.is_assigned_resident(mr.resident_id)
    )
  );

-- visitors & visitor_logs
create policy visitors_select on public.visitors for select to authenticated
  using (
    public.has_permission(organization_id, 'visitors.manage', hostel_id)
    or public.has_permission(organization_id, 'attendance.view', hostel_id)
  );
create policy visitors_write on public.visitors for all to authenticated
  using (public.has_permission(organization_id, 'visitors.manage', hostel_id))
  with check (public.has_permission(organization_id, 'visitors.manage', hostel_id));

create policy visitor_logs_select on public.visitor_logs for select to authenticated
  using (
    public.has_permission(organization_id, 'visitors.manage', hostel_id)
    or public.has_permission(organization_id, 'attendance.view', hostel_id)
    or (resident_id is not null and public.is_assigned_resident(resident_id))
  );

-- staff_profiles & staff_shifts
create policy staff_profiles_select on public.staff_profiles for select to authenticated
  using (
    (hostel_id is null and public.has_org_permission(organization_id, 'staff.manage'))
    or (hostel_id is not null and public.has_permission(organization_id, 'staff.manage', hostel_id))
    or public.has_permission(organization_id, 'members.view')
    or exists (
      select 1 from public.organization_members m
      where m.id = member_id and m.user_id = (select auth.uid()) and m.status = 'active'
    )
  );
create policy staff_profiles_write on public.staff_profiles for all to authenticated
  using (
    case
      when hostel_id is null then public.has_org_permission(organization_id, 'staff.manage')
      else public.has_permission(organization_id, 'staff.manage', hostel_id)
    end
  )
  with check (
    case
      when hostel_id is null then public.has_org_permission(organization_id, 'staff.manage')
      else public.has_permission(organization_id, 'staff.manage', hostel_id)
    end
  );

create policy staff_shifts_select on public.staff_shifts for select to authenticated
  using (
    public.has_permission(organization_id, 'staff.manage', hostel_id)
    or exists (
      select 1 from public.staff_profiles sp
      join public.organization_members m on m.id = sp.member_id
      where sp.id = staff_id and m.user_id = (select auth.uid())
    )
  );
create policy staff_shifts_write on public.staff_shifts for all to authenticated
  using (public.has_permission(organization_id, 'staff.manage', hostel_id))
  with check (public.has_permission(organization_id, 'staff.manage', hostel_id));

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
revoke all on
  public.meal_plans, public.resident_meal_subscriptions, public.food_menus, public.meal_attendance,
  public.food_preferences, public.meal_feedback, public.inventory_items, public.inventory_transactions,
  public.food_expenses, public.maintenance_requests, public.maintenance_updates,
  public.visitors, public.visitor_logs, public.staff_profiles, public.staff_shifts
from anon, authenticated;

grant select on
  public.meal_plans, public.resident_meal_subscriptions, public.food_menus, public.meal_attendance,
  public.food_preferences, public.meal_feedback, public.inventory_items, public.inventory_transactions,
  public.food_expenses, public.maintenance_requests, public.maintenance_updates,
  public.visitors, public.visitor_logs, public.staff_profiles, public.staff_shifts
to authenticated;

grant insert (organization_id, hostel_id, name, description, monthly_price, includes_breakfast, includes_lunch, includes_snacks, includes_dinner, is_active)
  on public.meal_plans to authenticated;
grant update (hostel_id, name, description, monthly_price, includes_breakfast, includes_lunch, includes_snacks, includes_dinner, is_active)
  on public.meal_plans to authenticated;
grant delete on public.meal_plans to authenticated;

grant insert (organization_id, hostel_id, resident_id, meal_plan_id, status, monthly_charge, start_date, end_date, notes)
  on public.resident_meal_subscriptions to authenticated;
grant update (meal_plan_id, status, monthly_charge, start_date, end_date, notes)
  on public.resident_meal_subscriptions to authenticated;
grant delete on public.resident_meal_subscriptions to authenticated;

grant insert (organization_id, hostel_id, menu_date, meal_slot, items, veg_items, non_veg_items, is_special, notes, created_by)
  on public.food_menus to authenticated;
grant update (items, veg_items, non_veg_items, is_special, notes)
  on public.food_menus to authenticated;
grant delete on public.food_menus to authenticated;

grant insert (organization_id, hostel_id, name, category, unit, current_qty, reorder_level, unit_cost, supplier_name, is_active)
  on public.inventory_items to authenticated;
grant update (name, category, unit, reorder_level, unit_cost, supplier_name, is_active)
  on public.inventory_items to authenticated;
grant delete on public.inventory_items to authenticated;

grant insert (organization_id, hostel_id, title, category, amount, expense_date, vendor, invoice_ref, notes, recorded_by)
  on public.food_expenses to authenticated;
grant update (title, category, amount, expense_date, vendor, invoice_ref, notes)
  on public.food_expenses to authenticated;
grant delete on public.food_expenses to authenticated;

grant insert (organization_id, hostel_id, full_name, phone, id_type, id_number_masked, photo_path, company_or_relation, notes)
  on public.visitors to authenticated;
grant update (full_name, phone, id_type, id_number_masked, photo_path, company_or_relation, notes)
  on public.visitors to authenticated;

grant insert (organization_id, member_id, hostel_id, full_name, designation, department, phone, emergency_contact, joined_on, shift_preference, is_active, notes)
  on public.staff_profiles to authenticated;
grant update (member_id, hostel_id, full_name, designation, department, phone, emergency_contact, joined_on, shift_preference, is_active, notes)
  on public.staff_profiles to authenticated;
grant delete on public.staff_profiles to authenticated;

grant insert (organization_id, hostel_id, staff_id, shift_date, shift_name, start_time, end_time, attendance_status, notes, created_by)
  on public.staff_shifts to authenticated;
grant update (hostel_id, shift_date, shift_name, start_time, end_time, attendance_status, notes)
  on public.staff_shifts to authenticated;
grant delete on public.staff_shifts to authenticated;

grant all on
  public.meal_plans, public.resident_meal_subscriptions, public.food_menus, public.meal_attendance,
  public.food_preferences, public.meal_feedback, public.inventory_items, public.inventory_transactions,
  public.food_expenses, public.maintenance_requests, public.maintenance_updates,
  public.visitors, public.visitor_logs, public.staff_profiles, public.staff_shifts
to service_role;

-- ---------------------------------------------------------------------
-- Private bucket for maintenance & visitor photos:
--   {org}/{hostel}/maintenance/{file}
--   {org}/{hostel}/visitors/{file}
-- ---------------------------------------------------------------------
create or replace function public.can_access_operations_file(p_name text, p_write boolean)
returns boolean language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_parts  text[] := string_to_array(p_name, '/');
  v_len    integer := coalesce(array_length(v_parts, 1), 0);
  v_org    uuid;
  v_hostel uuid;
  v_kind   text;
begin
  if v_len <> 4 or v_parts[3] not in ('maintenance', 'visitors') then
    return false;
  end if;
  begin
    v_org := v_parts[1]::uuid;
    v_hostel := v_parts[2]::uuid;
  exception when invalid_text_representation then
    return false;
  end;
  if not exists (select 1 from public.hostels where id = v_hostel and organization_id = v_org) then
    return false;
  end if;

  v_kind := v_parts[3];

  if v_kind = 'maintenance' then
    if p_write then
      return public.has_permission(v_org, 'maintenance.manage', v_hostel)
          or public.has_permission(v_org, 'maintenance.work', v_hostel)
          or exists (
            select 1 from public.residents r
            where r.organization_id = v_org and r.hostel_id = v_hostel and public.is_assigned_resident(r.id)
          );
    end if;
    return public.has_permission(v_org, 'maintenance.view', v_hostel)
        or public.has_permission(v_org, 'maintenance.manage', v_hostel)
        or exists (
          select 1 from public.residents r
          where r.organization_id = v_org and r.hostel_id = v_hostel and public.is_assigned_resident(r.id)
        );
  end if;

  if v_kind = 'visitors' then
    if p_write then
      return public.has_permission(v_org, 'visitors.manage', v_hostel);
    end if;
    return public.has_permission(v_org, 'visitors.manage', v_hostel)
        or public.has_permission(v_org, 'attendance.view', v_hostel);
  end if;

  return false;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('operations-media', 'operations-media', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy operations_media_select on storage.objects for select to authenticated
  using (bucket_id = 'operations-media' and public.can_access_operations_file(name, false));
create policy operations_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'operations-media' and public.can_access_operations_file(name, true));
create policy operations_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'operations-media' and public.can_access_operations_file(name, true));

-- ---------------------------------------------------------------------
-- Realtime publication
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table
  public.maintenance_requests,
  public.visitor_logs,
  public.inventory_items;
