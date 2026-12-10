-- =====================================================================
-- HostelHub · Phase 4 · Billing, payments, deposits, late fees, defaulters
--
-- Every function that moves money runs in one transaction and locks the
-- rows it changes. Invoice totals and status are recalculated by
-- _recalc_invoice() from items and payment allocations, so they can't
-- drift. Voided payments stay in the ledger but stop counting.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Numbering
-- ---------------------------------------------------------------------
create or replace function public._doc_number(p_org uuid, p_prefix text, p_key text)
returns text language sql security definer set search_path = public, extensions as $$
  select upper(p_prefix) || '-' || to_char(current_date, 'YYYY') || '-'
         || lpad(public._next_number(p_org, p_key || ':' || to_char(current_date, 'YYYY'))::text, 5, '0');
$$;

create or replace function public._billing(p_org uuid)
returns public.billing_settings language plpgsql security definer set search_path = public, extensions as $$
declare v public.billing_settings;
begin
  select * into v from public.billing_settings where organization_id = p_org;
  if v.organization_id is null then
    perform public._seed_finance_defaults(p_org);
    select * into v from public.billing_settings where organization_id = p_org;
  end if;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- Invoice items and totals
-- ---------------------------------------------------------------------
-- Item JSON: { fee_category_id, description, quantity, unit_price,
--   discount, tax_rate_id }  tax_rate_id: uuid, "none", or absent for
--   the category's default rate. A "discount" category line reduces the
--   invoice and carries no tax.
create or replace function public._add_invoice_items(p_invoice public.invoices, p_items jsonb)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_item  jsonb;
  v_cat   public.fee_categories;
  v_tax   public.tax_rates;
  v_qty   numeric;
  v_price numeric;
  v_disc  numeric;
  v_gross numeric;
  v_taxv  numeric;
  v_kind  public.fee_kind;
  v_n     integer := coalesce((select max(sort_order) from public.invoice_items where invoice_id = p_invoice.id), 0);
begin
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception 'Add at least one line to the invoice' using errcode = 'P0001';
  end if;
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_cat := null; v_tax := null;
    if public._jtext(v_item, 'fee_category_id') is not null then
      select * into v_cat from public.fee_categories
      where id = public._jtext(v_item, 'fee_category_id')::uuid and organization_id = p_invoice.organization_id;
      if v_cat.id is null then
        raise exception 'Unknown charge category' using errcode = 'P0001';
      end if;
    end if;
    v_kind := coalesce(v_cat.kind, 'misc');
    v_qty := coalesce(public._jtext(v_item, 'quantity')::numeric, 1);
    v_price := coalesce(public._jtext(v_item, 'unit_price')::numeric, v_cat.default_amount);
    v_disc := round(coalesce(public._jtext(v_item, 'discount')::numeric, 0), 2);
    if v_price is null or v_price < 0 or v_qty <= 0 or v_disc < 0 then
      raise exception 'Each line needs a quantity above 0 and an amount of 0 or more' using errcode = 'P0001';
    end if;
    v_gross := round(v_qty * v_price, 2);
    if v_disc > v_gross then
      raise exception 'A discount cannot be larger than its line' using errcode = 'P0001';
    end if;
    if v_kind <> 'discount' then
      if public._jtext(v_item, 'tax_rate_id') = 'none' then
        v_tax := null;
      elsif public._jtext(v_item, 'tax_rate_id') is not null then
        select * into v_tax from public.tax_rates
        where id = public._jtext(v_item, 'tax_rate_id')::uuid and organization_id = p_invoice.organization_id and is_active;
        if v_tax.id is null then
          raise exception 'Unknown or inactive tax rate' using errcode = 'P0001';
        end if;
      elsif v_cat.tax_rate_id is not null then
        select * into v_tax from public.tax_rates where id = v_cat.tax_rate_id and is_active;
      end if;
    end if;
    v_taxv := case when v_tax.id is null then 0 else round((v_gross - v_disc) * v_tax.rate_percent / 100, 2) end;
    v_n := v_n + 1;
    insert into public.invoice_items (organization_id, invoice_id, fee_category_id, kind, description, quantity, unit_price,
                                      discount, tax_rate_percent, tax_name, tax_amount, amount, sort_order)
    values (p_invoice.organization_id, p_invoice.id, v_cat.id, v_kind,
            coalesce(public._jtext(v_item, 'description'), v_cat.name, 'Charge'), v_qty, v_price,
            case when v_kind = 'discount' then 0 else v_disc end,
            coalesce(v_tax.rate_percent, 0), v_tax.name, v_taxv,
            case when v_kind = 'discount' then -v_gross else v_gross - v_disc + v_taxv end, v_n);
  end loop;
end $$;

-- Recompute totals, amount paid and status from the ledger.
create or replace function public._recalc_invoice(p_invoice uuid)
returns public.invoices language plpgsql security definer set search_path = public, extensions as $$
declare
  v_inv    public.invoices;
  v_sub    numeric; v_disc numeric; v_tax numeric; v_late numeric; v_paid numeric; v_total numeric;
  v_status public.invoice_status;
begin
  select * into v_inv from public.invoices where id = p_invoice for update;
  select coalesce(sum(case when kind <> 'discount' then round(quantity * unit_price, 2) else 0 end), 0),
         coalesce(sum(case when kind <> 'discount' then discount else -amount end), 0),
         coalesce(sum(tax_amount), 0),
         coalesce(sum(case when kind = 'late_fee' then amount else 0 end), 0)
    into v_sub, v_disc, v_tax, v_late
  from public.invoice_items where invoice_id = p_invoice;
  v_total := v_sub - v_disc + v_tax;
  if v_total < 0 then
    raise exception 'Discounts cannot exceed the charges on an invoice' using errcode = 'P0001';
  end if;
  select coalesce(sum(pa.amount), 0) into v_paid
  from public.payment_allocations pa join public.payments p on p.id = pa.payment_id
  where pa.invoice_id = p_invoice and p.status = 'completed';
  if v_paid > v_total then
    raise exception 'Payments on % would exceed its total', v_inv.invoice_number using errcode = 'P0001';
  end if;

  v_status := case
    when v_inv.status in ('draft', 'cancelled') then v_inv.status
    when v_paid >= v_total then 'paid'
    when v_inv.due_date < current_date then 'overdue'
    when v_paid > 0 then 'partially_paid'
    else 'issued' end;

  update public.invoices
     set subtotal = v_sub, discount_total = v_disc, tax_total = v_tax, late_fee_total = v_late, total = v_total,
         amount_paid = v_paid, status = v_status,
         escalation = case when v_status = 'paid' then 'none' else escalation end
   where id = p_invoice
  returning * into v_inv;
  return v_inv;
end $$;

-- Apply a resident's unused payment credit to their open invoices, oldest due first.
create or replace function public._apply_credit(p_resident uuid)
returns numeric language plpgsql security definer set search_path = public, extensions as $$
declare
  v_pay   record;
  v_inv   record;
  v_left  numeric;
  v_take  numeric;
  v_used  numeric := 0;
begin
  for v_pay in
    select * from public.payments
    where resident_id = p_resident and status = 'completed' and purpose = 'invoice' and unallocated > 0
    order by paid_on, created_at for update
  loop
    v_left := v_pay.unallocated;
    for v_inv in
      select id, balance from public.invoices
      where resident_id = p_resident and status in ('issued', 'partially_paid', 'overdue') and balance > 0
      order by due_date, created_at for update
    loop
      exit when v_left <= 0;
      v_take := least(v_left, v_inv.balance);
      insert into public.payment_allocations (organization_id, payment_id, invoice_id, amount)
      values (v_pay.organization_id, v_pay.id, v_inv.id, v_take);
      v_left := v_left - v_take;
      v_used := v_used + v_take;
      perform public._recalc_invoice(v_inv.id);
    end loop;
    update public.payments set unallocated = v_left where id = v_pay.id;
  end loop;
  return v_used;
end $$;

-- ---------------------------------------------------------------------
-- Invoices
-- ---------------------------------------------------------------------
create or replace function public._lock_resident_for_billing(p_resident uuid, p_permission text)
returns public.residents language plpgsql security definer set search_path = public, extensions as $$
declare v_r public.residents;
begin
  select * into v_r from public.residents where id = p_resident for update;
  if v_r.id is null or not public.has_permission(v_r.organization_id, p_permission, v_r.hostel_id) then
    perform public._forbidden('Resident not found, or you cannot do this for their branch');
  end if;
  perform public._assert_subscription(v_r.organization_id);
  return v_r;
end $$;

create or replace function public.create_invoice(
  p_resident_id  uuid,
  p_items        jsonb,
  p_due_date     date,
  p_issue        boolean default false,
  p_notes        text default null,
  p_period_start date default null,
  p_period_end   date default null
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_r   public.residents := public._lock_resident_for_billing(p_resident_id, 'invoices.manage');
  v_inv public.invoices;
begin
  if p_due_date is null then
    raise exception 'Choose a due date' using errcode = 'P0001';
  end if;
  insert into public.invoices (organization_id, hostel_id, resident_id, allocation_id, invoice_number, kind, status,
                               period_start, period_end, due_date, notes)
  values (v_r.organization_id, v_r.hostel_id, v_r.id,
          (select id from public.bed_allocations where resident_id = v_r.id and status = 'active'),
          'DRAFT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)), 'one_time', 'draft',
          p_period_start, p_period_end, p_due_date, nullif(trim(p_notes), ''))
  returning * into v_inv;
  perform public._add_invoice_items(v_inv, p_items);
  perform public._recalc_invoice(v_inv.id);
  if p_issue then
    perform public.issue_invoice(v_inv.id);
  end if;
  return v_inv.id;
end $$;

create or replace function public.update_invoice_draft(p_invoice_id uuid, p_items jsonb, p_due_date date, p_notes text default null)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_inv public.invoices;
begin
  perform public._require_uid();
  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.id is null or not public.has_permission(v_inv.organization_id, 'invoices.manage', v_inv.hostel_id) then
    perform public._forbidden('Invoice not found');
  end if;
  if v_inv.status <> 'draft' then
    raise exception 'Only draft invoices can be edited' using errcode = 'P0001';
  end if;
  delete from public.invoice_items where invoice_id = v_inv.id;
  update public.invoices set due_date = coalesce(p_due_date, due_date), notes = nullif(trim(p_notes), '') where id = v_inv.id
  returning * into v_inv;
  perform public._add_invoice_items(v_inv, p_items);
  perform public._recalc_invoice(v_inv.id);
end $$;

create or replace function public._issue_invoice(p_invoice uuid)
returns public.invoices language plpgsql security definer set search_path = public, extensions as $$
declare
  v_inv    public.invoices;
  v_prefix text;
begin
  select * into v_inv from public.invoices where id = p_invoice for update;
  if v_inv.status <> 'draft' then
    raise exception 'This invoice is already issued' using errcode = 'P0001';
  end if;
  select coalesce(nullif(invoice_prefix, ''), 'INV') into v_prefix from public.organization_settings where organization_id = v_inv.organization_id;
  update public.invoices
     set status = 'issued', issue_date = current_date,
         invoice_number = public._doc_number(v_inv.organization_id, coalesce(v_prefix, 'INV'), 'invoice')
   where id = v_inv.id;
  perform public._recalc_invoice(v_inv.id);
  perform public._apply_credit(v_inv.resident_id);
  select * into v_inv from public.invoices where id = p_invoice;
  return v_inv;
end $$;

create or replace function public.issue_invoice(p_invoice_id uuid)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_inv public.invoices;
begin
  perform public._require_uid();
  select * into v_inv from public.invoices where id = p_invoice_id;
  if v_inv.id is null or not public.has_permission(v_inv.organization_id, 'invoices.manage', v_inv.hostel_id) then
    perform public._forbidden('Invoice not found');
  end if;
  perform public._assert_subscription(v_inv.organization_id);
  if v_inv.total <= 0 then
    raise exception 'An invoice must have a total above zero' using errcode = 'P0001';
  end if;
  return (public._issue_invoice(v_inv.id)).invoice_number;
end $$;

create or replace function public.cancel_invoice(p_invoice_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_inv public.invoices;
begin
  perform public._require_uid();
  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.id is null or not public.has_permission(v_inv.organization_id, 'invoices.manage', v_inv.hostel_id) then
    perform public._forbidden('Invoice not found');
  end if;
  if v_inv.status = 'cancelled' then
    raise exception 'This invoice is already cancelled' using errcode = 'P0001';
  end if;
  if v_inv.amount_paid > 0 then
    raise exception 'This invoice has payments. Void those payments first.' using errcode = 'P0001';
  end if;
  if nullif(trim(p_reason), '') is null then
    raise exception 'Give a reason for cancelling' using errcode = 'P0001';
  end if;
  update public.invoices
     set status = 'cancelled', cancelled_reason = trim(p_reason), cancelled_at = now(), cancelled_by = auth.uid(), escalation = 'none'
   where id = v_inv.id;
end $$;

-- ---------------------------------------------------------------------
-- Monthly invoices
-- ---------------------------------------------------------------------
create or replace function public._generate_monthly(p_org uuid, p_month date, p_hostel uuid, p_issue boolean, p_only_hostels uuid[])
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_set     public.billing_settings := public._billing(p_org);
  v_start   date := date_trunc('month', p_month)::date;
  v_end     date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_days    integer := extract(day from (date_trunc('month', p_month) + interval '1 month - 1 day'))::integer;
  v_due     date := greatest(v_start, current_date) + v_set.due_in_days;
  v_rent    public.fee_categories;
  v_a       record;
  v_inv     public.invoices;
  v_items   jsonb;
  v_from    date;
  v_created integer := 0;
  v_skipped integer := 0;
begin
  select * into v_rent from public.fee_categories where organization_id = p_org and kind = 'rent' and is_system;
  for v_a in
    select a.*, ro.room_type_id, r.full_name
    from public.bed_allocations a
    join public.beds b on b.id = a.bed_id
    join public.rooms ro on ro.id = b.room_id
    join public.residents r on r.id = a.resident_id
    where a.organization_id = p_org and a.status = 'active' and a.start_date <= v_end
      and r.status = 'active'
      and (p_hostel is null or a.hostel_id = p_hostel)
      and (p_only_hostels is null or a.hostel_id = any (p_only_hostels))
    order by a.hostel_id, r.full_name
  loop
    if exists (select 1 from public.invoices where resident_id = v_a.resident_id and kind = 'monthly'
               and period_start = v_start and status <> 'cancelled') then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    v_from := greatest(v_start, v_a.start_date);
    v_items := jsonb_build_array(jsonb_build_object(
      'fee_category_id', v_rent.id,
      'description', 'Rent · ' || to_char(v_start, 'Mon YYYY')
        || case when v_from > v_start and v_set.prorate_first_month
                then ' (' || (v_end - v_from + 1) || ' of ' || v_days || ' days)' else '' end,
      'quantity', 1,
      'unit_price', case when v_from > v_start and v_set.prorate_first_month
                         then round(v_a.monthly_rent * (v_end - v_from + 1) / v_days, 2)
                         else v_a.monthly_rent end));
    select v_items || coalesce(jsonb_agg(jsonb_build_object(
             'fee_category_id', rs.fee_category_id,
             'description', fc.name || ' · ' || to_char(v_start, 'Mon YYYY'),
             'quantity', 1, 'unit_price', rs.amount) order by fc.name), '[]'::jsonb)
      into v_items
    from public.rent_structures rs join public.fee_categories fc on fc.id = rs.fee_category_id
    where rs.hostel_id = v_a.hostel_id and rs.is_active and fc.is_active
      and (rs.room_type_id is null or rs.room_type_id = v_a.room_type_id);

    insert into public.invoices (organization_id, hostel_id, resident_id, allocation_id, invoice_number, kind, status,
                                 period_start, period_end, due_date)
    values (p_org, v_a.hostel_id, v_a.resident_id, v_a.id,
            'DRAFT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)), 'monthly', 'draft',
            v_start, v_end, v_due)
    returning * into v_inv;
    perform public._add_invoice_items(v_inv, v_items);
    v_inv := public._recalc_invoice(v_inv.id);
    if p_issue and v_inv.total > 0 then
      perform public._issue_invoice(v_inv.id);
    end if;
    v_created := v_created + 1;
  end loop;
  return jsonb_build_object('created', v_created, 'skipped', v_skipped, 'period_start', v_start, 'due_date', v_due);
end $$;

create or replace function public.generate_monthly_invoices(
  p_org uuid, p_month date default current_date, p_hostel_id uuid default null, p_issue boolean default true
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_hostels uuid[];
begin
  perform public._require_uid();
  perform public._assert_subscription(p_org);
  if p_month is null or p_month > current_date + 62 or p_month < current_date - 400 then
    raise exception 'Choose a month within the last year or the next two months' using errcode = 'P0001';
  end if;
  if p_hostel_id is not null then
    if not public.has_permission(p_org, 'invoices.manage', p_hostel_id) then
      perform public._forbidden('You cannot bill this branch');
    end if;
  else
    select array_agg(id) into v_hostels from public.hostels
    where organization_id = p_org and public.has_permission(p_org, 'invoices.manage', id);
    if v_hostels is null then
      perform public._forbidden('You cannot create invoices');
    end if;
  end if;
  return public._generate_monthly(p_org, p_month, p_hostel_id, p_issue, v_hostels);
end $$;

-- ---------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------
create or replace function public._assert_payment_input(p_amount numeric, p_method public.payment_method, p_paid_on date, p_reference text)
returns void language plpgsql set search_path = public, extensions as $$
begin
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount above zero (paise at most)' using errcode = 'P0001';
  end if;
  if p_method = 'deposit_adjustment' then
    raise exception 'Use deposit settlement to adjust a deposit' using errcode = 'P0001';
  end if;
  if p_paid_on is null or p_paid_on > current_date or p_paid_on < current_date - 365 then
    raise exception 'The payment date must be within the last year and not in the future' using errcode = 'P0001';
  end if;
  if p_method in ('upi', 'bank_transfer', 'cheque', 'razorpay') and nullif(trim(p_reference), '') is null then
    raise exception 'Enter the transaction reference for this payment method' using errcode = 'P0001';
  end if;
end $$;

create or replace function public.record_payment(
  p_resident_id     uuid,
  p_amount          numeric,
  p_method          public.payment_method,
  p_paid_on         date default current_date,
  p_reference       text default null,
  p_notes           text default null,
  p_invoice_ids     uuid[] default null,
  p_idempotency_key text default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_r      public.residents;
  v_set    public.billing_settings;
  v_pay    public.payments;
  v_inv    record;
  v_left   numeric;
  v_take   numeric;
  v_applied jsonb := '[]'::jsonb;
begin
  perform public._require_uid();
  -- A retried request returns the payment it already created.
  if nullif(trim(p_idempotency_key), '') is not null then
    select p.* into v_pay from public.payments p join public.residents r on r.id = p.resident_id
    where r.id = p_resident_id and p.organization_id = r.organization_id and p.idempotency_key = trim(p_idempotency_key);
    if v_pay.id is not null then
      return jsonb_build_object('payment_id', v_pay.id, 'receipt_number', v_pay.receipt_number, 'duplicate', true,
                                'credit', v_pay.unallocated);
    end if;
  end if;

  v_r := public._lock_resident_for_billing(p_resident_id, 'payments.record');
  perform public._assert_payment_input(p_amount, p_method, p_paid_on, p_reference);
  v_set := public._billing(v_r.organization_id);

  insert into public.payments (organization_id, hostel_id, resident_id, receipt_number, purpose, amount, unallocated, method,
                               reference, paid_on, notes, idempotency_key)
  values (v_r.organization_id, v_r.hostel_id, v_r.id, public._doc_number(v_r.organization_id, v_set.receipt_prefix, 'receipt'),
          'invoice', p_amount, p_amount, p_method, nullif(trim(p_reference), ''), p_paid_on, nullif(trim(p_notes), ''),
          nullif(trim(p_idempotency_key), ''))
  returning * into v_pay;

  v_left := p_amount;
  for v_inv in
    select i.id, i.invoice_number, i.balance from public.invoices i
    where i.resident_id = v_r.id and i.status in ('issued', 'partially_paid', 'overdue') and i.balance > 0
    order by (p_invoice_ids is not null and i.id = any (p_invoice_ids)) desc, i.due_date, i.created_at
    for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, v_inv.balance);
    insert into public.payment_allocations (organization_id, payment_id, invoice_id, amount)
    values (v_r.organization_id, v_pay.id, v_inv.id, v_take);
    perform public._recalc_invoice(v_inv.id);
    v_left := v_left - v_take;
    v_applied := v_applied || jsonb_build_object('invoice_id', v_inv.id, 'invoice_number', v_inv.invoice_number, 'amount', v_take);
  end loop;
  update public.payments set unallocated = v_left where id = v_pay.id;

  return jsonb_build_object('payment_id', v_pay.id, 'receipt_number', v_pay.receipt_number, 'applied', v_applied,
                            'credit', v_left, 'duplicate', false);
end $$;

create or replace function public.void_payment(p_payment_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_pay public.payments;
  v_dep public.security_deposits;
  v_inv uuid;
begin
  perform public._require_uid();
  select * into v_pay from public.payments where id = p_payment_id for update;
  if v_pay.id is null or not public.has_permission(v_pay.organization_id, 'refunds.manage', v_pay.hostel_id) then
    perform public._forbidden('Payment not found, or you cannot void payments');
  end if;
  if v_pay.status = 'voided' then
    raise exception 'This payment is already voided' using errcode = 'P0001';
  end if;
  if v_pay.method = 'deposit_adjustment' then
    raise exception 'Deposit adjustments are part of a settled deposit and cannot be voided' using errcode = 'P0001';
  end if;
  if nullif(trim(p_reason), '') is null then
    raise exception 'Give a reason for voiding' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.payment_refunds where payment_id = v_pay.id) then
    raise exception 'Part of this payment was refunded, so it cannot be voided' using errcode = 'P0001';
  end if;
  if v_pay.purpose = 'deposit' then
    select * into v_dep from public.security_deposits where id = v_pay.deposit_id for update;
    if v_dep.amount_collected - v_pay.amount < v_dep.amount_deducted + v_dep.amount_adjusted + v_dep.amount_refunded then
      raise exception 'This deposit money has already been used in a settlement' using errcode = 'P0001';
    end if;
    update public.security_deposits
       set amount_collected = amount_collected - v_pay.amount,
           status = case when amount_collected - v_pay.amount > 0 then 'held' else 'pending' end::public.deposit_status
     where id = v_dep.id and status <> 'settled';
  end if;
  update public.payments
     set status = 'voided', void_reason = trim(p_reason), voided_at = now(), voided_by = auth.uid()
   where id = v_pay.id;
  for v_inv in select distinct invoice_id from public.payment_allocations where payment_id = v_pay.id order by 1
  loop
    perform public._recalc_invoice(v_inv);
  end loop;
end $$;

-- Return unused payment credit to the resident.
create or replace function public.refund_payment_credit(
  p_payment_id uuid, p_amount numeric, p_method public.payment_method, p_reason text, p_reference text default null
) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_pay public.payments;
  v_no  text;
begin
  perform public._require_uid();
  select * into v_pay from public.payments where id = p_payment_id for update;
  if v_pay.id is null or not public.has_permission(v_pay.organization_id, 'refunds.manage', v_pay.hostel_id) then
    perform public._forbidden('Payment not found, or you cannot issue refunds');
  end if;
  if v_pay.status <> 'completed' or v_pay.purpose <> 'invoice' then
    raise exception 'Only unused credit on a completed payment can be refunded' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > v_pay.unallocated then
    raise exception 'You can refund up to % from this payment', v_pay.unallocated using errcode = 'P0001';
  end if;
  v_no := public._doc_number(v_pay.organization_id, 'RFD', 'refund');
  insert into public.payment_refunds (organization_id, resident_id, refund_number, payment_id, amount, method, reference, reason)
  values (v_pay.organization_id, v_pay.resident_id, v_no, v_pay.id, p_amount, p_method, nullif(trim(p_reference), ''), trim(p_reason));
  update public.payments set unallocated = unallocated - p_amount where id = v_pay.id;
  return v_no;
end $$;

-- ---------------------------------------------------------------------
-- Late fees and reminders
-- ---------------------------------------------------------------------
create or replace function public._add_late_fee(p_invoice public.invoices, p_amount numeric, p_automatic boolean, p_rule jsonb)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_cat  public.fee_categories;
  v_item uuid;
  v_id   uuid;
begin
  select * into v_cat from public.fee_categories where organization_id = p_invoice.organization_id and kind = 'late_fee' and is_system;
  insert into public.invoice_items (organization_id, invoice_id, fee_category_id, kind, description, quantity, unit_price, amount, sort_order)
  values (p_invoice.organization_id, p_invoice.id, v_cat.id, 'late_fee',
          'Late fee' || case when p_automatic then ' (due ' || to_char(p_invoice.due_date, 'DD Mon YYYY') || ')' else '' end,
          1, p_amount, p_amount, 1000)
  returning id into v_item;
  insert into public.late_fees (organization_id, invoice_id, invoice_item_id, amount, rule, is_automatic)
  values (p_invoice.organization_id, p_invoice.id, v_item, p_amount, coalesce(p_rule, '{}'::jsonb), p_automatic)
  returning id into v_id;
  perform public._recalc_invoice(p_invoice.id);
  return v_id;
end $$;

create or replace function public.apply_late_fee(p_invoice_id uuid, p_amount numeric, p_reason text default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare v_inv public.invoices;
begin
  perform public._require_uid();
  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.id is null or not public.has_permission(v_inv.organization_id, 'invoices.manage', v_inv.hostel_id) then
    perform public._forbidden('Invoice not found');
  end if;
  if v_inv.status not in ('issued', 'partially_paid', 'overdue') then
    raise exception 'Late fees apply only to unpaid issued invoices' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter a late fee above zero' using errcode = 'P0001';
  end if;
  return public._add_late_fee(v_inv, round(p_amount, 2), false, jsonb_build_object('manual', true, 'reason', nullif(trim(p_reason), '')));
end $$;

create or replace function public.waive_late_fee(p_late_fee_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_fee public.late_fees;
  v_inv public.invoices;
begin
  perform public._require_uid();
  select * into v_fee from public.late_fees where id = p_late_fee_id for update;
  select * into v_inv from public.invoices where id = v_fee.invoice_id for update;
  if v_fee.id is null or not public.has_permission(v_inv.organization_id, 'invoices.manage', v_inv.hostel_id) then
    perform public._forbidden('Late fee not found');
  end if;
  if v_fee.waived_at is not null then
    raise exception 'This late fee is already waived' using errcode = 'P0001';
  end if;
  if nullif(trim(p_reason), '') is null then
    raise exception 'Give a reason for waiving' using errcode = 'P0001';
  end if;
  if v_inv.amount_paid > v_inv.total - v_fee.amount then
    raise exception 'Payments already cover part of this late fee. Void or refund them first.' using errcode = 'P0001';
  end if;
  update public.late_fees set waived_at = now(), waived_by = auth.uid(), waived_reason = trim(p_reason), invoice_item_id = null
   where id = v_fee.id;
  delete from public.invoice_items where id = v_fee.invoice_item_id;
  perform public._recalc_invoice(v_inv.id);
end $$;

create or replace function public.record_invoice_reminder(p_invoice_id uuid, p_channel text, p_note text default null)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_inv public.invoices;
begin
  perform public._require_uid();
  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.id is null or not (public.has_permission(v_inv.organization_id, 'payments.record', v_inv.hostel_id)
                               or public.has_permission(v_inv.organization_id, 'invoices.manage', v_inv.hostel_id)) then
    perform public._forbidden('Invoice not found');
  end if;
  if v_inv.status not in ('issued', 'partially_paid', 'overdue') then
    raise exception 'Reminders are only for unpaid invoices' using errcode = 'P0001';
  end if;
  insert into public.invoice_reminders (organization_id, invoice_id, channel, note, sent_by)
  values (v_inv.organization_id, v_inv.id, p_channel, nullif(trim(p_note), ''), auth.uid());
  update public.invoices set last_reminder_at = now(), reminder_count = reminder_count + 1 where id = v_inv.id;
end $$;

-- ---------------------------------------------------------------------
-- Security deposits
-- ---------------------------------------------------------------------
-- A new stay with a deposit opens a deposit record; a transfer moves it.
create or replace function public._allocation_deposit()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.previous_allocation_id is not null then
    update public.security_deposits set allocation_id = new.id, hostel_id = new.hostel_id
     where resident_id = new.resident_id and status <> 'settled';
  elsif new.security_deposit > 0
        and not exists (select 1 from public.security_deposits where resident_id = new.resident_id and status <> 'settled') then
    insert into public.security_deposits (organization_id, hostel_id, resident_id, allocation_id, amount_required)
    values (new.organization_id, new.hostel_id, new.resident_id, new.id, new.security_deposit);
  end if;
  return new;
end $$;
create trigger trg_bed_allocations_deposit after insert on public.bed_allocations
  for each row execute function public._allocation_deposit();

-- Stays that started before Phase 4.
insert into public.security_deposits (organization_id, hostel_id, resident_id, allocation_id, amount_required)
select a.organization_id, a.hostel_id, a.resident_id, a.id, a.security_deposit
from public.bed_allocations a
where a.status = 'active' and a.security_deposit > 0
  and not exists (select 1 from public.security_deposits d where d.resident_id = a.resident_id and d.status <> 'settled');

create or replace function public.open_security_deposit(p_resident_id uuid, p_amount numeric)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_r  public.residents := public._lock_resident_for_billing(p_resident_id, 'deposits.manage');
  v_id uuid;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter a deposit amount above zero' using errcode = 'P0001';
  end if;
  select id into v_id from public.security_deposits where resident_id = v_r.id and status <> 'settled' for update;
  if v_id is not null then
    update public.security_deposits set amount_required = round(p_amount, 2) where id = v_id;
    return v_id;
  end if;
  insert into public.security_deposits (organization_id, hostel_id, resident_id, allocation_id, amount_required)
  values (v_r.organization_id, v_r.hostel_id, v_r.id,
          (select id from public.bed_allocations where resident_id = v_r.id and status = 'active'), round(p_amount, 2))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.record_deposit_payment(
  p_deposit_id uuid, p_amount numeric, p_method public.payment_method, p_paid_on date default current_date,
  p_reference text default null, p_notes text default null, p_idempotency_key text default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_dep public.security_deposits;
  v_set public.billing_settings;
  v_pay public.payments;
begin
  perform public._require_uid();
  select * into v_dep from public.security_deposits where id = p_deposit_id for update;
  if v_dep.id is null or not (public.has_permission(v_dep.organization_id, 'deposits.manage', v_dep.hostel_id)
                               or public.has_permission(v_dep.organization_id, 'payments.record', v_dep.hostel_id)) then
    perform public._forbidden('Deposit not found');
  end if;
  if nullif(trim(p_idempotency_key), '') is not null then
    select * into v_pay from public.payments where organization_id = v_dep.organization_id and idempotency_key = trim(p_idempotency_key);
    if v_pay.id is not null then
      return jsonb_build_object('payment_id', v_pay.id, 'receipt_number', v_pay.receipt_number, 'duplicate', true);
    end if;
  end if;
  perform public._assert_subscription(v_dep.organization_id);
  perform public._assert_payment_input(p_amount, p_method, p_paid_on, p_reference);
  if v_dep.status = 'settled' then
    raise exception 'This deposit is already settled' using errcode = 'P0001';
  end if;
  if v_dep.amount_collected + p_amount > v_dep.amount_required then
    raise exception 'Only % is still due on this deposit', v_dep.amount_required - v_dep.amount_collected using errcode = 'P0001';
  end if;
  v_set := public._billing(v_dep.organization_id);
  insert into public.payments (organization_id, hostel_id, resident_id, receipt_number, purpose, deposit_id, amount, unallocated,
                               method, reference, paid_on, notes, idempotency_key)
  values (v_dep.organization_id, v_dep.hostel_id, v_dep.resident_id,
          public._doc_number(v_dep.organization_id, v_set.receipt_prefix, 'receipt'), 'deposit', v_dep.id, p_amount, 0,
          p_method, nullif(trim(p_reference), ''), p_paid_on, nullif(trim(p_notes), ''), nullif(trim(p_idempotency_key), ''))
  returning * into v_pay;
  update public.security_deposits set amount_collected = amount_collected + p_amount, status = 'held' where id = v_dep.id;
  return jsonb_build_object('payment_id', v_pay.id, 'receipt_number', v_pay.receipt_number, 'duplicate', false);
end $$;

-- Settle at move-out: deductions, then (optionally) clear unpaid
-- invoices from the deposit, then refund what's left.
create or replace function public.settle_deposit(
  p_deposit_id       uuid,
  p_deduction        numeric default 0,
  p_deduction_notes  text default null,
  p_adjust_dues      boolean default true,
  p_refund_method    public.payment_method default null,
  p_refund_reference text default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_dep      public.security_deposits;
  v_set      public.billing_settings;
  v_avail    numeric;
  v_due      numeric := 0;
  v_adjust   numeric := 0;
  v_refund   numeric;
  v_pay      jsonb;
  v_refno    text;
  v_payment  public.payments;
  v_inv      record;
  v_left     numeric;
  v_take     numeric;
begin
  perform public._require_uid();
  select * into v_dep from public.security_deposits where id = p_deposit_id for update;
  if v_dep.id is null or not public.has_permission(v_dep.organization_id, 'deposits.manage', v_dep.hostel_id) then
    perform public._forbidden('Deposit not found, or you cannot settle deposits');
  end if;
  if v_dep.status = 'settled' then
    raise exception 'This deposit is already settled' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.bed_allocations where resident_id = v_dep.resident_id and status = 'active') then
    raise exception 'End the bed allocation before settling the deposit' using errcode = 'P0001';
  end if;
  p_deduction := round(coalesce(p_deduction, 0), 2);
  v_avail := v_dep.amount_collected - v_dep.amount_deducted - v_dep.amount_adjusted - v_dep.amount_refunded;
  if p_deduction < 0 or p_deduction > v_avail then
    raise exception 'Deductions can be up to %', v_avail using errcode = 'P0001';
  end if;
  if p_deduction > 0 and nullif(trim(p_deduction_notes), '') is null then
    raise exception 'Explain the deductions' using errcode = 'P0001';
  end if;
  v_avail := v_avail - p_deduction;
  v_set := public._billing(v_dep.organization_id);

  if p_adjust_dues and v_avail > 0 then
    select coalesce(sum(balance), 0) into v_due from public.invoices
    where resident_id = v_dep.resident_id and status in ('issued', 'partially_paid', 'overdue');
    v_adjust := least(v_avail, v_due);
    if v_adjust > 0 then
      insert into public.payments (organization_id, hostel_id, resident_id, receipt_number, purpose, amount, unallocated,
                                   method, paid_on, notes)
      values (v_dep.organization_id, v_dep.hostel_id, v_dep.resident_id,
              public._doc_number(v_dep.organization_id, v_set.receipt_prefix, 'receipt'), 'invoice', v_adjust, 0,
              'deposit_adjustment', current_date, 'Adjusted from security deposit')
      returning * into v_payment;
      v_left := v_adjust;
      for v_inv in
        select id, balance from public.invoices
        where resident_id = v_dep.resident_id and status in ('issued', 'partially_paid', 'overdue') and balance > 0
        order by due_date, created_at for update
      loop
        exit when v_left <= 0;
        v_take := least(v_left, v_inv.balance);
        insert into public.payment_allocations (organization_id, payment_id, invoice_id, amount)
        values (v_dep.organization_id, v_payment.id, v_inv.id, v_take);
        perform public._recalc_invoice(v_inv.id);
        v_left := v_left - v_take;
      end loop;
    end if;
  end if;

  v_refund := v_avail - v_adjust;
  if v_refund > 0 then
    if p_refund_method is null then
      raise exception '% is left to refund: choose how it is paid back', v_refund using errcode = 'P0001';
    end if;
    v_refno := public._doc_number(v_dep.organization_id, 'RFD', 'refund');
    insert into public.payment_refunds (organization_id, resident_id, refund_number, deposit_id, amount, method, reference, reason)
    values (v_dep.organization_id, v_dep.resident_id, v_refno, v_dep.id, v_refund, p_refund_method,
            nullif(trim(p_refund_reference), ''), 'Security deposit refund');
  end if;

  update public.security_deposits
     set amount_deducted = amount_deducted + p_deduction,
         amount_adjusted = amount_adjusted + v_adjust,
         amount_refunded = amount_refunded + v_refund,
         deduction_notes = coalesce(nullif(trim(p_deduction_notes), ''), deduction_notes),
         status = 'settled', settled_at = now(), settled_by = auth.uid()
   where id = v_dep.id;

  return jsonb_build_object('deducted', p_deduction, 'adjusted', v_adjust, 'refunded', v_refund, 'refund_number', v_refno,
                            'receipt_number', v_payment.receipt_number);
end $$;

-- ---------------------------------------------------------------------
-- Daily billing job: overdue status, late fees, escalation, and monthly
-- invoices for organizations that turned on automatic billing.
-- ---------------------------------------------------------------------
create or replace function public.process_billing()
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_inv      record;
  v_li       public.invoices;
  v_set      public.billing_settings;
  v_fee      numeric;
  v_overdue  integer := 0;
  v_fees     integer := 0;
  v_gen      integer := 0;
  v_org      record;
begin
  -- 1. Status: anything past due becomes overdue.
  for v_inv in
    select id from public.invoices where status in ('issued', 'partially_paid') and due_date < current_date and balance > 0
    order by id for update
  loop
    perform public._recalc_invoice(v_inv.id);
    v_overdue := v_overdue + 1;
  end loop;

  -- 2. Late fees after the grace period (once per invoice).
  for v_li in
    select i.* from public.invoices i
    join public.billing_settings s on s.organization_id = i.organization_id
    join public.organizations o on o.id = i.organization_id and o.status = 'active'
    where i.status = 'overdue' and s.late_fee_type <> 'none' and s.late_fee_value > 0
      and i.due_date + s.late_fee_grace_days < current_date
      and not exists (select 1 from public.late_fees lf where lf.invoice_id = i.id and lf.is_automatic)
    order by i.id for update of i
  loop
    v_set := public._billing(v_li.organization_id);
    v_fee := case v_set.late_fee_type
               when 'fixed' then v_set.late_fee_value
               else round((v_li.total - v_li.late_fee_total) * v_set.late_fee_value / 100, 2) end;
    if v_set.late_fee_max is not null then
      v_fee := least(v_fee, v_set.late_fee_max);
    end if;
    if v_fee > 0 then
      perform public._add_late_fee(v_li, v_fee, true,
        jsonb_build_object('type', v_set.late_fee_type, 'value', v_set.late_fee_value, 'grace_days', v_set.late_fee_grace_days,
                           'max', v_set.late_fee_max));
      v_fees := v_fees + 1;
    end if;
  end loop;

  -- 3. Escalation: 7 days overdue → accountant, 15 days → admin.
  update public.invoices
     set escalation = case when current_date - due_date >= 15 then 'admin' else 'accountant' end::public.escalation_level
   where status = 'overdue' and current_date - due_date >= 7
     and escalation is distinct from (case when current_date - due_date >= 15 then 'admin' else 'accountant' end)::public.escalation_level;

  -- 4. Automatic monthly invoices on the billing day (needs the automations feature).
  for v_org in
    select s.organization_id from public.billing_settings s
    join public.organizations o on o.id = s.organization_id and o.status = 'active'
    where s.auto_generate and s.invoice_day = extract(day from current_date)::integer
  loop
    if public.org_subscription_active(v_org.organization_id) and public.org_feature_enabled(v_org.organization_id, 'automations') then
      v_gen := v_gen + coalesce((public._generate_monthly(v_org.organization_id, current_date, null, true, null) ->> 'created')::integer, 0);
    end if;
  end loop;

  return jsonb_build_object('overdue', v_overdue, 'late_fees', v_fees, 'generated', v_gen);
end $$;

-- ---------------------------------------------------------------------
-- Dashboards
-- ---------------------------------------------------------------------
create or replace function public.get_finance_summary(p_org uuid, p_hostel_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_hostels uuid[];
  v_month   date := date_trunc('month', current_date)::date;
  v_exp     boolean;
begin
  perform public._require_uid();
  select array_agg(id) into v_hostels from public.hostels
  where organization_id = p_org and (p_hostel_id is null or id = p_hostel_id)
    and public.has_permission(p_org, 'finance.view', id);
  if v_hostels is null then
    perform public._forbidden('You cannot view finance for this branch');
  end if;
  v_exp := public.has_permission(p_org, 'expenses.manage') or public.has_permission(p_org, 'finance.view');

  return jsonb_build_object(
    'month_billed', (select coalesce(sum(total), 0) from public.invoices
                     where hostel_id = any (v_hostels) and status not in ('draft', 'cancelled') and issue_date >= v_month),
    'month_collected', (select coalesce(sum(amount), 0) from public.payments
                        where hostel_id = any (v_hostels) and status = 'completed' and purpose = 'invoice'
                          and method <> 'deposit_adjustment' and paid_on >= v_month),
    'outstanding', (select coalesce(sum(balance), 0) from public.invoices
                    where hostel_id = any (v_hostels) and status in ('issued', 'partially_paid', 'overdue')),
    'overdue_amount', (select coalesce(sum(balance), 0) from public.invoices where hostel_id = any (v_hostels) and status = 'overdue'),
    'overdue_invoices', (select count(*) from public.invoices where hostel_id = any (v_hostels) and status = 'overdue'),
    'defaulters', (select count(distinct resident_id) from public.invoices where hostel_id = any (v_hostels) and status = 'overdue'),
    'draft_invoices', (select count(*) from public.invoices where hostel_id = any (v_hostels) and status = 'draft'),
    'deposits_held', (select coalesce(sum(amount_collected - amount_deducted - amount_adjusted - amount_refunded), 0)
                      from public.security_deposits where hostel_id = any (v_hostels) and status <> 'settled'),
    'deposits_pending', (select coalesce(sum(amount_required - amount_collected), 0)
                         from public.security_deposits where hostel_id = any (v_hostels) and status <> 'settled'),
    'upcoming_dues', coalesce((
      select jsonb_agg(x order by x ->> 'due_date') from (
        select jsonb_build_object('invoice_id', i.id, 'invoice_number', i.invoice_number, 'resident_id', i.resident_id,
                                  'resident_name', r.full_name, 'due_date', i.due_date, 'balance', i.balance) x
        from public.invoices i join public.residents r on r.id = i.resident_id
        where i.hostel_id = any (v_hostels) and i.status in ('issued', 'partially_paid')
          and i.due_date between current_date and current_date + 7
        order by i.due_date limit 10) s), '[]'::jsonb),
    'monthly', (
      select jsonb_agg(jsonb_build_object(
        'month', to_char(m, 'YYYY-MM'),
        'billed', (select coalesce(sum(total), 0) from public.invoices
                   where hostel_id = any (v_hostels) and status not in ('draft', 'cancelled')
                     and issue_date >= m and issue_date < m + interval '1 month'),
        'collected', (select coalesce(sum(amount), 0) from public.payments
                      where hostel_id = any (v_hostels) and status = 'completed' and purpose = 'invoice'
                        and method <> 'deposit_adjustment' and paid_on >= m and paid_on < m + interval '1 month'),
        'expenses', case when v_exp then (select coalesce(sum(amount), 0) from public.expenses e
                      where e.organization_id = p_org and e.spent_on >= m and e.spent_on < m + interval '1 month'
                        and ((e.hostel_id is null and p_hostel_id is null and public.has_org_permission(p_org, 'finance.view'))
                             or e.hostel_id = any (v_hostels))) end,
        -- Residents with an invoice due that month that is still unpaid
        -- past its due date, or was paid late.
        'late_payers', (select count(distinct i.resident_id) from public.invoices i
                        where i.hostel_id = any (v_hostels) and i.status not in ('draft', 'cancelled')
                          and i.due_date >= m and i.due_date < m + interval '1 month' and i.due_date < current_date
                          and (i.status = 'overdue'
                               or exists (select 1 from public.payment_allocations pa join public.payments p on p.id = pa.payment_id
                                          where pa.invoice_id = i.id and p.status = 'completed' and p.paid_on > i.due_date)))
      ) order by m)
      from generate_series(v_month - interval '11 months', v_month, interval '1 month') m)
  );
end $$;

create or replace function public.get_defaulters(p_org uuid, p_hostel_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_hostels uuid[];
begin
  perform public._require_uid();
  select array_agg(id) into v_hostels from public.hostels
  where organization_id = p_org and (p_hostel_id is null or id = p_hostel_id)
    and public.has_permission(p_org, 'finance.view', id);
  if v_hostels is null then
    perform public._forbidden('You cannot view finance for this branch');
  end if;
  return coalesce((
    select jsonb_agg(row order by (row ->> 'days_overdue')::int desc, (row ->> 'pending')::numeric desc)
    from (
      select jsonb_build_object(
        'resident_id', r.id, 'full_name', r.full_name, 'resident_code', r.resident_code, 'phone', r.phone,
        'photo_path', r.photo_path, 'hostel_id', r.hostel_id, 'hostel_name', h.name,
        'room', (select 'Room ' || ro.room_number || ' · Bed ' || b.label from public.bed_allocations a
                 join public.beds b on b.id = a.bed_id join public.rooms ro on ro.id = b.room_id
                 where a.resident_id = r.id and a.status = 'active'),
        'pending', sum(i.balance),
        'overdue_invoices', count(*),
        'oldest_invoice_id', (array_agg(i.id order by i.due_date))[1],
        'oldest_invoice_number', (array_agg(i.invoice_number order by i.due_date))[1],
        'due_date', min(i.due_date),
        'days_overdue', current_date - min(i.due_date),
        'last_reminder_at', max(i.last_reminder_at),
        'reminders', sum(i.reminder_count),
        'escalation', (array_agg(i.escalation order by i.escalation desc))[1],
        'guardian', (select jsonb_build_object('full_name', g.full_name, 'phone', g.phone, 'relationship', rg.relationship,
                                               'verified', g.verification_status = 'verified')
                     from public.resident_guardians rg join public.guardians g on g.id = rg.guardian_id
                     where rg.resident_id = r.id order by rg.is_primary desc limit 1),
        'last_payment', (select jsonb_build_object('amount', p.amount, 'paid_on', p.paid_on, 'receipt_number', p.receipt_number)
                         from public.payments p where p.resident_id = r.id and p.status = 'completed' and p.purpose = 'invoice'
                         order by p.paid_on desc, p.created_at desc limit 1)
      ) as row
      from public.invoices i
      join public.residents r on r.id = i.resident_id
      join public.hostels h on h.id = r.hostel_id
      where i.hostel_id = any (v_hostels) and i.status = 'overdue'
      group by r.id, h.name
    ) s), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- Portals
-- ---------------------------------------------------------------------
create or replace function public.get_resident_finance()
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_uid uuid := public._require_uid();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'organization_id', r.organization_id,
      'outstanding', (select coalesce(sum(balance), 0) from public.invoices where resident_id = r.id and status in ('issued', 'partially_paid', 'overdue')),
      'overdue', (select coalesce(sum(balance), 0) from public.invoices where resident_id = r.id and status = 'overdue'),
      'next_due', (select jsonb_build_object('invoice_number', invoice_number, 'due_date', due_date, 'balance', balance)
                   from public.invoices where resident_id = r.id and status in ('issued', 'partially_paid', 'overdue')
                   order by due_date limit 1),
      'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'invoice_number', i.invoice_number, 'status', i.status,
                              'issue_date', i.issue_date, 'due_date', i.due_date, 'total', i.total, 'balance', i.balance,
                              'period_start', i.period_start) order by i.due_date desc)
                            from (select * from public.invoices where resident_id = r.id and status not in ('draft')
                                  order by due_date desc limit 24) i), '[]'::jsonb),
      'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'receipt_number', p.receipt_number, 'amount', p.amount,
                              'method', p.method, 'paid_on', p.paid_on, 'purpose', p.purpose, 'status', p.status) order by p.paid_on desc)
                            from (select * from public.payments where resident_id = r.id order by paid_on desc, created_at desc limit 24) p), '[]'::jsonb),
      'deposit', (select jsonb_build_object('required', amount_required, 'collected', amount_collected, 'status', status)
                  from public.security_deposits where resident_id = r.id order by created_at desc limit 1)
    ))
    from public.residents r
    where r.user_id = v_uid and public.is_assigned_resident(r.id)
  ), '[]'::jsonb);
end $$;

-- Rent status for verified guardians only.
create or replace function public.get_guardian_finance()
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_uid uuid := public._require_uid();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'resident_id', r.id,
      'full_name', r.full_name,
      'outstanding', (select coalesce(sum(balance), 0) from public.invoices where resident_id = r.id and status in ('issued', 'partially_paid', 'overdue')),
      'overdue', (select coalesce(sum(balance), 0) from public.invoices where resident_id = r.id and status = 'overdue'),
      'next_due_date', (select min(due_date) from public.invoices where resident_id = r.id and status in ('issued', 'partially_paid', 'overdue')),
      'last_payment', (select jsonb_build_object('amount', amount, 'paid_on', paid_on) from public.payments
                       where resident_id = r.id and status = 'completed' and purpose = 'invoice' order by paid_on desc limit 1)
    ))
    from public.residents r
    where r.status <> 'left' and public.is_linked_guardian(r.id, true)
  ), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- Function privileges (same rule as earlier phases)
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

-- Daily at 00:30 (UTC on Supabase).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('hostelhub-billing', '30 0 * * *', 'select public.process_billing()');
  end if;
end $$;
