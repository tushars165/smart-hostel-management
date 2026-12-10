-- =====================================================================
-- HostelHub · Phase 6 · Compliance & Announcements RLS, Storage, Realtime
-- =====================================================================

alter table public.hostel_rules         enable row level security;
alter table public.rule_acknowledgements enable row level security;
alter table public.rule_violations      enable row level security;
alter table public.violation_evidence   enable row level security;
alter table public.disciplinary_actions enable row level security;
alter table public.violation_history    enable row level security;
alter table public.announcements        enable row level security;

-- Helper: can the caller see rules on this org/branch?
create or replace function public.can_view_hostel_rule(p_org uuid, p_hostel uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select
    case
      when p_hostel is null then
        public.is_organization_member(p_org)
      else
        public.has_permission(p_org, 'rules.manage', p_hostel)
        or public.has_permission(p_org, 'violations.view', p_hostel)
        or public.has_permission(p_org, 'hostels.view', p_hostel)
        or exists (
          select 1 from public.residents r
          where r.organization_id = p_org and r.hostel_id = p_hostel
            and (public.is_assigned_resident(r.id) or public.is_linked_guardian(r.id, true))
        )
    end;
$$;

-- hostel_rules
create policy hostel_rules_select on public.hostel_rules for select to authenticated
  using (public.can_view_hostel_rule(organization_id, hostel_id));
create policy hostel_rules_insert on public.hostel_rules for insert to authenticated
  with check (
    case
      when hostel_id is null then public.has_org_permission(organization_id, 'rules.manage')
      else public.has_permission(organization_id, 'rules.manage', hostel_id)
    end
  );
create policy hostel_rules_update on public.hostel_rules for update to authenticated
  using (
    case
      when hostel_id is null then public.has_org_permission(organization_id, 'rules.manage')
      else public.has_permission(organization_id, 'rules.manage', hostel_id)
    end
  )
  with check (
    case
      when hostel_id is null then public.has_org_permission(organization_id, 'rules.manage')
      else public.has_permission(organization_id, 'rules.manage', hostel_id)
    end
  );
create policy hostel_rules_delete on public.hostel_rules for delete to authenticated
  using (
    case
      when hostel_id is null then public.has_org_permission(organization_id, 'rules.manage')
      else public.has_permission(organization_id, 'rules.manage', hostel_id)
    end
  );

-- rule_acknowledgements
create policy rule_ack_select on public.rule_acknowledgements for select to authenticated
  using (
    public.has_permission(organization_id, 'rules.manage', hostel_id)
    or public.has_permission(organization_id, 'violations.view', hostel_id)
    or public.is_assigned_resident(resident_id)
    or public.is_linked_guardian(resident_id, true)
  );

-- rule_violations
create policy violations_select on public.rule_violations for select to authenticated
  using (
    public.has_permission(organization_id, 'violations.view', hostel_id)
    or public.has_permission(organization_id, 'discipline.manage', hostel_id)
    or public.is_assigned_resident(resident_id)
    or public.is_linked_guardian(resident_id, true)
  );

-- violation_evidence
create policy evidence_select on public.violation_evidence for select to authenticated
  using (
    public.has_permission(organization_id, 'violations.view', hostel_id)
    or public.has_permission(organization_id, 'discipline.manage', hostel_id)
    or public.is_assigned_resident(resident_id)
    or public.is_linked_guardian(resident_id, true)
  );
create policy evidence_insert on public.violation_evidence for insert to authenticated
  with check (
    public.has_permission(organization_id, 'violations.manage', hostel_id)
    and storage_path like organization_id::text || '/' || resident_id::text || '/violation/%'
  );
create policy evidence_delete on public.violation_evidence for delete to authenticated
  using (public.has_permission(organization_id, 'violations.manage', hostel_id));

-- disciplinary_actions
create policy discipline_select on public.disciplinary_actions for select to authenticated
  using (
    public.has_permission(organization_id, 'discipline.manage', hostel_id)
    or public.has_permission(organization_id, 'violations.view', hostel_id)
    or public.is_assigned_resident(resident_id)
    or public.is_linked_guardian(resident_id, true)
  );

-- violation_history (append-only)
create policy violation_history_select on public.violation_history for select to authenticated
  using (
    public.has_permission(organization_id, 'violations.view', hostel_id)
    or public.has_permission(organization_id, 'discipline.manage', hostel_id)
    or exists (
      select 1 from public.rule_violations v
      where v.id = violation_id
        and (public.is_assigned_resident(v.resident_id) or public.is_linked_guardian(v.resident_id, true))
    )
  );

-- announcements
create policy announcements_select on public.announcements for select to authenticated
  using (
    (hostel_id is null and public.has_org_permission(organization_id, 'announcements.manage'))
    or (hostel_id is not null and public.has_permission(organization_id, 'announcements.manage', hostel_id))
    or (
      is_published
      and published_at <= now()
      and (expires_at is null or expires_at > now())
      and (
        (hostel_id is null and public.is_organization_member(organization_id))
        or (hostel_id is not null and (
          public.has_hostel_access(organization_id, hostel_id)
          or exists (
            select 1 from public.residents r
            where r.organization_id = announcements.organization_id and r.hostel_id = announcements.hostel_id
              and (public.is_assigned_resident(r.id) or public.is_linked_guardian(r.id, true))
          )
        ))
      )
      and (
        target_audience = 'all'
        or (target_audience = 'staff' and exists (
          select 1 from public.member_roles mr
          join public.organization_members m on m.id = mr.member_id
          join public.roles r on r.id = mr.role_id
          where m.organization_id = announcements.organization_id and m.user_id = auth.uid()
            and m.status = 'active' and r.scope <> 'self'
        ))
        or (target_audience = 'residents' and public.has_organization_role(organization_id, array['resident']))
        or (target_audience = 'guardians' and public.has_organization_role(organization_id, array['guardian']))
      )
    )
  );

create policy announcements_insert on public.announcements for insert to authenticated
  with check (
    case
      when hostel_id is null then public.has_org_permission(organization_id, 'announcements.manage')
      else public.has_permission(organization_id, 'announcements.manage', hostel_id)
    end
  );
create policy announcements_update on public.announcements for update to authenticated
  using (
    case
      when hostel_id is null then public.has_org_permission(organization_id, 'announcements.manage')
      else public.has_permission(organization_id, 'announcements.manage', hostel_id)
    end
  )
  with check (
    case
      when hostel_id is null then public.has_org_permission(organization_id, 'announcements.manage')
      else public.has_permission(organization_id, 'announcements.manage', hostel_id)
    end
  );
create policy announcements_delete on public.announcements for delete to authenticated
  using (
    case
      when hostel_id is null then public.has_org_permission(organization_id, 'announcements.manage')
      else public.has_permission(organization_id, 'announcements.manage', hostel_id)
    end
  );

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
revoke all on
  public.hostel_rules, public.rule_acknowledgements, public.rule_violations,
  public.violation_evidence, public.disciplinary_actions, public.violation_history,
  public.announcements
from anon, authenticated;

grant select on
  public.hostel_rules, public.rule_acknowledgements, public.rule_violations,
  public.violation_evidence, public.disciplinary_actions, public.violation_history,
  public.announcements
to authenticated;

grant insert (
  organization_id, hostel_id, category, title, description, severity,
  default_fine_amount, requires_acknowledgement, effective_from, effective_until, is_active, created_by
) on public.hostel_rules to authenticated;
grant update (
  hostel_id, category, title, description, severity, default_fine_amount,
  requires_acknowledgement, effective_from, effective_until, is_active
) on public.hostel_rules to authenticated;
grant delete on public.hostel_rules to authenticated;

grant insert (organization_id, hostel_id, violation_id, resident_id, storage_path, file_name, mime_type, size_bytes, caption, uploaded_by)
  on public.violation_evidence to authenticated;
grant delete on public.violation_evidence to authenticated;

grant insert (
  organization_id, hostel_id, title, body, category, priority, target_audience,
  is_pinned, is_published, published_at, expires_at, published_by
) on public.announcements to authenticated;
grant update (
  hostel_id, title, body, category, priority, target_audience,
  is_pinned, is_published, published_at, expires_at
) on public.announcements to authenticated;
grant delete on public.announcements to authenticated;

grant all on
  public.hostel_rules, public.rule_acknowledgements, public.rule_violations,
  public.violation_evidence, public.disciplinary_actions, public.violation_history,
  public.announcements
to service_role;

-- ---------------------------------------------------------------------
-- Extend resident-documents private bucket paths for violation evidence:
--   {org}/{resident}/violation/{file}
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
  if not (v_len = 3 or (v_len = 4 and v_parts[3] in ('photo', 'leave', 'violation'))) then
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
    if v_kind = 'violation' then
      return public.resident_permission(v_resident, 'violations.manage');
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

  if v_kind = 'violation' then
    return public.resident_permission(v_resident, 'violations.view')
        or public.resident_permission(v_resident, 'discipline.manage')
        or public.is_linked_guardian(v_resident, true);
  end if;

  return public.resident_permission(v_resident, 'documents.view');
end $$;

-- ---------------------------------------------------------------------
-- Realtime publication
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table
  public.rule_violations,
  public.disciplinary_actions,
  public.announcements;
