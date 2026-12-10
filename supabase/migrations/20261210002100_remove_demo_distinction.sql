-- Remove demo-tenant exclusion from platform_overview() so platform analytics reflect all organizations.
create or replace function public.platform_overview()
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not public.is_platform_admin() then
    perform public._forbidden();
  end if;
  return jsonb_build_object(
    'organizations', (select count(*) from public.organizations),
    'active_subscriptions', (select count(*) from public.subscriptions where status in ('trialing', 'active')),
    'organizations_by_status', (
      select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
      from (select status, count(*) n from public.organizations group by status) s),
    'users', (select count(*) from public.profiles),
    'subscriptions_by_plan', (
      select coalesce(jsonb_agg(jsonb_build_object('plan', p.name, 'status', s.status, 'count', s.n) order by p.sort_order), '[]'::jsonb)
      from (select plan_id, status, count(*) n from public.subscriptions
            where status in ('trialing', 'active', 'past_due') group by plan_id, status) s
      join public.plans p on p.id = s.plan_id),
    'signups_by_month', (
      select coalesce(jsonb_agg(jsonb_build_object('month', m, 'count', n) order by m), '[]'::jsonb)
      from (select to_char(date_trunc('month', created_at), 'YYYY-MM') m, count(*) n
            from public.organizations where created_at > now() - interval '12 months' group by 1) x)
  );
end $$;
