-- Dedicated owner-scoped queue for AI-assisted work.
-- Apply this migration in Supabase before enabling the GitHub worker.
-- Model provider keys remain in GitHub Actions secrets; never add them here.

create table if not exists public.office_ai_task_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  task_ref text not null,
  agent_id text not null,
  title text not null,
  description text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'running', 'done', 'failed')),
  run_after timestamptz not null default now(),
  attempts int not null default 0,
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, task_ref)
);

create index if not exists office_ai_task_due_idx
  on public.office_ai_task_queue (status, run_after) where status = 'pending';
create index if not exists office_ai_task_owner_idx
  on public.office_ai_task_queue (user_id, created_at desc);

alter table public.office_ai_task_queue enable row level security;
revoke all on public.office_ai_task_queue from anon;
grant select, insert on public.office_ai_task_queue to authenticated;
grant all on public.office_ai_task_queue to service_role;
revoke update, delete on public.office_ai_task_queue from authenticated;
drop policy if exists office_ai_task_select_own on public.office_ai_task_queue;
create policy office_ai_task_select_own on public.office_ai_task_queue
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists office_ai_task_insert_own on public.office_ai_task_queue;
create policy office_ai_task_insert_own on public.office_ai_task_queue
  for insert to authenticated with check (auth.uid() = user_id);
-- No client UPDATE/DELETE policy: only service_role RPCs claim and finish jobs.

create or replace function public.office_ai_task_claim(p_user_id uuid, p_limit int default 5)
returns table (
  id uuid, user_id uuid, task_ref text, agent_id text,
  title text, description text, attempts int
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user_id is null then raise exception 'owner user id required'; end if;
  return query
  with picked as (
    select q.id
      from public.office_ai_task_queue q
     where q.user_id = p_user_id
       and ((q.status = 'pending' and q.run_after <= now())
         or (q.status = 'running' and q.updated_at < now() - interval '15 minutes'))
     order by q.run_after, q.created_at
     limit greatest(1, least(coalesce(p_limit, 5), 10))
       for update skip locked
  )
  update public.office_ai_task_queue q
     set status = 'running', attempts = q.attempts + 1, updated_at = now()
    from picked
   where q.id = picked.id
  returning q.id, q.user_id, q.task_ref, q.agent_id, q.title, q.description, q.attempts;
end;
$$;

create or replace function public.office_ai_task_finish(
  p_id uuid, p_user_id uuid, p_status text, p_result jsonb
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare v_done boolean := false;
begin
  if p_status not in ('done', 'failed', 'pending') then raise exception 'invalid AI queue status'; end if;
  update public.office_ai_task_queue q
     set status = p_status, result = coalesce(p_result, '{}'::jsonb), updated_at = now()
   where q.id = p_id and q.user_id = p_user_id and q.status = 'running'
   returning true into v_done;
  return coalesce(v_done, false);
end;
$$;

revoke all on function public.office_ai_task_claim(uuid, int) from public, anon, authenticated;
revoke all on function public.office_ai_task_finish(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.office_ai_task_claim(uuid, int) to service_role;
grant execute on function public.office_ai_task_finish(uuid, uuid, text, jsonb) to service_role;
