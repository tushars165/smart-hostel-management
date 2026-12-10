-- =====================================================================
-- HostelHub · Phase 3 · Resident and guardian operations
--
--  * register_resident: the whole registration (profile, guardian,
--    emergency contacts, bed, agreement) in one transaction.
--  * Guardian create / link / unlink / verify.
--  * Portal invitations for residents and guardians; accept_invitation
--    links the new account to its resident or guardian record.
--  * Status history and transfer history are written by triggers, so
--    they are complete whichever path changed the data.
--  * Portal read functions return only what a resident or (verified)
--    guardian may see.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------
create or replace function public._jtext(p jsonb, p_key text)
returns text language sql immutable set search_path = public, extensions as $$
  select nullif(trim(p ->> p_key), '');
$$;

-- Only the last 4 characters of an identity number are ever stored.
create or replace function public._mask_id(p_number text)
returns text language plpgsql immutable set search_path = public, extensions as $$
declare v text := upper(regexp_replace(coalesce(p_number, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if v = '' then
    return null;
  end if;
  if length(v) < 4 then
    raise exception 'The ID number looks too short' using errcode = 'P0001';
  end if;
  return repeat('X', length(v) - 4) || right(v, 4);
end $$;

alter function public._history_immutable() set search_path = public, extensions;

-- Can the caller edit / verify / invite this guardian?
create or replace function public._can_manage_guardian(p_guardian uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1 from public.guardians g
    where g.id = p_guardian
      and (
        public.has_org_permission(g.organization_id, 'guardians.manage')
        or exists (select 1 from public.resident_guardians rg
                   where rg.guardian_id = g.id and public.resident_permission(rg.resident_id, 'guardians.manage'))
        or (g.created_by = auth.uid() and public.has_permission(g.organization_id, 'guardians.manage')
            and not exists (select 1 from public.resident_guardians rg where rg.guardian_id = g.id))
      )
  );
$$;

-- ---------------------------------------------------------------------
-- Residents: guard, status history, side effects of leaving
-- ---------------------------------------------------------------------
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
      new.left_on := coalesce(new.left_on, current_date);
    else
      new.left_on := null;
    end if;
  end if;
  return new;
end $$;
create trigger trg_residents_guard before update on public.residents
  for each row execute function public._resident_guard();

create or replace function public._resident_status_log()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare v_reason text := nullif(current_setting('hostelhub.status_reason', true), '');
begin
  if tg_op = 'INSERT' then
    insert into public.resident_status_history (organization_id, resident_id, from_status, to_status, reason, changed_by)
    values (new.organization_id, new.id, null, new.status, coalesce(v_reason, 'Registered'), auth.uid());
    return new;
  end if;
  if new.status is distinct from old.status then
    insert into public.resident_status_history (organization_id, resident_id, from_status, to_status, reason, changed_by)
    values (new.organization_id, new.id, old.status, new.status,
            coalesce(v_reason, case when new.status = 'left' then 'Moved out' end), auth.uid());
    if new.status = 'left' then
      update public.resident_agreements
         set status = 'ended', end_date = greatest(start_date, least(coalesce(end_date, new.left_on), new.left_on))
       where resident_id = new.id and status = 'active';
      update public.resident_agreements set status = 'cancelled'
       where resident_id = new.id and status = 'draft';
      update public.organization_invitations set status = 'revoked'
       where resident_id = new.id and status = 'pending';
    end if;
  end if;
  return new;
end $$;
create trigger trg_residents_status_log after insert or update of status on public.residents
  for each row execute function public._resident_status_log();

-- Transfers (Phase 2 transfer_allocation links the new allocation to
-- the old one) are recorded here, and an active agreement follows the
-- resident to the new bed.
create or replace function public._allocation_transfer_log()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare v_prev public.bed_allocations;
begin
  if new.previous_allocation_id is null then
    return new;
  end if;
  select * into v_prev from public.bed_allocations where id = new.previous_allocation_id;
  insert into public.resident_transfers (organization_id, resident_id, from_allocation_id, to_allocation_id,
                                         from_hostel_id, to_hostel_id, transfer_date, reason, transferred_by)
  values (new.organization_id, new.resident_id, v_prev.id, new.id, v_prev.hostel_id, new.hostel_id,
          new.start_date, new.notes, auth.uid());
  update public.resident_agreements
     set allocation_id = new.id, hostel_id = new.hostel_id
   where resident_id = new.resident_id and status in ('active', 'draft') and allocation_id = v_prev.id;
  return new;
end $$;
create trigger trg_bed_allocations_transfer_log after insert on public.bed_allocations
  for each row execute function public._allocation_transfer_log();

-- ---------------------------------------------------------------------
-- Agreements: numbering and lifecycle rules
-- ---------------------------------------------------------------------
create or replace function public._agreement_guard()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare v_alloc public.bed_allocations;
begin
  if tg_op = 'INSERT' then
    new.agreement_number := 'AGR-' || to_char(current_date, 'YYYY') || '-'
                            || lpad(public._next_number(new.organization_id, 'agreement')::text, 5, '0');
    if new.status not in ('draft', 'active') then
      raise exception 'A new agreement starts as a draft or active' using errcode = 'P0001';
    end if;
  else
    new.agreement_number := old.agreement_number;
    if old.status in ('ended', 'cancelled') and new.status <> old.status then
      raise exception 'A closed agreement cannot be reopened. Create a new one.' using errcode = 'P0001';
    end if;
    if old.status = 'active' and new.status = 'draft' then
      raise exception 'An active agreement cannot go back to draft' using errcode = 'P0001';
    end if;
    if old.status <> 'draft' and (
         new.start_date, new.monthly_rent, new.security_deposit, new.notice_period_days, new.lock_in_months, new.terms
       ) is distinct from (
         old.start_date, old.monthly_rent, old.security_deposit, old.notice_period_days, old.lock_in_months, old.terms) then
      raise exception 'Only draft agreements can be edited. Create a new agreement for new terms.' using errcode = 'P0001';
    end if;
  end if;

  if new.allocation_id is not null and (tg_op = 'INSERT' or new.allocation_id is distinct from old.allocation_id) then
    select * into v_alloc from public.bed_allocations
    where id = new.allocation_id and resident_id = new.resident_id and organization_id = new.organization_id;
    if v_alloc.id is null then
      raise exception 'That bed allocation belongs to another resident' using errcode = 'P0001';
    end if;
    new.hostel_id := v_alloc.hostel_id;
  end if;
  if new.signed_on is not null and new.signed_on > current_date then
    raise exception 'The signing date cannot be in the future' using errcode = 'P0001';
  end if;
  if new.status = 'active' and (tg_op = 'INSERT' or old.status <> 'active')
     and (select status from public.residents where id = new.resident_id) <> 'active' then
    raise exception 'Only active residents can have an active agreement' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger trg_resident_agreements_guard before insert or update on public.resident_agreements
  for each row execute function public._agreement_guard();

-- Documents: who verified is recorded by the database, not the client.
create or replace function public._document_guard()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.verified_at is distinct from old.verified_at then
    if new.verified_at is null then
      new.verified_by := null;
    else
      new.verified_at := now();
      new.verified_by := auth.uid();
    end if;
  end if;
  return new;
end $$;
create trigger trg_resident_documents_guard before update on public.resident_documents
  for each row execute function public._document_guard();

-- ---------------------------------------------------------------------
-- Guardians
-- ---------------------------------------------------------------------
create or replace function public.save_guardian(
  p_org         uuid,
  p_guardian_id uuid,
  p_full_name   text,
  p_phone       text,
  p_email       text default null,
  p_address     text default null,
  p_occupation  text default null
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_old public.guardians;
  v_id  uuid;
begin
  perform public._require_uid();
  if p_guardian_id is null then
    if not public.has_permission(p_org, 'guardians.manage') then
      perform public._forbidden();
    end if;
    insert into public.guardians (organization_id, full_name, phone, email, address, occupation)
    values (p_org, trim(p_full_name), trim(p_phone), lower(nullif(trim(p_email), '')),
            nullif(trim(p_address), ''), nullif(trim(p_occupation), ''))
    returning id into v_id;
    return v_id;
  end if;

  select * into v_old from public.guardians where id = p_guardian_id and organization_id = p_org for update;
  if v_old.id is null or not public._can_manage_guardian(v_old.id) then
    perform public._forbidden('Guardian not found, or you cannot edit them');
  end if;
  update public.guardians
     set full_name = trim(p_full_name), phone = trim(p_phone), email = lower(nullif(trim(p_email), '')),
         address = nullif(trim(p_address), ''), occupation = nullif(trim(p_occupation), ''),
         -- A new phone number or email has not been checked yet.
         verification_status = case when trim(p_phone) <> v_old.phone
                                      or lower(nullif(trim(p_email), '')) is distinct from v_old.email
                                    then 'unverified' else v_old.verification_status end,
         verified_at = case when trim(p_phone) <> v_old.phone
                              or lower(nullif(trim(p_email), '')) is distinct from v_old.email
                            then null else v_old.verified_at end
   where id = v_old.id;
  return v_old.id;
end $$;

create or replace function public.link_guardian(
  p_resident_id       uuid,
  p_guardian_id       uuid,
  p_relationship      text,
  p_is_primary        boolean default false,
  p_can_approve_leave boolean default true,
  p_receives_alerts   boolean default true
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_resident public.residents;
  v_primary  boolean := coalesce(p_is_primary, false);
begin
  perform public._require_uid();
  select * into v_resident from public.residents where id = p_resident_id for update;
  if v_resident.id is null or not public.resident_permission(v_resident.id, 'guardians.manage') then
    perform public._forbidden('Resident not found, or you cannot manage their guardians');
  end if;
  if not exists (select 1 from public.guardians where id = p_guardian_id and organization_id = v_resident.organization_id) then
    raise exception 'Guardian not found in this organization' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.resident_guardians where resident_id = v_resident.id and guardian_id <> p_guardian_id) then
    v_primary := true;  -- the first guardian is the primary one
  end if;
  if v_primary then
    update public.resident_guardians set is_primary = false
     where resident_id = v_resident.id and is_primary and guardian_id <> p_guardian_id;
  end if;
  insert into public.resident_guardians (organization_id, resident_id, guardian_id, relationship, is_primary,
                                         can_approve_leave, receives_alerts)
  values (v_resident.organization_id, v_resident.id, p_guardian_id, trim(p_relationship), v_primary,
          coalesce(p_can_approve_leave, true), coalesce(p_receives_alerts, true))
  on conflict (resident_id, guardian_id) do update
    set relationship = excluded.relationship, is_primary = excluded.is_primary,
        can_approve_leave = excluded.can_approve_leave, receives_alerts = excluded.receives_alerts;
end $$;

create or replace function public.unlink_guardian(p_resident_id uuid, p_guardian_id uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_link public.resident_guardians;
begin
  perform public._require_uid();
  if not public.resident_permission(p_resident_id, 'guardians.manage') then
    perform public._forbidden('Resident not found, or you cannot manage their guardians');
  end if;
  delete from public.resident_guardians where resident_id = p_resident_id and guardian_id = p_guardian_id
  returning * into v_link;
  if v_link.resident_id is null then
    raise exception 'That guardian is not linked to this resident' using errcode = 'P0001';
  end if;
  -- Keep one primary guardian when others remain.
  if v_link.is_primary then
    update public.resident_guardians set is_primary = true
     where resident_id = p_resident_id
       and guardian_id = (select guardian_id from public.resident_guardians where resident_id = p_resident_id
                          order by created_at limit 1);
  end if;
end $$;

create or replace function public.set_guardian_verification(
  p_guardian_id uuid,
  p_status      public.verification_status,
  p_method      text default null,
  p_note        text default null
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public._require_uid();
  v_g   public.guardians;
begin
  select * into v_g from public.guardians where id = p_guardian_id for update;
  if v_g.id is null or not public._can_manage_guardian(v_g.id) then
    perform public._forbidden('Guardian not found, or you cannot verify them');
  end if;
  if v_g.user_id = v_uid then
    perform public._forbidden('You cannot verify your own guardian account');
  end if;
  if p_status = 'verified' and nullif(trim(p_method), '') is null then
    raise exception 'Record how the guardian was verified (for example: ID checked in person)' using errcode = 'P0001';
  end if;
  if p_status = 'rejected' and nullif(trim(p_note), '') is null then
    raise exception 'Give a reason for rejecting the guardian' using errcode = 'P0001';
  end if;
  update public.guardians
     set verification_status = p_status,
         verification_method = case when p_status = 'unverified' then null else nullif(trim(p_method), '') end,
         verification_note = nullif(trim(p_note), ''),
         verified_at = case when p_status = 'unverified' then null else now() end,
         verified_by = case when p_status = 'unverified' then null else v_uid end
   where id = v_g.id;
end $$;

-- ---------------------------------------------------------------------
-- Registration
-- ---------------------------------------------------------------------
-- p_profile keys: full_name, phone, email, gender, date_of_birth,
--   address_line, city, state, pin_code, id_type, id_number (masked here,
--   never stored in full), occupation, institution_name,
--   course_or_designation, blood_group, medical_notes, notes, joined_on.
-- p_guardian: { guardian_id } or { full_name, phone, email, address,
--   occupation } plus relationship, can_approve_leave, receives_alerts.
--   A phone that already belongs to a guardian in the organization
--   links that guardian (siblings share one guardian).
-- p_emergency_contacts: [{ name, relationship, phone, alt_phone }].
-- p_agreement: { notice_period_days, lock_in_months, end_date, terms,
--   signed_on }. Signed agreements start active, unsigned ones as draft.
create or replace function public.register_resident(
  p_org                uuid,
  p_hostel_id          uuid,
  p_profile            jsonb,
  p_guardian           jsonb default null,
  p_emergency_contacts jsonb default '[]'::jsonb,
  p_bed_id             uuid default null,
  p_start_date         date default current_date,
  p_monthly_rent       numeric default null,
  p_security_deposit   numeric default null,
  p_agreement          jsonb default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid        uuid := public._require_uid();
  v_resident   public.residents;
  v_guardian   uuid;
  v_contact    jsonb;
  v_alloc_id   uuid;
  v_alloc      public.bed_allocations;
  v_agreement  uuid;
  v_rent       numeric;
  v_deposit    numeric;
begin
  if not public.has_permission(p_org, 'residents.manage', p_hostel_id) then
    perform public._forbidden('You cannot register residents in this branch');
  end if;
  if not public._hostel_in_org(p_org, p_hostel_id) then
    raise exception 'That hostel branch does not belong to this organization' using errcode = 'P0001';
  end if;
  perform public._assert_subscription(p_org);
  if p_bed_id is not null and not exists (select 1 from public.beds where id = p_bed_id and hostel_id = p_hostel_id) then
    raise exception 'The bed is not in the selected branch' using errcode = 'P0001';
  end if;
  if public._jtext(p_profile, 'email') is not null
     and public._jtext(p_profile, 'email') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address' using errcode = 'P0001';
  end if;

  insert into public.residents (
    organization_id, hostel_id, full_name, phone, email, gender, date_of_birth, address_line, city, state, pin_code,
    id_type, id_number_masked, occupation, institution_name, course_or_designation, blood_group, medical_notes,
    notes, joined_on)
  values (
    p_org, p_hostel_id, trim(p_profile ->> 'full_name'), public._jtext(p_profile, 'phone'),
    lower(public._jtext(p_profile, 'email')),
    public._jtext(p_profile, 'gender')::public.gender,
    public._jtext(p_profile, 'date_of_birth')::date,
    public._jtext(p_profile, 'address_line'), public._jtext(p_profile, 'city'), public._jtext(p_profile, 'state'),
    public._jtext(p_profile, 'pin_code'),
    public._jtext(p_profile, 'id_type')::public.id_document_type,
    public._mask_id(p_profile ->> 'id_number'),
    public._jtext(p_profile, 'occupation')::public.occupation_type,
    public._jtext(p_profile, 'institution_name'), public._jtext(p_profile, 'course_or_designation'),
    public._jtext(p_profile, 'blood_group'), public._jtext(p_profile, 'medical_notes'),
    public._jtext(p_profile, 'notes'),
    coalesce(public._jtext(p_profile, 'joined_on')::date, p_start_date, current_date))
  returning * into v_resident;

  if v_resident.date_of_birth is not null and v_resident.date_of_birth > current_date - interval '10 years' then
    raise exception 'Check the date of birth' using errcode = 'P0001';
  end if;

  -- Guardian
  if p_guardian is not null and p_guardian <> '{}'::jsonb then
    v_guardian := public._jtext(p_guardian, 'guardian_id')::uuid;
    if v_guardian is null then
      select id into v_guardian from public.guardians
      where organization_id = p_org and phone = public._jtext(p_guardian, 'phone');
    end if;
    if v_guardian is null then
      v_guardian := public.save_guardian(p_org, null, p_guardian ->> 'full_name', p_guardian ->> 'phone',
                                         p_guardian ->> 'email', p_guardian ->> 'address', p_guardian ->> 'occupation');
    end if;
    perform public.link_guardian(v_resident.id, v_guardian, coalesce(public._jtext(p_guardian, 'relationship'), 'Guardian'),
                                 true, coalesce((p_guardian ->> 'can_approve_leave')::boolean, true),
                                 coalesce((p_guardian ->> 'receives_alerts')::boolean, true));
  end if;

  -- Emergency contacts
  for v_contact in select * from jsonb_array_elements(coalesce(p_emergency_contacts, '[]'::jsonb))
  loop
    insert into public.resident_emergency_contacts (organization_id, resident_id, name, relationship, phone, alt_phone)
    values (p_org, v_resident.id, trim(v_contact ->> 'name'), public._jtext(v_contact, 'relationship'),
            trim(v_contact ->> 'phone'), public._jtext(v_contact, 'alt_phone'));
  end loop;

  -- Bed
  if p_bed_id is not null then
    v_alloc_id := public.allocate_bed(p_bed_id, v_resident.id, coalesce(p_start_date, current_date),
                                      p_monthly_rent, p_security_deposit, null, null);
    select * into v_alloc from public.bed_allocations where id = v_alloc_id;
  end if;

  -- Agreement
  if p_agreement is not null and p_agreement <> '{}'::jsonb then
    v_rent := coalesce(v_alloc.monthly_rent, p_monthly_rent);
    v_deposit := coalesce(v_alloc.security_deposit, p_security_deposit, 0);
    if v_rent is null then
      raise exception 'Enter the monthly rent for the agreement' using errcode = 'P0001';
    end if;
    insert into public.resident_agreements (
      organization_id, resident_id, hostel_id, allocation_id, status, start_date, end_date, monthly_rent,
      security_deposit, notice_period_days, lock_in_months, terms, signed_on)
    values (
      p_org, v_resident.id, p_hostel_id, v_alloc_id,
      case when public._jtext(p_agreement, 'signed_on') is not null then 'active' else 'draft' end::public.agreement_status,
      coalesce(p_start_date, current_date), public._jtext(p_agreement, 'end_date')::date, v_rent, v_deposit,
      coalesce((p_agreement ->> 'notice_period_days')::integer, 30),
      coalesce((p_agreement ->> 'lock_in_months')::integer, 0),
      coalesce(p_agreement ->> 'terms', ''),
      public._jtext(p_agreement, 'signed_on')::date)
    returning id into v_agreement;
  end if;

  return jsonb_build_object(
    'resident_id', v_resident.id,
    'resident_code', v_resident.resident_code,
    'guardian_id', v_guardian,
    'allocation_id', v_alloc_id,
    'agreement_id', v_agreement);
end $$;

-- Mark a resident inactive / active / left, with a reason for the history.
create or replace function public.set_resident_status(
  p_resident_id uuid,
  p_status      public.resident_status,
  p_reason      text default null,
  p_left_on     date default null
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_r    public.residents;
  v_plan public.plans;
begin
  perform public._require_uid();
  select * into v_r from public.residents where id = p_resident_id for update;
  if v_r.id is null or not public.resident_permission(v_r.id, 'residents.manage') then
    perform public._forbidden('Resident not found, or you cannot change their status');
  end if;
  if v_r.status = p_status then
    return;
  end if;
  if p_status = 'left' and p_left_on is not null and (p_left_on < v_r.joined_on or p_left_on > current_date + 60) then
    raise exception 'The leaving date must be after they joined (%) and within 60 days', v_r.joined_on
      using errcode = 'P0001';
  end if;
  if p_status = 'active' then
    perform public._assert_subscription(v_r.organization_id);
    select p.* into v_plan from public.plans p where p.id = (public._current_subscription(v_r.organization_id)).plan_id;
    if v_plan.max_residents is not null and (
         select count(*) from public.residents where organization_id = v_r.organization_id and status = 'active'
       ) + 1 > v_plan.max_residents then
      raise exception 'Your % plan allows % active residents. Upgrade the plan to add more.', v_plan.name, v_plan.max_residents
        using errcode = 'P0001';
    end if;
  end if;
  perform set_config('hostelhub.status_reason', coalesce(nullif(trim(p_reason), ''), ''), true);
  update public.residents
     set status = p_status, left_on = case when p_status = 'left' then coalesce(p_left_on, current_date) end
   where id = v_r.id;
  perform set_config('hostelhub.status_reason', '', true);
end $$;

-- ---------------------------------------------------------------------
-- Portal invitations
-- ---------------------------------------------------------------------
create or replace function public._create_portal_invitation(
  p_org uuid, p_role_key text, p_email text, p_resident uuid, p_guardian uuid
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_role  public.roles := public._role_for(p_org, p_role_key);
  v_email text := lower(trim(coalesce(p_email, '')));
  v_token text := encode(gen_random_bytes(24), 'hex');
  v_id    uuid;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Add a valid email address first' using errcode = 'P0001';
  end if;
  perform public._assert_subscription(p_org);
  update public.organization_invitations set status = 'revoked'
   where organization_id = p_org and status = 'pending'
     and ((p_resident is not null and resident_id = p_resident) or (p_guardian is not null and guardian_id = p_guardian)
          or (email = v_email and role_id = v_role.id and hostel_id is null));
  insert into public.organization_invitations (organization_id, email, role_id, token_hash, invited_by, resident_id, guardian_id)
  values (p_org, v_email, v_role.id, encode(digest(v_token, 'sha256'), 'hex'), auth.uid(), p_resident, p_guardian)
  returning id into v_id;
  return jsonb_build_object('invitation_id', v_id, 'token', v_token, 'email', v_email);
end $$;

create or replace function public.invite_resident_portal(p_resident_id uuid, p_email text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_r public.residents;
begin
  perform public._require_uid();
  select * into v_r from public.residents where id = p_resident_id for update;
  if v_r.id is null or not public.resident_permission(v_r.id, 'residents.manage') then
    perform public._forbidden('Resident not found, or you cannot invite them');
  end if;
  if v_r.status = 'left' then
    raise exception '% has left. Reactivate them first.', v_r.full_name using errcode = 'P0001';
  end if;
  if v_r.user_id is not null then
    raise exception '% already has a portal account', v_r.full_name using errcode = 'P0001';
  end if;
  if nullif(trim(p_email), '') is not null and lower(trim(p_email)) is distinct from v_r.email then
    update public.residents set email = lower(trim(p_email)) where id = v_r.id;
  end if;
  return public._create_portal_invitation(v_r.organization_id, 'resident', coalesce(nullif(trim(p_email), ''), v_r.email),
                                          v_r.id, null);
end $$;

create or replace function public.invite_guardian_portal(p_guardian_id uuid, p_email text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_g public.guardians;
begin
  perform public._require_uid();
  select * into v_g from public.guardians where id = p_guardian_id for update;
  if v_g.id is null or not public._can_manage_guardian(v_g.id) then
    perform public._forbidden('Guardian not found, or you cannot invite them');
  end if;
  if v_g.user_id is not null then
    raise exception '% already has a portal account', v_g.full_name using errcode = 'P0001';
  end if;
  if v_g.verification_status = 'rejected' then
    raise exception '% was rejected during verification', v_g.full_name using errcode = 'P0001';
  end if;
  if nullif(trim(p_email), '') is not null and lower(trim(p_email)) is distinct from v_g.email then
    -- A changed email needs verifying again.
    update public.guardians
       set email = lower(trim(p_email)), verification_status = 'unverified', verified_at = null, verified_by = null
     where id = v_g.id;
  end if;
  return public._create_portal_invitation(v_g.organization_id, 'guardian', coalesce(nullif(trim(p_email), ''), v_g.email),
                                          null, v_g.id);
end $$;

-- Staff who issue portal invitations can also withdraw them.
create or replace function public.revoke_invitation(p_invitation_id uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_inv public.organization_invitations;
begin
  perform public._require_uid();
  select * into v_inv from public.organization_invitations where id = p_invitation_id for update;
  if v_inv.id is null or not (
       public.has_permission(v_inv.organization_id, 'members.manage')
       or (v_inv.resident_id is not null and public.resident_permission(v_inv.resident_id, 'residents.manage'))
       or (v_inv.guardian_id is not null and public._can_manage_guardian(v_inv.guardian_id))) then
    perform public._forbidden();
  end if;
  if v_inv.status <> 'pending' then
    raise exception 'Only pending invitations can be revoked' using errcode = 'P0001';
  end if;
  update public.organization_invitations set status = 'revoked' where id = p_invitation_id;
end $$;

-- Portal invitation state for a resident and their guardians (the
-- invitations table itself is visible only to member managers).
create or replace function public.get_portal_access(p_resident_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_r public.residents;
begin
  perform public._require_uid();
  select * into v_r from public.residents where id = p_resident_id;
  if v_r.id is null or not public.resident_permission(v_r.id, 'residents.view') then
    perform public._forbidden('Resident not found');
  end if;
  return jsonb_build_object(
    'resident', jsonb_build_object(
      'linked', v_r.user_id is not null,
      'invitation', (select jsonb_build_object('id', i.id, 'email', i.email, 'expires_at', i.expires_at)
                     from public.organization_invitations i
                     where i.resident_id = v_r.id and i.status = 'pending' and i.expires_at > now()
                     order by i.created_at desc limit 1)),
    'guardians', coalesce((
      select jsonb_agg(jsonb_build_object(
        'guardian_id', g.id,
        'linked', g.user_id is not null,
        'invitation', (select jsonb_build_object('id', i.id, 'email', i.email, 'expires_at', i.expires_at)
                       from public.organization_invitations i
                       where i.guardian_id = g.id and i.status = 'pending' and i.expires_at > now()
                       order by i.created_at desc limit 1)))
      from public.resident_guardians rg join public.guardians g on g.id = rg.guardian_id
      where rg.resident_id = v_r.id), '[]'::jsonb));
end $$;

-- Accepting a portal invitation links the account to its resident or
-- guardian record. Staff invitations work as before.
create or replace function public.accept_invitation(p_token text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid    uuid := public._require_uid();
  v_email  text := lower(coalesce(auth.jwt() ->> 'email', (select email from public.profiles where id = v_uid)));
  v_inv    public.organization_invitations;
  v_member public.organization_members;
  v_r      public.residents;
  v_g      public.guardians;
begin
  select * into v_inv from public.organization_invitations
  where token_hash = encode(digest(p_token, 'sha256'), 'hex')
  for update;

  if v_inv.id is null then
    raise exception 'This invitation link is not valid' using errcode = 'P0001';
  end if;
  if v_inv.status <> 'pending' then
    raise exception 'This invitation has already been %', v_inv.status using errcode = 'P0001';
  end if;
  if v_inv.expires_at <= now() then
    raise exception 'This invitation has expired. Ask your administrator for a new one.' using errcode = 'P0001';
  end if;
  if v_email is distinct from v_inv.email then
    perform public._forbidden('This invitation was sent to a different email address');
  end if;
  if (select status from public.organizations where id = v_inv.organization_id) <> 'active' then
    raise exception 'This organization is not active' using errcode = 'P0001';
  end if;

  if v_inv.resident_id is not null then
    select * into v_r from public.residents where id = v_inv.resident_id for update;
    if v_r.status = 'left' then
      raise exception 'This resident record is closed' using errcode = 'P0001';
    end if;
    if v_r.user_id is not null and v_r.user_id <> v_uid then
      raise exception 'This resident record is already linked to another account' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.residents where organization_id = v_inv.organization_id and user_id = v_uid
               and id <> v_r.id and status <> 'left') then
      raise exception 'Your account is already linked to another resident here' using errcode = 'P0001';
    end if;
  end if;
  if v_inv.guardian_id is not null then
    select * into v_g from public.guardians where id = v_inv.guardian_id for update;
    if v_g.user_id is not null and v_g.user_id <> v_uid then
      raise exception 'This guardian record is already linked to another account' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.guardians where organization_id = v_inv.organization_id and user_id = v_uid and id <> v_g.id) then
      raise exception 'Your account is already linked to another guardian here' using errcode = 'P0001';
    end if;
  end if;

  select * into v_member from public.organization_members
  where organization_id = v_inv.organization_id and user_id = v_uid;

  if v_member.id is null then
    insert into public.organization_members (organization_id, user_id, status, invited_by)
    values (v_inv.organization_id, v_uid, 'active', v_inv.invited_by)
    returning * into v_member;
  elsif v_member.status <> 'active' then
    raise exception 'Your access to this organization is disabled. Contact an administrator.' using errcode = 'P0001';
  end if;

  insert into public.member_roles (organization_id, member_id, role_id, hostel_id, assigned_by)
  values (v_inv.organization_id, v_member.id, v_inv.role_id, v_inv.hostel_id, v_inv.invited_by)
  on conflict do nothing;

  if v_r.id is not null then
    update public.residents set user_id = v_uid where id = v_r.id;
  end if;
  if v_g.id is not null then
    update public.guardians set user_id = v_uid where id = v_g.id;
  end if;

  update public.organization_invitations
     set status = 'accepted', accepted_by = v_uid, accepted_at = now()
   where id = v_inv.id;

  return v_inv.organization_id;
end $$;

-- ---------------------------------------------------------------------
-- Portals
-- ---------------------------------------------------------------------
create or replace function public._resident_placement(p_resident uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object(
    'allocation_id', a.id, 'start_date', a.start_date, 'monthly_rent', a.monthly_rent,
    'security_deposit', a.security_deposit, 'bed_label', b.label, 'room_number', ro.room_number,
    'floor_name', f.name)
  from public.bed_allocations a
  join public.beds b on b.id = a.bed_id
  join public.rooms ro on ro.id = b.room_id
  left join public.floors f on f.id = ro.floor_id
  where a.resident_id = p_resident and a.status = 'active';
$$;

-- The signed-in resident's own records (one entry per organization).
create or replace function public.get_resident_portal()
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_uid uuid := public._require_uid();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'organization', jsonb_build_object('id', o.id, 'name', o.name),
      'resident', jsonb_build_object(
        'id', r.id, 'resident_code', r.resident_code, 'full_name', r.full_name, 'phone', r.phone, 'email', r.email,
        'status', r.status, 'photo_path', r.photo_path, 'joined_on', r.joined_on, 'date_of_birth', r.date_of_birth,
        'blood_group', r.blood_group, 'institution_name', r.institution_name, 'occupation', r.occupation),
      'hostel', jsonb_build_object('name', h.name, 'address_line', h.address_line, 'city', h.city,
                                   'contact_phone', h.contact_phone, 'contact_email', h.contact_email),
      'placement', public._resident_placement(r.id),
      'agreement', (select jsonb_build_object('id', ag.id, 'agreement_number', ag.agreement_number, 'status', ag.status,
                                              'start_date', ag.start_date, 'end_date', ag.end_date,
                                              'monthly_rent', ag.monthly_rent, 'security_deposit', ag.security_deposit,
                                              'notice_period_days', ag.notice_period_days, 'signed_on', ag.signed_on)
                    from public.resident_agreements ag
                    where ag.resident_id = r.id and ag.status in ('active', 'draft')
                    order by (ag.status = 'active') desc, ag.created_at desc limit 1),
      'guardians', coalesce((select jsonb_agg(jsonb_build_object(
                                'full_name', g.full_name, 'relationship', rg.relationship, 'phone', g.phone,
                                'is_primary', rg.is_primary, 'verification_status', g.verification_status)
                              order by rg.is_primary desc, g.full_name)
                             from public.resident_guardians rg join public.guardians g on g.id = rg.guardian_id
                             where rg.resident_id = r.id), '[]'::jsonb),
      'emergency_contacts', coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'relationship', c.relationship,
                                                                          'phone', c.phone) order by c.created_at)
                                      from public.resident_emergency_contacts c where c.resident_id = r.id), '[]'::jsonb),
      'documents', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'doc_type', d.doc_type,
                                                                 'storage_path', d.storage_path, 'expires_on', d.expires_on,
                                                                 'verified', d.verified_at is not null)
                                              order by d.created_at desc)
                             from public.resident_documents d where d.resident_id = r.id), '[]'::jsonb)
    ) order by o.name)
    from public.residents r
    join public.organizations o on o.id = r.organization_id
    join public.hostels h on h.id = r.hostel_id
    where r.user_id = v_uid and public.is_assigned_resident(r.id)
  ), '[]'::jsonb);
end $$;

-- What a guardian sees. Until staff verify the guardian, only the names
-- of linked residents are shown; room, contact and photo come after.
create or replace function public.get_guardian_portal()
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_uid uuid := public._require_uid();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'guardian_id', g.id,
      'organization', jsonb_build_object('id', o.id, 'name', o.name),
      'full_name', g.full_name,
      'verification_status', g.verification_status,
      'residents', coalesce((
        select jsonb_agg(
          case when g.verification_status = 'verified' then jsonb_build_object(
            'id', r.id, 'full_name', r.full_name, 'relationship', rg.relationship, 'resident_code', r.resident_code,
            'status', r.status, 'phone', r.phone, 'photo_path', r.photo_path, 'joined_on', r.joined_on,
            'institution_name', r.institution_name,
            'hostel', jsonb_build_object('name', h.name, 'city', h.city, 'contact_phone', h.contact_phone),
            'placement', case when r.status <> 'left' then public._resident_placement(r.id) end)
          else jsonb_build_object('id', r.id, 'full_name', r.full_name, 'relationship', rg.relationship) end
          order by r.full_name)
        from public.resident_guardians rg
        join public.residents r on r.id = rg.resident_id
        join public.hostels h on h.id = r.hostel_id
        where rg.guardian_id = g.id), '[]'::jsonb)
    ) order by o.name)
    from public.guardians g
    join public.organizations o on o.id = g.organization_id and o.status = 'active'
    join public.organization_members m on m.organization_id = g.organization_id and m.user_id = g.user_id and m.status = 'active'
    where g.user_id = v_uid
  ), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- Function privileges (same rule as Phase 2)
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
