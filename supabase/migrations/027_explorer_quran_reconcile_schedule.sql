-- Explorer Quran orphan reconciliation: internal scheduling via pg_cron + pg_net.
-- Applied live via dashboard SQL Editor (2026-12-06) and verified end-to-end:
-- cron job active (*/15), manual net.http_post trigger returned HTTP 200.
--
-- Prerequisite (value never stored in the repo): a secret named
-- EXPLORER_RECONCILE_SECRET must exist both in Vault
-- (vault.decrypted_secrets) and in Edge Function secrets, with the same
-- value. It was generated in the dashboard and set through the UI;
-- rotate it in both places together if ever needed.

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $do$
begin
  if exists (
    select 1 from vault.decrypted_secrets
    where name = 'EXPLORER_RECONCILE_SECRET'
  ) and not exists (
    select 1 from cron.job
    where jobname = 'explorer-quran-reconcile-every-15m'
  ) then
    perform cron.schedule(
      'explorer-quran-reconcile-every-15m',
      '*/15 * * * *',
      $cron$
        select net.http_post(
          url := 'https://fksjltytevcmpjxzamhp.supabase.co/functions/v1/explorer-quran-reconcile',
          headers := jsonb_build_object(
            'x-reconcile-secret',
            (select decrypted_secret from vault.decrypted_secrets
             where name = 'EXPLORER_RECONCILE_SECRET'),
            'Content-Type', 'application/json'
          ),
          body := '{}'::jsonb,
          timeout_milliseconds := 60000
        );
      $cron$
    );
  end if;
end $do$;
