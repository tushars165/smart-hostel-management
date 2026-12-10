-- =====================================================================
-- HostelHub · Phase 7 · Operations RPCs (Kitchen, Maintenance, Visitors, Staff)
-- =====================================================================

-- ---------------------------------------------------------------------
-- Kitchen & Inventory
-- ---------------------------------------------------------------------
create or replace function public.record_inventory_transaction(
  p_item_id             uuid,
  p_txn_type            public.inventory_txn_type,
  p_quantity            numeric,
  p_unit_cost           numeric default null,
  p_reference           text default null,
  p_notes               text default null,
  p_record_food_expense boolean default false
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid        uuid := public._require_uid();
  v_item       public.inventory_items;
  v_qty        numeric(12,2) := round(coalesce(p_quantity, 0), 2);
  v_cost       numeric(12,2);
  v_total      numeric(12,2);
  v_next_qty   numeric(12,2);
  v_txn_id     uuid;
begin
  if v_qty <= 0 then
    raise exception 'Quantity must be greater than 0' using errcode = 'P0001';
  end if;

  select * into v_item from public.inventory_items where id = p_item_id for update;
  if v_item.id is null then
    raise exception 'Inventory item not found' using errcode = 'P0001';
  end if;

  if not public.has_permission(v_item.organization_id, 'inventory.manage', v_item.hostel_id) then
    perform public._forbidden('You do not have permission to update inventory for this branch');
  end if;

  v_cost := round(coalesce(p_unit_cost, v_item.unit_cost, 0), 2);
  if v_cost < 0 then
    raise exception 'Unit cost cannot be negative' using errcode = 'P0001';
  end if;
  v_total := round(v_qty * v_cost, 2);

  if p_txn_type = 'stock_in' then
    v_next_qty := v_item.current_qty + v_qty;
  elsif p_txn_type in ('stock_out', 'waste') then
    if v_item.current_qty < v_qty then
      raise exception 'Insufficient stock: % % available', v_item.current_qty, v_item.unit using errcode = 'P0001';
    end if;
    v_next_qty := v_item.current_qty - v_qty;
  else
    -- adjustment sets absolute qty directly? No, quantity > 0: treat adjustment as setting exact stock level
    v_next_qty := v_qty;
  end if;

  update public.inventory_items
     set current_qty = v_next_qty,
         unit_cost = case when p_txn_type = 'stock_in' and p_unit_cost is not null then v_cost else unit_cost end
   where id = v_item.id;

  insert into public.inventory_transactions (
    organization_id, hostel_id, item_id, txn_type, quantity, unit_cost, total_cost, reference, notes, recorded_by
  ) values (
    v_item.organization_id, v_item.hostel_id, v_item.id, p_txn_type, v_qty, v_cost, v_total,
    nullif(trim(coalesce(p_reference, '')), ''), nullif(trim(coalesce(p_notes, '')), ''), v_uid
  )
  returning id into v_txn_id;

  if p_record_food_expense and p_txn_type = 'stock_in' and v_total > 0 then
    insert into public.food_expenses (
      organization_id, hostel_id, title, category, amount, expense_date, vendor, invoice_ref, notes, recorded_by
    ) values (
      v_item.organization_id, v_item.hostel_id,
      format('Stock purchase: %s (%s %s)', v_item.name, v_qty, v_item.unit),
      'groceries', v_total, current_date, v_item.supplier_name,
      nullif(trim(coalesce(p_reference, '')), ''), nullif(trim(coalesce(p_notes, '')), ''), v_uid
    );
  end if;

  return jsonb_build_object(
    'transaction_id', v_txn_id,
    'current_qty', v_next_qty,
    'low_stock', v_next_qty <= v_item.reorder_level
  );
end $$;

create or replace function public.save_food_preference(
  p_resident_id uuid,
  p_diet_type   public.diet_type,
  p_allergies   text default null,
  p_spice_level text default null,
  p_notes       text default null
) returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
  v_res public.residents;
begin
  select * into v_res from public.residents where id = p_resident_id;
  if v_res.id is null then
    raise exception 'Resident not found' using errcode = 'P0001';
  end if;

  if not (public.is_assigned_resident(v_res.id)
          or public.has_permission(v_res.organization_id, 'kitchen.manage', v_res.hostel_id)) then
    perform public._forbidden();
  end if;

  insert into public.food_preferences (resident_id, organization_id, hostel_id, diet_type, allergies, spice_level, notes)
  values (
    v_res.id, v_res.organization_id, v_res.hostel_id, p_diet_type,
    nullif(trim(coalesce(p_allergies, '')), ''),
    nullif(trim(coalesce(p_spice_level, '')), ''),
    nullif(trim(coalesce(p_notes, '')), '')
  )
  on conflict (resident_id) do update
    set hostel_id = excluded.hostel_id,
        diet_type = excluded.diet_type,
        allergies = excluded.allergies,
        spice_level = excluded.spice_level,
        notes = excluded.notes;
end $$;

create or replace function public.submit_meal_feedback(
  p_resident_id uuid,
  p_meal_date   date,
  p_meal_slot   public.meal_slot,
  p_rating      integer,
  p_comments    text default null
) returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
  v_res public.residents;
  v_id  uuid;
begin
  if p_rating < 1 or p_rating > 5 then
    raise exception 'Rating must be between 1 and 5' using errcode = 'P0001';
  end if;

  select * into v_res from public.residents where id = p_resident_id;
  if v_res.id is null or not public.is_assigned_resident(v_res.id) then
    perform public._forbidden('Only an active resident can submit meal feedback');
  end if;

  insert into public.meal_feedback (organization_id, hostel_id, resident_id, meal_date, meal_slot, rating, comments)
  values (
    v_res.organization_id, v_res.hostel_id, v_res.id, coalesce(p_meal_date, current_date), p_meal_slot, p_rating,
    nullif(trim(coalesce(p_comments, '')), '')
  )
  returning id into v_id;

  return v_id;
end $$;

create or replace function public.mark_meal_attendance(
  p_org         uuid,
  p_resident_id uuid,
  p_meal_date   date,
  p_meal_slot   public.meal_slot,
  p_attended    boolean default true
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

  if not public.has_permission(p_org, 'kitchen.manage', v_res.hostel_id) then
    perform public._forbidden();
  end if;

  insert into public.meal_attendance (organization_id, hostel_id, resident_id, meal_date, meal_slot, attended, recorded_by)
  values (p_org, v_res.hostel_id, v_res.id, coalesce(p_meal_date, current_date), p_meal_slot, coalesce(p_attended, true), v_uid)
  on conflict (resident_id, meal_date, meal_slot) do update
    set attended = excluded.attended, recorded_by = excluded.recorded_by
  returning id into v_id;

  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Maintenance workflow
-- ---------------------------------------------------------------------
create or replace function public.submit_maintenance_request(
  p_org         uuid,
  p_hostel_id   uuid,
  p_category    public.maintenance_category,
  p_title       text,
  p_description text,
  p_priority    public.maintenance_priority default 'medium',
  p_resident_id uuid default null,
  p_room_id     uuid default null,
  p_photo_path  text default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid    uuid := public._require_uid();
  v_res    public.residents;
  v_hostel uuid := p_hostel_id;
  v_req    public.maintenance_requests;
begin
  if p_resident_id is not null then
    select * into v_res from public.residents where id = p_resident_id and organization_id = p_org;
    if v_res.id is null then
      raise exception 'Resident not found in this organization' using errcode = 'P0001';
    end if;
    v_hostel := v_res.hostel_id;
    if not (public.is_assigned_resident(v_res.id)
            or public.has_permission(p_org, 'maintenance.manage', v_hostel)
            or public.has_permission(p_org, 'maintenance.view', v_hostel)) then
      perform public._forbidden();
    end if;
  else
    if not (public.has_permission(p_org, 'maintenance.manage', v_hostel)
            or public.has_permission(p_org, 'maintenance.view', v_hostel)) then
      perform public._forbidden();
    end if;
  end if;

  if not public._hostel_in_org(p_org, v_hostel) then
    raise exception 'Hostel branch does not belong to this organization' using errcode = 'P0001';
  end if;

  if p_room_id is not null and not exists (
    select 1 from public.rooms where id = p_room_id and organization_id = p_org and hostel_id = v_hostel
  ) then
    raise exception 'Room does not belong to this branch' using errcode = 'P0001';
  end if;

  if p_photo_path is not null and not (p_photo_path like p_org::text || '/' || v_hostel::text || '/maintenance/%') then
    raise exception 'Invalid maintenance photo path' using errcode = 'P0001';
  end if;

  insert into public.maintenance_requests (
    organization_id, hostel_id, resident_id, room_id, request_number,
    category, priority, title, description, photo_path, status, reported_by
  ) values (
    p_org, v_hostel, p_resident_id, p_room_id, '',
    p_category, p_priority, trim(p_title), trim(p_description), p_photo_path, 'open', v_uid
  )
  returning * into v_req;

  insert into public.maintenance_updates (
    organization_id, hostel_id, request_id, status_from, status_to, notes, photo_path, updated_by
  ) values (
    p_org, v_hostel, v_req.id, null, 'open', 'Complaint submitted', p_photo_path, v_uid
  );

  return jsonb_build_object('id', v_req.id, 'request_number', v_req.request_number, 'status', v_req.status);
end $$;

create or replace function public.assign_maintenance_request(
  p_request_id  uuid,
  p_assigned_to uuid,
  p_notes       text default null
) returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
  v_req public.maintenance_requests;
begin
  select * into v_req from public.maintenance_requests where id = p_request_id for update;
  if v_req.id is null then
    raise exception 'Maintenance request not found' using errcode = 'P0001';
  end if;

  if not public.has_permission(v_req.organization_id, 'maintenance.manage', v_req.hostel_id) then
    perform public._forbidden('You do not have permission to assign maintenance requests');
  end if;

  if v_req.status in ('closed', 'cancelled') then
    raise exception 'Cannot assign a closed or cancelled request' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.organization_members m
    where m.organization_id = v_req.organization_id and m.user_id = p_assigned_to and m.status = 'active'
  ) then
    raise exception 'Assignee must be an active member of this organization' using errcode = 'P0001';
  end if;

  update public.maintenance_requests
     set assigned_to = p_assigned_to,
         assigned_at = now(),
         status = case when status = 'open' then 'assigned'::public.maintenance_status else status end
   where id = v_req.id;

  insert into public.maintenance_updates (
    organization_id, hostel_id, request_id, status_from, status_to, notes, updated_by
  ) values (
    v_req.organization_id, v_req.hostel_id, v_req.id, v_req.status,
    case when v_req.status = 'open' then 'assigned'::public.maintenance_status else v_req.status end,
    coalesce(nullif(trim(coalesce(p_notes, '')), ''), 'Assigned to maintenance staff'),
    v_uid
  );
end $$;

create or replace function public.update_maintenance_work(
  p_request_id uuid,
  p_new_status public.maintenance_status,
  p_notes      text,
  p_photo_path text default null
) returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
  v_req public.maintenance_requests;
begin
  if length(trim(coalesce(p_notes, ''))) < 2 then
    raise exception 'Provide a progress or resolution note' using errcode = 'P0001';
  end if;

  select * into v_req from public.maintenance_requests where id = p_request_id for update;
  if v_req.id is null then
    raise exception 'Maintenance request not found' using errcode = 'P0001';
  end if;

  if p_new_status in ('closed', 'cancelled') then
    if not public.has_permission(v_req.organization_id, 'maintenance.manage', v_req.hostel_id) then
      perform public._forbidden('Only maintenance managers can close or cancel requests');
    end if;
  else
    if not (public.has_permission(v_req.organization_id, 'maintenance.work', v_req.hostel_id)
            or public.has_permission(v_req.organization_id, 'maintenance.manage', v_req.hostel_id)) then
      perform public._forbidden('You do not have permission to update this request');
    end if;
  end if;

  if p_photo_path is not null and not (p_photo_path like v_req.organization_id::text || '/' || v_req.hostel_id::text || '/maintenance/%') then
    raise exception 'Invalid maintenance photo path' using errcode = 'P0001';
  end if;

  update public.maintenance_requests
     set status = p_new_status,
         started_at = case when p_new_status = 'in_progress' then coalesce(started_at, now()) else started_at end,
         resolved_at = case when p_new_status = 'resolved' then coalesce(resolved_at, now()) else resolved_at end,
         closed_at = case when p_new_status = 'closed' then coalesce(closed_at, now()) else closed_at end,
         resolution_summary = case when p_new_status in ('resolved', 'closed') then trim(p_notes) else resolution_summary end
   where id = v_req.id;

  insert into public.maintenance_updates (
    organization_id, hostel_id, request_id, status_from, status_to, notes, photo_path, updated_by
  ) values (
    v_req.organization_id, v_req.hostel_id, v_req.id, v_req.status, p_new_status, trim(p_notes), p_photo_path, v_uid
  );
end $$;

-- ---------------------------------------------------------------------
-- Visitors
-- ---------------------------------------------------------------------
create or replace function public.register_visitor_entry(
  p_org                 uuid,
  p_hostel_id           uuid,
  p_full_name           text,
  p_phone               text,
  p_purpose             text,
  p_resident_id         uuid default null,
  p_id_type             public.id_document_type default null,
  p_id_number_masked    text default null,
  p_company_or_relation text default null,
  p_photo_path          text default null,
  p_remarks             text default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid        uuid := public._require_uid();
  v_visitor_id uuid;
  v_log        public.visitor_logs;
begin
  if not public.has_permission(p_org, 'visitors.manage', p_hostel_id) then
    perform public._forbidden('You do not have permission to register visitors for this branch');
  end if;

  if not public._hostel_in_org(p_org, p_hostel_id) then
    raise exception 'Hostel branch does not belong to this organization' using errcode = 'P0001';
  end if;

  if p_resident_id is not null and not exists (
    select 1 from public.residents where id = p_resident_id and organization_id = p_org and hostel_id = p_hostel_id
  ) then
    raise exception 'Resident does not belong to this branch' using errcode = 'P0001';
  end if;

  if p_photo_path is not null and not (p_photo_path like p_org::text || '/' || p_hostel_id::text || '/visitors/%') then
    raise exception 'Invalid visitor photo path' using errcode = 'P0001';
  end if;

  insert into public.visitors (
    organization_id, hostel_id, full_name, phone, id_type, id_number_masked, photo_path, company_or_relation
  ) values (
    p_org, p_hostel_id, trim(p_full_name), trim(p_phone), p_id_type, p_id_number_masked, p_photo_path,
    nullif(trim(coalesce(p_company_or_relation, '')), '')
  )
  returning id into v_visitor_id;

  insert into public.visitor_logs (
    organization_id, hostel_id, visitor_id, resident_id, pass_code, purpose,
    status, entry_time, approved_by, recorded_by, remarks
  ) values (
    p_org, p_hostel_id, v_visitor_id, p_resident_id, '', trim(p_purpose),
    'checked_in', now(), v_uid, v_uid, nullif(trim(coalesce(p_remarks, '')), '')
  )
  returning * into v_log;

  return jsonb_build_object('visitor_id', v_visitor_id, 'log_id', v_log.id, 'pass_code', v_log.pass_code);
end $$;

create or replace function public.checkout_visitor(
  p_visitor_log_id uuid,
  p_remarks        text default null
) returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
  v_log public.visitor_logs;
begin
  select * into v_log from public.visitor_logs where id = p_visitor_log_id for update;
  if v_log.id is null then
    raise exception 'Visitor pass not found' using errcode = 'P0001';
  end if;

  if not public.has_permission(v_log.organization_id, 'visitors.manage', v_log.hostel_id) then
    perform public._forbidden();
  end if;

  if v_log.status <> 'checked_in' then
    raise exception 'Visitor is already checked out' using errcode = 'P0001';
  end if;

  update public.visitor_logs
     set status = 'checked_out',
         exit_time = now(),
         remarks = coalesce(nullif(trim(coalesce(p_remarks, '')), ''), remarks)
   where id = v_log.id;
end $$;

-- ---------------------------------------------------------------------
-- Summary & Resident Portal Operations
-- ---------------------------------------------------------------------
create or replace function public.get_operations_summary(
  p_org       uuid,
  p_hostel_id uuid default null
) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_uid uuid := public._require_uid();
begin
  if not public.is_organization_member(p_org) then
    perform public._forbidden();
  end if;

  return jsonb_build_object(
    'low_stock_items', (
      select count(*) from public.inventory_items i
      where i.organization_id = p_org and i.is_active
        and (p_hostel_id is null or i.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, i.hostel_id)
        and i.current_qty <= i.reorder_level
    ),
    'today_meals_served', (
      select count(*) from public.meal_attendance ma
      where ma.organization_id = p_org and ma.meal_date = current_date and ma.attended
        and (p_hostel_id is null or ma.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, ma.hostel_id)
    ),
    'open_maintenance', (
      select count(*) from public.maintenance_requests mr
      where mr.organization_id = p_org
        and (p_hostel_id is null or mr.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, mr.hostel_id)
        and mr.status in ('open', 'assigned', 'in_progress')
    ),
    'resolved_maintenance', (
      select count(*) from public.maintenance_requests mr
      where mr.organization_id = p_org
        and (p_hostel_id is null or mr.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, mr.hostel_id)
        and mr.status = 'resolved'
    ),
    'visitors_inside', (
      select count(*) from public.visitor_logs vl
      where vl.organization_id = p_org and vl.status = 'checked_in'
        and (p_hostel_id is null or vl.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, vl.hostel_id)
    ),
    'today_visitors', (
      select count(*) from public.visitor_logs vl
      where vl.organization_id = p_org and vl.entry_time >= date_trunc('day', now())
        and (p_hostel_id is null or vl.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, vl.hostel_id)
    ),
    'today_shifts', (
      select count(*) from public.staff_shifts ss
      where ss.organization_id = p_org and ss.shift_date = current_date
        and (p_hostel_id is null or ss.hostel_id = p_hostel_id)
        and public.has_hostel_access(p_org, ss.hostel_id)
    )
  );
end $$;

create or replace function public.get_resident_operations()
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_uid uuid := public._require_uid();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'organization_id', r.organization_id,
      'resident_id', r.id,
      'hostel_id', r.hostel_id,
      'room_id', (
        select b.room_id from public.bed_allocations a
        join public.beds b on b.id = a.bed_id
        where a.resident_id = r.id and a.status = 'active'
        limit 1
      ),
      'food_preference', (
        select jsonb_build_object('diet_type', fp.diet_type, 'allergies', fp.allergies, 'spice_level', fp.spice_level, 'notes', fp.notes)
        from public.food_preferences fp where fp.resident_id = r.id
      ),
      'meal_subscription', (
        select jsonb_build_object('plan_name', mp.name, 'monthly_charge', rms.monthly_charge, 'status', rms.status)
        from public.resident_meal_subscriptions rms
        join public.meal_plans mp on mp.id = rms.meal_plan_id
        where rms.resident_id = r.id and rms.status = 'active'
        limit 1
      ),
      'menus', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', fm.id, 'menu_date', fm.menu_date, 'meal_slot', fm.meal_slot,
          'items', fm.items, 'veg_items', fm.veg_items, 'non_veg_items', fm.non_veg_items, 'is_special', fm.is_special
        ) order by fm.menu_date, fm.meal_slot)
        from public.food_menus fm
        where fm.hostel_id = r.hostel_id
          and fm.menu_date between current_date and (current_date + 6)
      ), '[]'::jsonb),
      'maintenance', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', mr.id, 'request_number', mr.request_number, 'category', mr.category,
          'priority', mr.priority, 'title', mr.title, 'description', mr.description,
          'status', mr.status, 'resolution_summary', mr.resolution_summary, 'created_at', mr.created_at,
          'updates', coalesce((
            select jsonb_agg(jsonb_build_object(
              'status_to', mu.status_to, 'notes', mu.notes, 'photo_path', mu.photo_path, 'created_at', mu.created_at
            ) order by mu.created_at)
            from public.maintenance_updates mu where mu.request_id = mr.id
          ), '[]'::jsonb)
        ) order by mr.created_at desc)
        from (select * from public.maintenance_requests where resident_id = r.id order by created_at desc limit 20) mr
      ), '[]'::jsonb)
    ))
    from public.residents r
    where r.user_id = v_uid and public.is_assigned_resident(r.id)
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
