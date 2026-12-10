-- =====================================================================
-- HostelHub · Phase 3 · Leaving date follows the last bed's end date
--
-- end_allocation(p_mark_left => true) marks the resident as left after
-- ending the bed, without a date. Use that bed's last day instead of
-- today, so a check-out recorded late keeps the real date.
-- =====================================================================
create or replace function public._resident_guard()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.photo_path is distinct from old.photo_path and new.photo_path is not null
     and new.photo_path not like new.organization_id::text || '/' || new.id::text || '/photo/%' then
    raise exception 'Invalid photo location' using errcode = 'P0001';
  end if;
  if new.status is distinct from old.status then
    if new.status = 'left' then
      if exists (select 1 from public.bed_allocations where resident_id = new.id and status = 'active') then
        raise exception '% still has a bed. End the allocation first.', new.full_name using errcode = 'P0001';
      end if;
      new.left_on := coalesce(
        new.left_on,
        (select max(end_date) from public.bed_allocations where resident_id = new.id and status = 'ended'),
        current_date);
    else
      new.left_on := null;
    end if;
  end if;
  return new;
end $$;

revoke execute on function public._resident_guard() from public, anon, authenticated;
grant execute on function public._resident_guard() to service_role;

-- ---------------------------------------------------------------------
-- resident_code is always assigned by the database. An empty default lets
-- inserts leave it out (the API types then treat it as optional) and the
-- trigger fills it in. Clients have no insert grant on the column.
-- ---------------------------------------------------------------------
create or replace function public._resident_assign_code()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if coalesce(new.resident_code, '') = '' then
    new.resident_code := 'RES-' || lpad(public._next_number(new.organization_id, 'resident')::text, 5, '0');
  end if;
  return new;
end $$;
alter table public.residents alter column resident_code set default '';

revoke execute on function public._resident_assign_code() from public, anon, authenticated;
grant execute on function public._resident_assign_code() to service_role;
