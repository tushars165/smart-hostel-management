-- Revoke default PUBLIC/authenticated execute privilege on trigger helper _org_default_theme().
revoke execute on function public._org_default_theme() from public, anon, authenticated;
grant execute on function public._org_default_theme() to service_role;
