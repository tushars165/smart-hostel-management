-- =====================================================================
-- HostelHub · Phase 4 · Finance access rules
--
-- Configuration (tax rates, charge categories, recurring charges,
-- expenses) is edited directly under RLS. Invoices, payments, deposits,
-- late fees and refunds are read-only for clients: every change goes
-- through a database function that locks the rows, checks permissions
-- and keeps the totals consistent.
--
-- Staff see finance rows of their branch with finance.view. Residents see
-- their own invoices, payments and deposit. Guardians get rent status
-- through get_guardian_finance() once verified.
-- =====================================================================

-- Finance permission on a row's branch (organization roles count everywhere).
create or replace function public.finance_permission(p_org uuid, p_hostel uuid, p_permission text default 'finance.view')
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select public.has_permission(p_org, p_permission, p_hostel);
$$;

create or replace function public.can_view_invoice(p_invoice uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1 from public.invoices i
    where i.id = p_invoice
      and (public.has_permission(i.organization_id, 'finance.view', i.hostel_id)
           or (i.status <> 'draft' and public.is_assigned_resident(i.resident_id)))
  );
$$;

create or replace function public.can_view_payment(p_payment uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1 from public.payments p
    where p.id = p_payment
      and (public.has_permission(p.organization_id, 'finance.view', p.hostel_id) or public.is_assigned_resident(p.resident_id))
  );
$$;

do $$
declare t text;
begin
  foreach t in array array['billing_settings', 'tax_rates', 'fee_categories', 'rent_structures', 'invoices', 'invoice_items',
                           'late_fees', 'invoice_reminders', 'security_deposits', 'payments', 'payment_allocations',
                           'payment_refunds', 'expense_categories', 'expenses']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- Configuration ---------------------------------------------------------
create policy billing_settings_select on public.billing_settings for select to authenticated
  using (public.has_permission(organization_id, 'finance.view') or public.has_permission(organization_id, 'settings.manage'));
create policy billing_settings_update on public.billing_settings for update to authenticated
  using (public.has_org_permission(organization_id, 'invoices.manage') or public.has_org_permission(organization_id, 'settings.manage'))
  with check (public.has_org_permission(organization_id, 'invoices.manage') or public.has_org_permission(organization_id, 'settings.manage'));
grant select on public.billing_settings to authenticated;
grant update (invoice_day, due_in_days, late_fee_type, late_fee_value, late_fee_grace_days, late_fee_max,
              prorate_first_month, auto_generate, receipt_prefix) on public.billing_settings to authenticated;

create policy tax_rates_select on public.tax_rates for select to authenticated
  using (public.has_permission(organization_id, 'finance.view') or public.has_permission(organization_id, 'invoices.manage'));
create policy tax_rates_insert on public.tax_rates for insert to authenticated
  with check (public.has_org_permission(organization_id, 'invoices.manage'));
create policy tax_rates_update on public.tax_rates for update to authenticated
  using (public.has_org_permission(organization_id, 'invoices.manage'))
  with check (public.has_org_permission(organization_id, 'invoices.manage'));
grant select on public.tax_rates to authenticated;
grant insert (organization_id, name, rate_percent, is_active) on public.tax_rates to authenticated;
grant update (name, rate_percent, is_active) on public.tax_rates to authenticated;

create policy fee_categories_select on public.fee_categories for select to authenticated
  using (public.has_permission(organization_id, 'finance.view') or public.has_permission(organization_id, 'invoices.manage'));
create policy fee_categories_insert on public.fee_categories for insert to authenticated
  with check (public.has_org_permission(organization_id, 'invoices.manage') and not is_system);
create policy fee_categories_update on public.fee_categories for update to authenticated
  using (public.has_org_permission(organization_id, 'invoices.manage'))
  with check (public.has_org_permission(organization_id, 'invoices.manage'));
grant select on public.fee_categories to authenticated;
grant insert (organization_id, kind, name, default_amount, tax_rate_id, is_active) on public.fee_categories to authenticated;
grant update (name, default_amount, tax_rate_id, is_active) on public.fee_categories to authenticated;

create policy rent_structures_select on public.rent_structures for select to authenticated
  using (public.has_permission(organization_id, 'finance.view', hostel_id));
create policy rent_structures_insert on public.rent_structures for insert to authenticated
  with check (public.has_permission(organization_id, 'invoices.manage', hostel_id));
create policy rent_structures_update on public.rent_structures for update to authenticated
  using (public.has_permission(organization_id, 'invoices.manage', hostel_id))
  with check (public.has_permission(organization_id, 'invoices.manage', hostel_id));
create policy rent_structures_delete on public.rent_structures for delete to authenticated
  using (public.has_permission(organization_id, 'invoices.manage', hostel_id));
grant select, delete on public.rent_structures to authenticated;
grant insert (organization_id, hostel_id, fee_category_id, room_type_id, amount, is_active) on public.rent_structures to authenticated;
grant update (fee_category_id, room_type_id, amount, is_active) on public.rent_structures to authenticated;

-- Ledger (read-only for clients) ---------------------------------------
create policy invoices_select on public.invoices for select to authenticated
  using (public.has_permission(organization_id, 'finance.view', hostel_id)
         or (status <> 'draft' and public.is_assigned_resident(resident_id)));
create policy invoice_items_select on public.invoice_items for select to authenticated
  using (public.can_view_invoice(invoice_id));
create policy late_fees_select on public.late_fees for select to authenticated
  using (public.can_view_invoice(invoice_id));
create policy invoice_reminders_select on public.invoice_reminders for select to authenticated
  using (exists (select 1 from public.invoices i where i.id = invoice_id
                 and public.has_permission(i.organization_id, 'finance.view', i.hostel_id)));
create policy security_deposits_select on public.security_deposits for select to authenticated
  using (public.has_permission(organization_id, 'finance.view', hostel_id)
         or public.has_permission(organization_id, 'deposits.manage', hostel_id)
         or public.is_assigned_resident(resident_id));
create policy payments_select on public.payments for select to authenticated
  using (public.has_permission(organization_id, 'finance.view', hostel_id) or public.is_assigned_resident(resident_id));
create policy payment_allocations_select on public.payment_allocations for select to authenticated
  using (public.can_view_payment(payment_id));
create policy payment_refunds_select on public.payment_refunds for select to authenticated
  using (public.has_permission(organization_id, 'finance.view',
           (select r.hostel_id from public.residents r where r.id = resident_id))
         or public.is_assigned_resident(resident_id));
grant select on public.invoices, public.invoice_items, public.late_fees, public.invoice_reminders, public.security_deposits,
  public.payments, public.payment_allocations, public.payment_refunds to authenticated;

-- Expenses -------------------------------------------------------------
create policy expense_categories_select on public.expense_categories for select to authenticated
  using (public.has_permission(organization_id, 'expenses.manage') or public.has_permission(organization_id, 'finance.view'));
create policy expense_categories_insert on public.expense_categories for insert to authenticated
  with check (public.has_org_permission(organization_id, 'expenses.manage'));
create policy expense_categories_update on public.expense_categories for update to authenticated
  using (public.has_org_permission(organization_id, 'expenses.manage'))
  with check (public.has_org_permission(organization_id, 'expenses.manage'));
grant select on public.expense_categories to authenticated;
grant insert (organization_id, name, is_active) on public.expense_categories to authenticated;
grant update (name, is_active) on public.expense_categories to authenticated;

-- Organization-level expenses (no branch) need an organization-wide role.
create policy expenses_select on public.expenses for select to authenticated
  using (case when hostel_id is null
              then public.has_org_permission(organization_id, 'expenses.manage') or public.has_org_permission(organization_id, 'finance.view')
              else public.has_permission(organization_id, 'expenses.manage', hostel_id) or public.has_permission(organization_id, 'finance.view', hostel_id) end);
create policy expenses_insert on public.expenses for insert to authenticated
  with check (case when hostel_id is null then public.has_org_permission(organization_id, 'expenses.manage')
                   else public.has_permission(organization_id, 'expenses.manage', hostel_id) end);
create policy expenses_update on public.expenses for update to authenticated
  using (case when hostel_id is null then public.has_org_permission(organization_id, 'expenses.manage')
              else public.has_permission(organization_id, 'expenses.manage', hostel_id) end)
  with check (case when hostel_id is null then public.has_org_permission(organization_id, 'expenses.manage')
                   else public.has_permission(organization_id, 'expenses.manage', hostel_id) end);
create policy expenses_delete on public.expenses for delete to authenticated
  using (case when hostel_id is null then public.has_org_permission(organization_id, 'expenses.manage')
              else public.has_permission(organization_id, 'expenses.manage', hostel_id) end);
grant select, delete on public.expenses to authenticated;
grant insert (organization_id, hostel_id, category_id, amount, spent_on, vendor, description, payment_method, reference)
  on public.expenses to authenticated;
grant update (hostel_id, category_id, amount, spent_on, vendor, description, payment_method, reference)
  on public.expenses to authenticated;
