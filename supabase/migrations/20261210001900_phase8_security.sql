-- =====================================================================
-- HostelHub · Phase 8 · Notifications, Automations, Orders RLS & Realtime
-- =====================================================================

alter table public.notifications          enable row level security;
alter table public.notification_templates enable row level security;
alter table public.automation_rules       enable row level security;
alter table public.notification_logs      enable row level security;
alter table public.payment_orders         enable row level security;
alter table public.documents              enable row level security;

-- notifications: users see and mark-read their own; notifications.manage sees org logs
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) or public.has_permission(organization_id, 'notifications.manage'));
create policy notifications_update_own on public.notifications for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- notification_templates: system templates readable by signed-in users; org templates managed by notifications.manage
create policy templates_select on public.notification_templates for select to authenticated
  using (organization_id is null or public.is_organization_member(organization_id));
create policy templates_write on public.notification_templates for all to authenticated
  using (organization_id is not null and public.has_org_permission(organization_id, 'notifications.manage'))
  with check (organization_id is not null and public.has_org_permission(organization_id, 'notifications.manage'));

-- automation_rules
create policy automation_rules_select on public.automation_rules for select to authenticated
  using (
    (hostel_id is null and public.has_org_permission(organization_id, 'notifications.manage'))
    or (hostel_id is not null and public.has_permission(organization_id, 'notifications.manage', hostel_id))
  );
create policy automation_rules_write on public.automation_rules for all to authenticated
  using (
    case
      when hostel_id is null then public.has_org_permission(organization_id, 'notifications.manage')
      else public.has_permission(organization_id, 'notifications.manage', hostel_id)
    end
  )
  with check (
    case
      when hostel_id is null then public.has_org_permission(organization_id, 'notifications.manage')
      else public.has_permission(organization_id, 'notifications.manage', hostel_id)
    end
  );

-- notification_logs
create policy notification_logs_select on public.notification_logs for select to authenticated
  using (
    public.has_permission(organization_id, 'notifications.manage')
    or public.has_permission(organization_id, 'audit.view')
    or recipient_user_id = (select auth.uid())
  );

-- payment_orders
create policy payment_orders_select on public.payment_orders for select to authenticated
  using (
    public.has_permission(organization_id, 'finance.view')
    or public.has_permission(organization_id, 'subscription.view')
    or (resident_id is not null and public.is_assigned_resident(resident_id))
  );

-- documents
create policy documents_org_select on public.documents for select to authenticated
  using (
    (hostel_id is null and public.is_organization_member(organization_id))
    or (hostel_id is not null and public.has_permission(organization_id, 'hostels.view', hostel_id))
  );
create policy documents_org_write on public.documents for all to authenticated
  using (
    case
      when hostel_id is null then public.has_org_permission(organization_id, 'settings.manage')
      else public.has_permission(organization_id, 'hostels.manage', hostel_id)
    end
  )
  with check (
    case
      when hostel_id is null then public.has_org_permission(organization_id, 'settings.manage')
      else public.has_permission(organization_id, 'hostels.manage', hostel_id)
    end
  );

-- Grants
revoke all on
  public.notifications, public.notification_templates, public.automation_rules,
  public.notification_logs, public.payment_orders, public.documents
from anon, authenticated;

grant select on
  public.notifications, public.notification_templates, public.automation_rules,
  public.notification_logs, public.payment_orders, public.documents
to authenticated;

grant update (read_at) on public.notifications to authenticated;

grant insert (organization_id, event_key, channel, subject, body_template, is_active)
  on public.notification_templates to authenticated;
grant update (subject, body_template, is_active) on public.notification_templates to authenticated;
grant delete on public.notification_templates to authenticated;

grant insert (organization_id, hostel_id, event_key, name, description, channels, is_enabled, timezone, send_hour, config)
  on public.automation_rules to authenticated;
grant update (channels, is_enabled, timezone, send_hour, config) on public.automation_rules to authenticated;
grant delete on public.automation_rules to authenticated;

grant insert (organization_id, hostel_id, title, category, storage_path, file_name, mime_type, size_bytes, uploaded_by)
  on public.documents to authenticated;
grant delete on public.documents to authenticated;

grant all on
  public.notifications, public.notification_templates, public.automation_rules,
  public.notification_logs, public.payment_orders, public.documents
to service_role;

-- Realtime
alter publication supabase_realtime add table
  public.notifications,
  public.notification_logs,
  public.payment_orders;
