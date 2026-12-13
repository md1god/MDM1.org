-- Integration test for 032 CEO cloud queue against ephemeral PostgreSQL 17.
-- Run order: office-cloud-budget-ledger-setup.sql, 029, 030, 031, 032, then this file.
begin;

insert into auth.users(id) values
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222')
on conflict do nothing;

-- Owner enqueues an approved plan (tenant derived from auth.uid()).
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

do $$
declare v jsonb; v_count int;
begin
  v := public.office_ceo_enqueue_plan(
    'plan-ceo-1', 'Prepare a launch campaign', 'enqueue-key-1',
    '{"monthly_budget_usd":10,"daily_budget_usd":5,"max_retries":2}'::jsonb,
    '[
      {"id":"ceo-step-1","title":"Draft copy","agent_id":"content-creator","payload_hash":"hash-1","payload":{"prompt":"write"}},
      {"id":"ceo-step-2","title":"Publish post","agent_id":"marketing-lead","requires_approval":true,"payload_hash":"hash-2","depends_on":["ceo-step-1"],"payload":{"target_account":"page-1"}},
      {"id":"ceo-step-3","title":"Summarize results","agent_id":"executive-assistant","payload_hash":"hash-3","depends_on":["ceo-step-2"],"payload":{}}
    ]'::jsonb);
  if coalesce((v->>'ok')::boolean,false) is not true then raise exception 'enqueue failed: %', v; end if;

  v := public.office_ceo_enqueue_plan(
    'plan-ceo-1', 'Prepare a launch campaign', 'enqueue-key-1',
    '{"monthly_budget_usd":10,"daily_budget_usd":5,"max_retries":2}'::jsonb,
    '[
      {"id":"ceo-step-1","title":"Draft copy","agent_id":"content-creator","payload_hash":"hash-1","payload":{"prompt":"write"}},
      {"id":"ceo-step-2","title":"Publish post","agent_id":"marketing-lead","requires_approval":true,"payload_hash":"hash-2","depends_on":["ceo-step-1"],"payload":{"target_account":"page-1"}},
      {"id":"ceo-step-3","title":"Summarize results","agent_id":"executive-assistant","payload_hash":"hash-3","depends_on":["ceo-step-2"],"payload":{}}
    ]'::jsonb);
  if coalesce((v->>'idempotent')::boolean,false) is not true then
    raise exception 'enqueue replay was not idempotent: %', v;
  end if;
  select count(*) into v_count from public.office_ceo_steps where plan_id = 'plan-ceo-1';
  if v_count <> 3 then raise exception 'expected 3 steps after replay, got %', v_count; end if;
end;
$$;

-- Service-role worker context.
set local role service_role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claim.role', 'service_role', true);

do $$
declare
  v jsonb; v_lease text; v_len int; v_status text;
begin
  v := public.office_ceo_worker_heartbeat('worker-test', 'running', '{}'::jsonb);
  if coalesce((v->>'ok')::boolean,false) is not true then raise exception 'worker heartbeat failed: %', v; end if;
  v := public.office_ceo_recover_expired(50);
  if coalesce((v->>'ok')::boolean,false) is not true then raise exception 'recover failed: %', v; end if;

  v := public.office_ceo_claim_steps('worker-test', 10, 120);
  select jsonb_array_length(v) into v_len;
  if v_len <> 1 or (v->0->>'id') <> 'ceo-step-1' then raise exception 'expected only step-1 claimable, got: %', v; end if;
  v_lease := v->0->>'lease_id';

  -- Duplicate claim prevention while leased.
  v := public.office_ceo_claim_steps('worker-test-2', 10, 120);
  if jsonb_array_length(v) <> 0 then raise exception 'second worker claimed a leased step: %', v; end if;

  -- Wrong lease cannot heartbeat or complete.
  v := public.office_ceo_heartbeat_step('ceo-step-1', 'wrong-lease', 120);
  if coalesce((v->>'ok')::boolean,true) is not false then raise exception 'wrong lease heartbeat accepted: %', v; end if;
  v := public.office_ceo_heartbeat_step('ceo-step-1', v_lease, 120);
  if coalesce((v->>'ok')::boolean,false) is not true then raise exception 'heartbeat failed: %', v; end if;
  v := public.office_ceo_complete_step('ceo-step-1', v_lease, 'draft copy');
  if coalesce((v->>'ok')::boolean,false) is not true then raise exception 'complete failed: %', v; end if;

  -- Step 2 (approval-gated) becomes claimable; wrong hash is refused.
  v := public.office_ceo_claim_steps('worker-test', 10, 120);
  if jsonb_array_length(v) <> 1 or (v->0->>'id') <> 'ceo-step-2' then raise exception 'expected step-2 claim, got: %', v; end if;
  v_lease := v->0->>'lease_id';
  v := public.office_ceo_wait_approval('ceo-step-2', v_lease, 'apr-ceo-test-1', 'WRONG', 'nonce-123', now() + interval '1 day', 'page-1', null);
  if coalesce((v->>'ok')::boolean,true) is not false then raise exception 'wrong payload hash accepted: %', v; end if;
  v := public.office_ceo_wait_approval('ceo-step-2', v_lease, 'apr-ceo-test-1', 'hash-2', 'nonce-123', now() + interval '1 day', 'page-1', null);
  if coalesce((v->>'ok')::boolean,false) is not true then raise exception 'wait_approval failed: %', v; end if;
  select status into v_status from public.office_ceo_steps where id = 'ceo-step-2';
  if v_status <> 'waiting_approval' then raise exception 'step-2 not waiting_approval: %', v_status; end if;
end;
$$;

-- Another tenant cannot approve (tenant isolation).
set local role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
do $$
declare v jsonb;
begin
  v := public.office_ceo_approve_step('ceo-step-2', 'apr-ceo-test-1', 'hash-2', 'nonce-123');
  if coalesce((v->>'ok')::boolean,true) is not false then raise exception 'foreign tenant approval accepted: %', v; end if;
end;
$$;

-- Owner approval: wrong nonce refused, correct hash+nonce consumed exactly once.
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
do $$
declare v jsonb;
begin
  v := public.office_ceo_approve_step('ceo-step-2', 'apr-ceo-test-1', 'hash-2', 'WRONG-NONCE');
  if coalesce((v->>'ok')::boolean,true) is not false then raise exception 'wrong nonce accepted: %', v; end if;
  v := public.office_ceo_approve_step('ceo-step-2', 'apr-ceo-test-1', 'hash-2', 'nonce-123');
  if coalesce((v->>'ok')::boolean,false) is not true then raise exception 'approve failed: %', v; end if;
  v := public.office_ceo_approve_step('ceo-step-2', 'apr-ceo-test-1', 'hash-2', 'nonce-123');
  if coalesce((v->>'ok')::boolean,true) is not false then raise exception 'approval replay accepted: %', v; end if;
end;
$$;

-- Worker resumes: step-2 executes with consumed approval, step-3 retries then dead-letters.
set local role service_role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claim.role', 'service_role', true);
do $$
declare v jsonb; v_lease text; v_status text;
begin
  v := public.office_ceo_claim_steps('worker-test', 10, 120);
  if jsonb_array_length(v) <> 1 or (v->0->>'id') <> 'ceo-step-2' then raise exception 'expected step-2 reclaim, got: %', v; end if;
  if coalesce((v->0->>'approval_consumed')::boolean,false) is not true then raise exception 'approval_consumed not propagated: %', v; end if;
  v_lease := v->0->>'lease_id';
  v := public.office_ceo_complete_step('ceo-step-2', v_lease, 'published-receipt');
  if coalesce((v->>'ok')::boolean,false) is not true then raise exception 'step-2 complete failed: %', v; end if;

  v := public.office_ceo_claim_steps('worker-test', 10, 120);
  if jsonb_array_length(v) <> 1 or (v->0->>'id') <> 'ceo-step-3' then raise exception 'expected step-3 claim, got: %', v; end if;
  v_lease := v->0->>'lease_id';
  v := public.office_ceo_fail_step('ceo-step-3', v_lease, 'provider_500', true, 3600);
  if (v->>'status') <> 'queued' then raise exception 'retryable fail did not requeue: %', v; end if;
  v := public.office_ceo_claim_steps('worker-test', 10, 120);
  if jsonb_array_length(v) <> 0 then raise exception 'backoff step claimed early: %', v; end if;
end;
$$;

-- Simulate lease expiry recovery as the database owner (test fixture only).
reset role;
update public.office_ceo_steps set run_after = now() where id = 'ceo-step-3';
set local role service_role;
do $$
declare v jsonb; v_lease text; v_status text;
begin
  v := public.office_ceo_claim_steps('worker-test', 10, 120);
  if jsonb_array_length(v) <> 1 then raise exception 'expected step-3 reclaim after backoff, got: %', v; end if;
  v_lease := v->0->>'lease_id';
end;
$$;
reset role;
update public.office_ceo_steps set lease_expires_at = now() - interval '1 second' where id = 'ceo-step-3';
set local role service_role;
do $$
declare v jsonb; v_status text; v_plan text;
begin
  v := public.office_ceo_recover_expired(50);
  if coalesce((v->>'recovered')::int,0) < 1 then raise exception 'lease recovery did not requeue: %', v; end if;
  select status into v_status from public.office_ceo_steps where id = 'ceo-step-3';
  if v_status <> 'queued' then raise exception 'step-3 not reclaimed to queued: %', v_status; end if;
end;
$$;

-- Privilege boundary: authenticated users cannot execute service-role budget RPCs.
do $$
begin
  if has_function_privilege('authenticated', 'public.office_reserve_budget_service(uuid,text,numeric,numeric,numeric,text,text,text,text,jsonb)', 'execute') then
    raise exception 'authenticated must not execute service budget RPC';
  end if;
  if not has_function_privilege('service_role', 'public.office_reserve_budget_service(uuid,text,numeric,numeric,numeric,text,text,text,text,jsonb)', 'execute') then
    raise exception 'service_role must execute budget RPC';
  end if;
  if has_function_privilege('authenticated', 'public.office_ceo_claim_steps(text,int,int)', 'execute') then
    raise exception 'authenticated must not claim steps';
  end if;
end;
$$;

-- Final attempt dead-letters and fails the plan.
do $$
declare v jsonb; v_lease text; v_plan_status text;
begin
  v := public.office_ceo_claim_steps('worker-test', 10, 120);
  if jsonb_array_length(v) <> 1 or (v->0->>'id') <> 'ceo-step-3' then raise exception 'expected final step-3 claim, got: %', v; end if;
  v_lease := v->0->>'lease_id';
  v := public.office_ceo_fail_step('ceo-step-3', v_lease, 'provider_500_final', true, 30);
  if (v->>'status') <> 'dead_letter' then raise exception 'exhausted step did not dead-letter: %', v; end if;
  select status into v_plan_status from public.office_ceo_plans where id = 'plan-ceo-1';
  if v_plan_status <> 'failed' then raise exception 'plan not failed after dead-letter: %', v_plan_status; end if;
end;
$$;

commit;
