-- 032_office_ceo_cloud_queue.sql
-- Persistent CEO Orchestrator queue for the Cloudflare Cron worker.
-- Separate from office_ai_task_queue (AI text drafts) by design: CEO plans have
-- dependencies, approvals, leases and budget reservations of their own.
-- Additive only. No secrets. Apply order: 029 -> 030 -> 031 -> 032 (test env first).

create table if not exists public.office_ceo_plans (
  id text primary key,
  tenant_id uuid not null references auth.users(id) on delete cascade,
  goal text not null,
  status text not null default 'planned'
    check (status in ('planned','approved','queued','running','waiting_approval','paused','completed','failed','cancelled')),
  limits jsonb not null default '{}'::jsonb,
  counters jsonb not null default '{}'::jsonb,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  approved_at timestamptz,
  unique (tenant_id, idempotency_key)
);

create table if not exists public.office_ceo_steps (
  id text primary key,
  tenant_id uuid not null references auth.users(id) on delete cascade,
  plan_id text not null references public.office_ceo_plans(id) on delete cascade,
  idempotency_key text not null,
  agent_id text not null default '',
  title text not null,
  kind text not null default 'internal',
  status text not null default 'queued'
    check (status in ('queued','running','waiting_approval','completed','failed','dead_letter','cancelled')),
  depends_on jsonb not null default '[]'::jsonb,
  payload jsonb not null default '{}'::jsonb,
  payload_hash text not null default '',
  requires_approval boolean not null default false,
  approval_id text,
  attempt integer not null default 0,
  max_attempts integer not null default 3,
  run_after timestamptz not null default now(),
  lease_id text,
  lease_expires_at timestamptz,
  heartbeat_at timestamptz,
  worker_id text,
  last_error text,
  output text,
  reservation_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (tenant_id, idempotency_key)
);

create table if not exists public.office_ceo_workers (
  worker_id text primary key,
  status text not null default 'healthy',
  last_heartbeat timestamptz not null default now(),
  meta jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Approval binding (single-use, hash-bound, expiring).
alter table public.office_approval_requests
  add column if not exists plan_id text,
  add column if not exists task_id text,
  add column if not exists payload_hash text,
  add column if not exists nonce text,
  add column if not exists target_account text,
  add column if not exists recipient text,
  add column if not exists expires_at timestamptz,
  add column if not exists consumed_at timestamptz,
  add column if not exists execution_result text,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists office_ceo_steps_ready_idx
  on public.office_ceo_steps (tenant_id, status, run_after, created_at);
create index if not exists office_ceo_steps_plan_idx
  on public.office_ceo_steps (plan_id, created_at);
create index if not exists office_ceo_steps_lease_idx
  on public.office_ceo_steps (lease_expires_at) where status = 'running';
create index if not exists office_ceo_plans_tenant_idx
  on public.office_ceo_plans (tenant_id, status, created_at desc);

alter table public.office_ceo_plans enable row level security;
alter table public.office_ceo_steps enable row level security;
alter table public.office_ceo_workers enable row level security;

drop policy if exists office_ceo_plans_select_own on public.office_ceo_plans;
create policy office_ceo_plans_select_own on public.office_ceo_plans for select using (tenant_id = auth.uid());
drop policy if exists office_ceo_steps_select_own on public.office_ceo_steps;
create policy office_ceo_steps_select_own on public.office_ceo_steps for select using (tenant_id = auth.uid());
revoke all on public.office_ceo_plans from anon;
revoke all on public.office_ceo_steps from anon;
revoke insert, update, delete on public.office_ceo_plans from authenticated;
revoke insert, update, delete on public.office_ceo_steps from authenticated;
-- Read access is tenant-scoped by the SELECT RLS policies above.
grant select on public.office_ceo_plans, public.office_ceo_steps to authenticated;
-- Trusted worker RPCs and integration checks run with service_role.
grant all on public.office_ceo_plans, public.office_ceo_steps to service_role;
revoke all on public.office_ceo_workers from anon, authenticated;
grant all on public.office_ceo_workers to service_role;

-- Recompute plan status from step states (called inside security-definer RPCs).
create or replace function public.office_ceo_recompute_plan(p_plan_id text)
returns void language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare
  v_status text; v_total int; v_done int; v_open int; v_dead int;
begin
  select count(*), count(*) filter (where status = 'completed'),
         count(*) filter (where status in ('queued','running','waiting_approval')),
         count(*) filter (where status = 'dead_letter')
    into v_total, v_done, v_open, v_dead
    from public.office_ceo_steps where plan_id = p_plan_id;
  if v_total = 0 then return; end if;
  select status into v_status from public.office_ceo_plans where id = p_plan_id;
  if v_status in ('cancelled','completed','failed') then return; end if;
  if v_open = 0 and v_dead = 0 then
    update public.office_ceo_plans set status = 'completed', updated_at = now(),
      counters = jsonb_build_object('steps_total', v_total, 'steps_completed', v_done)
    where id = p_plan_id;
  elsif v_dead > 0 and v_open = 0 then
    update public.office_ceo_plans set status = 'failed', updated_at = now(),
      counters = jsonb_build_object('steps_total', v_total, 'steps_completed', v_done, 'dead_letter', v_dead)
    where id = p_plan_id;
  elsif exists (select 1 from public.office_ceo_steps where plan_id = p_plan_id and status = 'waiting_approval') then
    update public.office_ceo_plans set status = 'waiting_approval', updated_at = now() where id = p_plan_id;
  elsif exists (select 1 from public.office_ceo_steps where plan_id = p_plan_id and status = 'running') then
    update public.office_ceo_plans set status = 'running', updated_at = now() where id = p_plan_id;
  end if;
end;
$$;

-- Enqueue an approved CEO plan (authenticated owner; tenant from auth.uid()).
create or replace function public.office_ceo_enqueue_plan(
  p_plan_id text, p_goal text, p_idempotency_key text, p_limits jsonb default '{}'::jsonb, p_steps jsonb default '[]'::jsonb
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare
  v_tenant uuid := auth.uid();
  v_existing text; v_step jsonb; v_idx int := 0; v_prev_id text := null;
  v_max_attempts int := least(5, greatest(1, coalesce((p_limits->>'max_retries')::int, 2) + 1));
  v_deps jsonb; v_dep_id text;
begin
  if v_tenant is null then raise exception 'unauthorized'; end if;
  if coalesce(p_plan_id,'') = '' or coalesce(p_idempotency_key,'') = '' then raise exception 'invalid_plan'; end if;
  if jsonb_typeof(p_steps) <> 'array' or jsonb_array_length(p_steps) < 1 or jsonb_array_length(p_steps) > 20 then
    raise exception 'invalid_steps';
  end if;
  select id into v_existing from public.office_ceo_plans
    where tenant_id = v_tenant and idempotency_key = p_idempotency_key;
  if found then
    if v_existing <> p_plan_id then raise exception 'idempotency_conflict'; end if;
    return jsonb_build_object('ok', true, 'idempotent', true, 'plan_id', v_existing);
  end if;
  insert into public.office_ceo_plans (id, tenant_id, goal, status, limits, idempotency_key, approved_at)
  values (p_plan_id, v_tenant, left(coalesce(p_goal,''), 2000), 'queued', coalesce(p_limits,'{}'::jsonb),
          p_idempotency_key, now());
  for v_step in select value from jsonb_array_elements(p_steps) loop
    v_idx := v_idx + 1;
    if coalesce(v_step->>'id','') = '' or coalesce(v_step->>'title','') = '' then
      raise exception 'invalid_step_%', v_idx;
    end if;
    v_deps := coalesce(v_step->'depends_on', '[]'::jsonb);
    if jsonb_typeof(v_deps) <> 'array' then v_deps := '[]'::jsonb; end if;
    -- Default linear dependency on the previous step when none were supplied.
    if jsonb_array_length(v_deps) = 0 and v_prev_id is not null and v_idx > 1 then
      v_deps := jsonb_build_array(v_prev_id);
    end if;
    -- Dependencies must reference steps in this batch or existing steps of the plan.
    for v_dep_id in select jsonb_array_elements_text(v_deps) loop
      if not exists (select 1 from public.office_ceo_steps where id = v_dep_id and plan_id = p_plan_id) then
        raise exception 'unknown_dependency_%', v_dep_id;
      end if;
    end loop;
    insert into public.office_ceo_steps (
      id, tenant_id, plan_id, idempotency_key, agent_id, title, kind, depends_on, payload,
      payload_hash, requires_approval, max_attempts)
    values (
      v_step->>'id', v_tenant, p_plan_id,
      coalesce(nullif(v_step->>'idempotency_key',''), p_plan_id || ':' || (v_step->>'id')),
      left(coalesce(v_step->>'agent_id',''), 120),
      left(v_step->>'title', 500),
      left(coalesce(v_step->>'kind','internal'), 40),
      v_deps,
      coalesce(v_step->'payload', '{}'::jsonb),
      coalesce(nullif(v_step->>'payload_hash',''), md5(coalesce(v_step->'payload','{}'::jsonb)::text || '|' || coalesce(v_step->>'title',''))),
      coalesce((v_step->>'requires_approval')::boolean, false),
      v_max_attempts);
    v_prev_id := v_step->>'id';
  end loop;
  return jsonb_build_object('ok', true, 'idempotent', false, 'plan_id', p_plan_id, 'steps', v_idx);
end;
$$;

-- Atomic claim with lease (service role only). Skips rows locked by other workers.
create or replace function public.office_ceo_claim_steps(
  p_worker_id text, p_limit int default 3, p_lease_seconds int default 120
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare v_claimed jsonb;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service_role_required'; end if;
  with ready as (
    select s.id
    from public.office_ceo_steps s
    join public.office_ceo_plans p on p.id = s.plan_id and p.tenant_id = s.tenant_id
    where s.status = 'queued'
      and s.run_after <= now()
      and s.attempt < s.max_attempts
      and p.status in ('queued','running','waiting_approval')
      and not exists (
        select 1 from jsonb_array_elements_text(s.depends_on) dep(step_id)
        join public.office_ceo_steps d on d.id = dep.step_id
        where d.status <> 'completed'
      )
    order by s.run_after, s.created_at
    limit greatest(1, least(coalesce(p_limit,3), 20))
    for update of s skip locked
  ), claimed as (
    update public.office_ceo_steps s
      set status = 'running',
          lease_id = gen_random_uuid()::text,
          lease_expires_at = now() + make_interval(secs => greatest(15, least(coalesce(p_lease_seconds,120), 900))),
          heartbeat_at = now(),
          worker_id = p_worker_id,
          attempt = s.attempt + 1,
          updated_at = now()
    from ready
    where s.id = ready.id
    returning s.*
  )
  select coalesce(jsonb_agg(row_to_json(c)::jsonb order by c.created_at), '[]'::jsonb) into v_claimed
  from (
    select c.id, c.tenant_id, c.plan_id, c.agent_id, c.title, c.kind, c.payload, c.payload_hash,
           c.requires_approval, c.approval_id, c.attempt, c.max_attempts, c.lease_id, c.created_at,
           (p.limits->>'monthly_budget_usd')::numeric as monthly_limit_usd,
           (p.limits->>'daily_budget_usd')::numeric as daily_limit_usd,
           coalesce((select a.status = 'approved' and a.consumed_at is not null
                       from public.office_approval_requests a where a.id = c.approval_id), false) as approval_consumed
    from claimed c
    join public.office_ceo_plans p on p.id = c.plan_id
  ) c;
  -- Claiming work moves the plan to running.
  update public.office_ceo_plans set status = 'running', updated_at = now()
  where status in ('queued','waiting_approval')
    and id in (select (e->>'plan_id') from jsonb_array_elements(coalesce(v_claimed,'[]'::jsonb)) e);
  return coalesce(v_claimed, '[]'::jsonb);
end;
$$;

create or replace function public.office_ceo_heartbeat_step(
  p_step_id text, p_lease_id text, p_lease_seconds int default 120
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare v_plan text;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service_role_required'; end if;
  update public.office_ceo_steps
    set lease_expires_at = now() + make_interval(secs => greatest(15, least(coalesce(p_lease_seconds,120), 900))),
        heartbeat_at = now(), updated_at = now()
  where id = p_step_id and lease_id = p_lease_id and status = 'running'
  returning plan_id into v_plan;
  if not found then return jsonb_build_object('ok', false, 'error', 'lease_mismatch'); end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.office_ceo_complete_step(
  p_step_id text, p_lease_id text, p_output text default ''
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare v_plan text;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service_role_required'; end if;
  update public.office_ceo_steps
    set status = 'completed', output = left(coalesce(p_output,''), 12000),
        completed_at = now(), lease_id = null, lease_expires_at = null, updated_at = now()
  where id = p_step_id and lease_id = p_lease_id and status = 'running'
  returning plan_id into v_plan;
  if not found then return jsonb_build_object('ok', false, 'error', 'lease_mismatch'); end if;
  perform public.office_ceo_recompute_plan(v_plan);
  return jsonb_build_object('ok', true, 'plan_id', v_plan);
end;
$$;

create or replace function public.office_ceo_fail_step(
  p_step_id text, p_lease_id text, p_error text default '', p_retryable boolean default true, p_backoff_seconds int default 30
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare v_row public.office_ceo_steps%rowtype; v_status text;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service_role_required'; end if;
  select * into v_row from public.office_ceo_steps
    where id = p_step_id and lease_id = p_lease_id and status = 'running' for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'lease_mismatch'); end if;
  if p_retryable and v_row.attempt < v_row.max_attempts then
    v_status := 'queued';
    update public.office_ceo_steps
      set status = 'queued', last_error = left(coalesce(p_error,''), 500),
          run_after = now() + make_interval(secs => greatest(0, least(coalesce(p_backoff_seconds,30), 3600))),
          lease_id = null, lease_expires_at = null, worker_id = null, updated_at = now()
    where id = p_step_id;
  else
    v_status := 'dead_letter';
    update public.office_ceo_steps
      set status = 'dead_letter', last_error = left(coalesce(p_error,''), 500),
          completed_at = now(), lease_id = null, lease_expires_at = null, updated_at = now()
    where id = p_step_id;
  end if;
  perform public.office_ceo_recompute_plan(v_row.plan_id);
  return jsonb_build_object('ok', true, 'status', v_status, 'attempt', v_row.attempt);
end;
$$;

create or replace function public.office_ceo_wait_approval(
  p_step_id text, p_lease_id text, p_approval_id text, p_payload_hash text, p_nonce text,
  p_expires_at timestamptz, p_target_account text default null, p_recipient text default null
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare v_row public.office_ceo_steps%rowtype;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service_role_required'; end if;
  select * into v_row from public.office_ceo_steps
    where id = p_step_id and lease_id = p_lease_id and status = 'running' for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'lease_mismatch'); end if;
  if not v_row.requires_approval then return jsonb_build_object('ok', false, 'error', 'not_sensitive'); end if;
  if v_row.payload_hash <> '' and p_payload_hash <> v_row.payload_hash then
    return jsonb_build_object('ok', false, 'error', 'payload_hash_mismatch');
  end if;
  if exists (select 1 from public.office_approval_requests where id = p_approval_id) then
    return jsonb_build_object('ok', false, 'error', 'approval_exists');
  end if;
  insert into public.office_approval_requests (
    id, tenant_id, agent_id, action_type, title, details, payload, risk, status,
    plan_id, task_id, payload_hash, nonce, target_account, recipient, expires_at)
  values (
    p_approval_id, v_row.tenant_id, v_row.agent_id, 'ceo_external_action',
    left('Approval required: ' || v_row.title, 500),
    left(coalesce(v_row.payload->>'text','') , 4000),
    v_row.payload, 'high', 'pending',
    v_row.plan_id, v_row.id, p_payload_hash, p_nonce, p_target_account, p_recipient, p_expires_at);
  update public.office_ceo_steps
    set status = 'waiting_approval', approval_id = p_approval_id,
        lease_id = null, lease_expires_at = null, updated_at = now()
  where id = p_step_id;
  perform public.office_ceo_recompute_plan(v_row.plan_id);
  return jsonb_build_object('ok', true, 'approval_id', p_approval_id);
end;
$$;

-- Single-use approval consumption (authenticated owner only).
create or replace function public.office_ceo_approve_step(
  p_step_id text, p_approval_id text, p_payload_hash text, p_nonce text
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare
  v_tenant uuid := auth.uid();
  v_step public.office_ceo_steps%rowtype;
  v_apr public.office_approval_requests%rowtype;
begin
  if v_tenant is null then raise exception 'unauthorized'; end if;
  select * into v_step from public.office_ceo_steps where id = p_step_id and tenant_id = v_tenant for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select * into v_apr from public.office_approval_requests
    where id = p_approval_id and tenant_id = v_tenant for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'approval_not_found'); end if;
  if v_step.status <> 'waiting_approval' then return jsonb_build_object('ok', false, 'error', 'invalid_step_state'); end if;
  if v_apr.status <> 'pending' then return jsonb_build_object('ok', false, 'error', 'approval_not_pending'); end if;
  if v_apr.expires_at is not null and v_apr.expires_at <= now() then
    update public.office_approval_requests set status = 'expired', updated_at = now() where id = p_approval_id;
    return jsonb_build_object('ok', false, 'error', 'approval_expired');
  end if;
  if coalesce(v_apr.payload_hash,'') <> p_payload_hash or coalesce(v_step.payload_hash,'') <> p_payload_hash then
    return jsonb_build_object('ok', false, 'error', 'payload_hash_mismatch');
  end if;
  if coalesce(v_apr.nonce,'') = '' or v_apr.nonce <> p_nonce then
    return jsonb_build_object('ok', false, 'error', 'nonce_mismatch');
  end if;
  if v_apr.task_id is distinct from p_step_id then
    return jsonb_build_object('ok', false, 'error', 'approval_step_mismatch');
  end if;
  update public.office_approval_requests
    set status = 'approved', consumed_at = now(), resolved_at = now(), updated_at = now()
  where id = p_approval_id;
  update public.office_ceo_steps
    set status = 'queued', run_after = now(), updated_at = now()
  where id = p_step_id;
  perform public.office_ceo_recompute_plan(v_step.plan_id);
  return jsonb_build_object('ok', true, 'step_id', p_step_id, 'approval_id', p_approval_id);
end;
$$;

create or replace function public.office_ceo_recover_expired(p_limit int default 50)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare v_recovered int := 0; v_dead int := 0; r record;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service_role_required'; end if;
  for r in
    select id, plan_id, attempt, max_attempts from public.office_ceo_steps
    where status = 'running' and lease_expires_at is not null and lease_expires_at < now()
    order by lease_expires_at limit greatest(1, least(coalesce(p_limit,50), 500))
    for update skip locked
  loop
    if r.attempt >= r.max_attempts then
      update public.office_ceo_steps set status = 'dead_letter', last_error = 'lease_expired',
        completed_at = now(), lease_id = null, lease_expires_at = null, updated_at = now() where id = r.id;
      v_dead := v_dead + 1;
    else
      update public.office_ceo_steps set status = 'queued', last_error = 'lease_expired_recovered',
        run_after = now(), lease_id = null, lease_expires_at = null, worker_id = null, updated_at = now() where id = r.id;
      v_recovered := v_recovered + 1;
    end if;
    perform public.office_ceo_recompute_plan(r.plan_id);
  end loop;
  return jsonb_build_object('ok', true, 'recovered', v_recovered, 'dead_letter', v_dead);
end;
$$;

create or replace function public.office_ceo_worker_heartbeat(
  p_worker_id text, p_status text default 'healthy', p_meta jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, auth as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service_role_required'; end if;
  insert into public.office_ceo_workers (worker_id, status, last_heartbeat, meta, updated_at)
  values (left(p_worker_id,120), left(coalesce(p_status,'healthy'),40), now(), coalesce(p_meta,'{}'::jsonb), now())
  on conflict (worker_id) do update set status = excluded.status, last_heartbeat = now(),
    meta = excluded.meta, updated_at = now();
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.office_ceo_cancel_plan(p_plan_id text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare v_tenant uuid := auth.uid(); v_status text;
begin
  if v_tenant is null then raise exception 'unauthorized'; end if;
  select status into v_status from public.office_ceo_plans where id = p_plan_id and tenant_id = v_tenant for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_status in ('completed','cancelled') then return jsonb_build_object('ok', false, 'error', 'invalid_state'); end if;
  update public.office_ceo_steps set status = 'cancelled', lease_id = null, lease_expires_at = null,
    completed_at = now(), updated_at = now()
  where plan_id = p_plan_id and status in ('queued','running','waiting_approval');
  update public.office_ceo_plans set status = 'cancelled', updated_at = now() where id = p_plan_id;
  return jsonb_build_object('ok', true, 'plan_id', p_plan_id);
end;
$$;

-- Least privilege: helpers revoked from everyone; user RPCs authenticated-only;
-- worker RPCs service_role-only. Callers never reach tables directly for writes.
revoke all on function public.office_ceo_recompute_plan(text) from public, anon, authenticated, service_role;
revoke all on function public.office_ceo_enqueue_plan(text,text,text,jsonb,jsonb) from public, anon, service_role;
revoke all on function public.office_ceo_approve_step(text,text,text,text) from public, anon, service_role;
revoke all on function public.office_ceo_cancel_plan(text) from public, anon, service_role;
revoke all on function public.office_ceo_claim_steps(text,int,int) from public, anon, authenticated;
revoke all on function public.office_ceo_heartbeat_step(text,text,int) from public, anon, authenticated;
revoke all on function public.office_ceo_complete_step(text,text,text) from public, anon, authenticated;
revoke all on function public.office_ceo_fail_step(text,text,text,boolean,int) from public, anon, authenticated;
revoke all on function public.office_ceo_wait_approval(text,text,text,text,text,timestamptz,text,text) from public, anon, authenticated;
revoke all on function public.office_ceo_recover_expired(int) from public, anon, authenticated;
revoke all on function public.office_ceo_worker_heartbeat(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.office_ceo_enqueue_plan(text,text,text,jsonb,jsonb) to authenticated;
grant execute on function public.office_ceo_approve_step(text,text,text,text) to authenticated;
grant execute on function public.office_ceo_cancel_plan(text) to authenticated;
grant execute on function public.office_ceo_claim_steps(text,int,int) to service_role;
grant execute on function public.office_ceo_heartbeat_step(text,text,int) to service_role;
grant execute on function public.office_ceo_complete_step(text,text,text) to service_role;
grant execute on function public.office_ceo_fail_step(text,text,text,boolean,int) to service_role;
grant execute on function public.office_ceo_wait_approval(text,text,text,text,text,timestamptz,text,text) to service_role;
grant execute on function public.office_ceo_recover_expired(int) to service_role;
grant execute on function public.office_ceo_worker_heartbeat(text,text,jsonb) to service_role;
