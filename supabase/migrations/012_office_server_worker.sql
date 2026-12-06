-- Always-on Office worker, running entirely inside the project's own Supabase:
-- pg_cron calls the `office-worker` Edge Function every minute through pg_net.
-- No GitHub schedule, no extra account, no new secret: the function trusts a
-- random token generated here and stored in a service-role-only table.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

create table if not exists public.office_worker_config (
  id int primary key default 1 check (id = 1),
  token text not null default encode(gen_random_bytes(32), 'hex'),
  enabled boolean not null default true,
  duties_per_day int not null default 12 check (duties_per_day between 0 and 200),
  duty_gap_minutes int not null default 120 check (duty_gap_minutes between 5 and 1440),
  tasks_per_tick int not null default 1 check (tasks_per_tick between 1 and 3),
  updated_at timestamptz not null default now()
);
insert into public.office_worker_config (id) values (1) on conflict (id) do nothing;
alter table public.office_worker_config enable row level security;
revoke all on public.office_worker_config from anon, authenticated;
grant all on public.office_worker_config to service_role;

-- One row per user: rotation pointer + last duty time (for the daily cap).
create table if not exists public.office_worker_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  duty_cursor int not null default 0,
  last_duty_at timestamptz,
  last_tick_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);
alter table public.office_worker_state enable row level security;
revoke all on public.office_worker_state from anon, authenticated;
grant all on public.office_worker_state to service_role;

-- Server-created duties have task_ref 'srv-…'; the app imports their results.
create index if not exists office_ai_task_srv_idx
  on public.office_ai_task_queue (user_id, created_at desc) where task_ref like 'srv-%';

-- Reschedule idempotently.
do $$
begin
  perform cron.unschedule('office-worker-tick')
   where exists (select 1 from cron.job where jobname = 'office-worker-tick');
exception when others then null;
end $$;

select cron.schedule(
  'office-worker-tick',
  '* * * * *',
  $job$
  select net.http_post(
    url := 'https://fksjltytevcmpjxzamhp.supabase.co/functions/v1/office-worker',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-worker-token', (select token from public.office_worker_config where id = 1)
    ),
    body := '{"action":"tick"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $job$
);
