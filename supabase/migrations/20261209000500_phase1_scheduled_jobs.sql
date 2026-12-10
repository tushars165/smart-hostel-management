-- =====================================================================
-- HostelHub · Phase 1 · Scheduled jobs
-- Uses pg_cron when the database provides it (Supabase does). Skipped
-- silently elsewhere (e.g. the in-process test database).
-- =====================================================================
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule(
      'hostelhub-subscription-lifecycle',
      '15 * * * *',
      'select public.process_subscription_lifecycle()'
    );
  end if;
end $$;
