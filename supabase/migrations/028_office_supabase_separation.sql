-- Separate the Office app from Supabase (Explorer-only backend, Free plan).
-- Applied live via dashboard SQL Editor + dashboard function deletion (2026-12-06):
--   * cron job office-worker-tick disabled (was every minute -> Edge egress)
--   * grants on office_*/ofc_* tables and sequences revoked from
--     public/anon/authenticated (data preserved, access cut)
--   * Edge Functions office-worker and office-relay deleted in the dashboard
--     (code remains in supabase/functions/ for a possible future redeploy)
-- Explorer remains on Supabase: mufassir_sync/pairing, explorer-quran-import
-- (Verify JWT on), explorer-quran-reconcile (Verify JWT off, own auth),
-- and cron job explorer-quran-reconcile-every-15m stay untouched.
-- This block is re-runnable: it reasserts the separated state.

select cron.alter_job(jobid, active := false)
from cron.job
where jobname = 'office-worker-tick';

do $do$
declare
  r record;
begin
  for r in
    select tablename
    from pg_tables
    where schemaname = 'public'
      and (tablename like 'office\_%' or tablename like 'ofc\_%')
  loop
    execute format('revoke all on public.%I from public, anon, authenticated', r.tablename);
  end loop;

  for r in
    select sequence_name
    from information_schema.sequences
    where sequence_schema = 'public'
      and (sequence_name like 'office\_%' or sequence_name like 'ofc\_%')
  loop
    execute format('revoke all on sequence public.%I from public, anon, authenticated', r.sequence_name);
  end loop;
end $do$;
