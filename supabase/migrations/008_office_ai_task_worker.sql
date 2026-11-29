-- Background AI tasks are claimed only by the owner-specific GitHub Actions worker.
-- Model keys remain in GitHub Actions secrets; this database stores job payload/result only.
-- Apply once in Supabase SQL Editor before enabling the worker.

create or replace function public.office_task_claim(p_limit int default 25)
returns table (id uuid, user_id uuid, kind text, payload jsonb)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with picked as (
    select q.id
      from public.office_task_queue q
     where q.kind <> 'ai_task'
       and ((q.status = 'pending' and q.run_after <= now())
        or (q.status = 'running' and q.updated_at < now() - interval '15 minutes'))
     order by q.run_after, q.created_at
     limit greatest(1, least(coalesce(p_limit, 25), 100))
       for update skip locked
  )
  update public.office_task_queue q
     set status = 'running', attempts = q.attempts + 1, updated_at = now()
    from picked
   where q.id = picked.id
  returning q.id, q.user_id, q.kind, q.payload;
end;
$$;

create or replace function public.office_ai_task_claim(p_user_id uuid, p_limit int default 5)
returns table (id uuid, user_id uuid, kind text, payload jsonb, attempts int)
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user_id is null then
    raise exception 'owner user id required';
  end if;
  return query
  with picked as (
    select q.id
      from public.office_task_queue q
     where q.user_id = p_user_id
       and q.kind = 'ai_task'
       and ((q.status = 'pending' and q.run_after <= now())
        or (q.status = 'running' and q.updated_at < now() - interval '15 minutes'))
     order by q.run_after, q.created_at
     limit greatest(1, least(coalesce(p_limit, 5), 10))
       for update skip locked
  )
  update public.office_task_queue q
     set status = 'running', attempts = q.attempts + 1, updated_at = now()
    from picked
   where q.id = picked.id
  returning q.id, q.user_id, q.kind, q.payload, q.attempts;
end;
$$;

create or replace function public.office_ai_task_finish(
  p_id uuid,
  p_user_id uuid,
  p_status text,
  p_result jsonb
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_done boolean := false;
begin
  if p_status not in ('done', 'failed') then
    raise exception 'invalid AI queue status';
  end if;

  update public.office_task_queue q
     set status = p_status,
         result = coalesce(p_result, '{}'::jsonb),
         updated_at = now()
   where q.id = p_id
     and q.user_id = p_user_id
     and q.kind = 'ai_task'
     and q.status = 'running'
   returning true into v_done;

  return coalesce(v_done, false);
end;
$$;

revoke all on function public.office_ai_task_claim(uuid, int) from public, anon, authenticated;
revoke all on function public.office_ai_task_finish(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.office_ai_task_claim(uuid, int) to service_role;
grant execute on function public.office_ai_task_finish(uuid, uuid, text, jsonb) to service_role;
