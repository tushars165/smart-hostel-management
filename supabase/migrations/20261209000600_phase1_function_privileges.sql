-- =====================================================================
-- HostelHub · Phase 1 · Function privilege hardening
--
-- Supabase's default privileges grant EXECUTE on every new public
-- function directly to anon/authenticated/service_role. Revoking from
-- PUBLIC (earlier migrations) does not remove those direct grants, so
-- internal helpers were callable through /rest/v1/rpc. This removes them
-- and pins search_path on the remaining non-definer functions.
--
-- Rule for later phases: every new function must end with an explicit
-- revoke/grant like the block below.
-- =====================================================================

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
    -- Nothing in HostelHub is callable without signing in.
    execute format('revoke execute on function %s from anon', f.sig);

    -- Internal helpers, trigger functions and scheduled jobs are not API endpoints.
    if left(f.proname, 1) = '_' or f.ret = 'trigger' or f.proname = 'process_subscription_lifecycle' then
      execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    end if;
  end loop;
end $$;

alter function public.set_updated_at()            set search_path = public, extensions;
alter function public.protect_profile_columns()   set search_path = public, extensions;
alter function public.member_roles_check_org()    set search_path = public, extensions;
alter function public.audit_logs_immutable()      set search_path = public, extensions;
alter function public._require_uid()              set search_path = public, extensions;
alter function public._forbidden(text)            set search_path = public, extensions;
