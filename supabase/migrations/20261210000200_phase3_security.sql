-- =====================================================================
-- HostelHub · Phase 3 · Resident / guardian access, RLS, document storage
--
-- Who sees a resident's records:
--  * staff with the permission on the resident's current branch;
--  * the resident themself (is_assigned_resident), once their portal
--    account is linked and while they haven't left;
--  * a linked guardian, only through curated portal functions, and only
--    sensitive details once staff have verified the guardian.
-- Guardians never get direct table access to residents.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function public.is_assigned_resident(p_resident uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1
    from public.residents r
    join public.organizations o on o.id = r.organization_id and o.status = 'active'
    join public.organization_members m on m.organization_id = r.organization_id and m.user_id = r.user_id and m.status = 'active'
    where r.id = p_resident and r.user_id = auth.uid() and r.status <> 'left'
  );
$$;

create or replace function public.is_linked_guardian(p_resident uuid, p_verified_only boolean default true)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1
    from public.resident_guardians rg
    join public.guardians g on g.id = rg.guardian_id
    join public.organizations o on o.id = g.organization_id and o.status = 'active'
    join public.organization_members m on m.organization_id = g.organization_id and m.user_id = g.user_id and m.status = 'active'
    where rg.resident_id = p_resident
      and g.user_id = auth.uid()
      and (not p_verified_only or g.verification_status = 'verified')
  );
$$;

-- Staff permission evaluated on the resident's current branch.
create or replace function public.resident_permission(p_resident uuid, p_permission text)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select coalesce((
    select public.has_permission(r.organization_id, p_permission, r.hostel_id)
    from public.residents r where r.id = p_resident
  ), false);
$$;

create or replace function public.can_view_guardian(p_guardian uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1 from public.guardians g
    where g.id = p_guardian
      and (
        g.user_id = auth.uid()
        or public.has_org_permission(g.organization_id, 'residents.view')
        or public.has_org_permission(g.organization_id, 'guardians.manage')
        or exists (
          select 1 from public.resident_guardians rg
          where rg.guardian_id = g.id
            and (public.resident_permission(rg.resident_id, 'residents.view')
                 or public.resident_permission(rg.resident_id, 'guardians.manage')
                 or public.is_assigned_resident(rg.resident_id))
        )
      )
  );
$$;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.guardians                   enable row level security;
alter table public.resident_guardians          enable row level security;
alter table public.resident_emergency_contacts enable row level security;
alter table public.resident_documents          enable row level security;
alter table public.resident_agreements         enable row level security;
alter table public.resident_status_history     enable row level security;
alter table public.resident_transfers          enable row level security;

-- A resident reads their own row.
create policy residents_select_self on public.residents for select to authenticated
  using (public.is_assigned_resident(id));

create policy guardians_select on public.guardians for select to authenticated
  using (public.can_view_guardian(id));

create policy resident_guardians_select on public.resident_guardians for select to authenticated
  using (public.resident_permission(resident_id, 'residents.view')
         or public.resident_permission(resident_id, 'guardians.manage')
         or public.is_assigned_resident(resident_id)
         or exists (select 1 from public.guardians g where g.id = guardian_id and g.user_id = (select auth.uid())));

create policy emergency_select on public.resident_emergency_contacts for select to authenticated
  using (public.resident_permission(resident_id, 'residents.view')
         or public.is_assigned_resident(resident_id)
         or public.is_linked_guardian(resident_id, true));
create policy emergency_insert on public.resident_emergency_contacts for insert to authenticated
  with check (public.resident_permission(resident_id, 'residents.manage'));
create policy emergency_update on public.resident_emergency_contacts for update to authenticated
  using (public.resident_permission(resident_id, 'residents.manage'))
  with check (public.resident_permission(resident_id, 'residents.manage'));
create policy emergency_delete on public.resident_emergency_contacts for delete to authenticated
  using (public.resident_permission(resident_id, 'residents.manage'));

create policy documents_select on public.resident_documents for select to authenticated
  using (public.resident_permission(resident_id, 'documents.view') or public.is_assigned_resident(resident_id));
create policy documents_insert on public.resident_documents for insert to authenticated
  with check (public.resident_permission(resident_id, 'residents.manage')
              and storage_path like organization_id::text || '/' || resident_id::text || '/%');
create policy documents_update on public.resident_documents for update to authenticated
  using (public.resident_permission(resident_id, 'residents.manage'))
  with check (public.resident_permission(resident_id, 'residents.manage'));
create policy documents_delete on public.resident_documents for delete to authenticated
  using (public.resident_permission(resident_id, 'residents.manage'));

create policy agreements_select on public.resident_agreements for select to authenticated
  using (public.resident_permission(resident_id, 'residents.view') or public.is_assigned_resident(resident_id));
create policy agreements_insert on public.resident_agreements for insert to authenticated
  with check (public.resident_permission(resident_id, 'residents.manage'));
create policy agreements_update on public.resident_agreements for update to authenticated
  using (public.resident_permission(resident_id, 'residents.manage'))
  with check (public.resident_permission(resident_id, 'residents.manage'));

create policy status_history_select on public.resident_status_history for select to authenticated
  using (public.resident_permission(resident_id, 'residents.view') or public.is_assigned_resident(resident_id));
create policy transfers_select on public.resident_transfers for select to authenticated
  using (public.resident_permission(resident_id, 'residents.view') or public.is_assigned_resident(resident_id));

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
revoke all on public.org_counters, public.guardians, public.resident_guardians, public.resident_emergency_contacts,
  public.resident_documents, public.resident_agreements, public.resident_status_history, public.resident_transfers
from anon, authenticated;

grant select on public.guardians, public.resident_guardians, public.resident_emergency_contacts,
  public.resident_documents, public.resident_agreements, public.resident_status_history, public.resident_transfers
to authenticated;

-- Residents: status, branch, code and portal account change only through functions.
revoke insert, update on public.residents from authenticated;
grant insert (organization_id, hostel_id, full_name, phone, email, gender, notes, date_of_birth, address_line, city, state,
              pin_code, id_type, id_number_masked, occupation, institution_name, course_or_designation, blood_group,
              medical_notes, joined_on)
  on public.residents to authenticated;
grant update (full_name, phone, email, gender, notes, photo_path, date_of_birth, address_line, city, state, pin_code,
              id_type, id_number_masked, occupation, institution_name, course_or_designation, blood_group, medical_notes,
              joined_on)
  on public.residents to authenticated;

grant insert (organization_id, resident_id, name, relationship, phone, alt_phone) on public.resident_emergency_contacts to authenticated;
grant update (name, relationship, phone, alt_phone) on public.resident_emergency_contacts to authenticated;
grant delete on public.resident_emergency_contacts to authenticated;

grant insert (organization_id, resident_id, doc_type, title, storage_path, file_name, mime_type, size_bytes, expires_on)
  on public.resident_documents to authenticated;
grant update (doc_type, title, expires_on, verified_at) on public.resident_documents to authenticated;
grant delete on public.resident_documents to authenticated;

grant insert (organization_id, resident_id, hostel_id, allocation_id, status, start_date, end_date, monthly_rent,
              security_deposit, notice_period_days, lock_in_months, terms, signed_on, document_id)
  on public.resident_agreements to authenticated;
grant update (status, start_date, end_date, monthly_rent, security_deposit, notice_period_days, lock_in_months, terms,
              signed_on, document_id)
  on public.resident_agreements to authenticated;

grant all on public.org_counters, public.guardians, public.resident_guardians, public.resident_emergency_contacts,
  public.resident_documents, public.resident_agreements, public.resident_status_history, public.resident_transfers
to service_role;

-- ---------------------------------------------------------------------
-- Private document bucket. Paths:
--   {org}/{resident}/{file}          documents (need documents.view)
--   {org}/{resident}/photo/{file}    profile photo (need residents.view)
-- Residents can read their own files. Verified guardians see the photo.
-- ---------------------------------------------------------------------
create or replace function public.can_access_resident_file(p_name text, p_write boolean)
returns boolean language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_parts    text[] := string_to_array(p_name, '/');
  v_len      integer := coalesce(array_length(v_parts, 1), 0);
  v_org      uuid;
  v_resident uuid;
  v_photo    boolean;
begin
  if not (v_len = 3 or (v_len = 4 and v_parts[3] = 'photo')) then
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
  v_photo := v_len = 4;
  if p_write then
    return public.resident_permission(v_resident, 'residents.manage');
  end if;
  if public.is_assigned_resident(v_resident) then
    return true;
  end if;
  if v_photo then
    return public.resident_permission(v_resident, 'residents.view')
        or public.resident_permission(v_resident, 'allocations.manage')
        or public.is_linked_guardian(v_resident, true);
  end if;
  return public.resident_permission(v_resident, 'documents.view');
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('resident-documents', 'resident-documents', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy resident_documents_select on storage.objects for select to authenticated
  using (bucket_id = 'resident-documents' and public.can_access_resident_file(name, false));
create policy resident_documents_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'resident-documents' and public.can_access_resident_file(name, true));
create policy resident_documents_delete on storage.objects for delete to authenticated
  using (bucket_id = 'resident-documents' and public.can_access_resident_file(name, true));
