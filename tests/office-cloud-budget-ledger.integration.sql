-- Integration test for 030 + 031 against an ephemeral PostgreSQL 17 instance.
-- Run after office-cloud-budget-ledger-setup.sql and both migrations.
begin;

insert into auth.users(id) values
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222')
on conflict do nothing;

set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

do $$
declare
  v jsonb;
begin
  v := public.office_reserve_budget(
    'budget-reservation-0001', 6, 10, 10,
    'plan-a', 'task-a', 'provider-a', 'model-a', '{}'::jsonb
  );
  if coalesce((v->>'ok')::boolean, false) is not true
     or coalesce((v->>'idempotent')::boolean, true) is not false then
    raise exception 'initial reservation failed: %', v;
  end if;

  v := public.office_reserve_budget(
    'budget-reservation-0001', 6, 10, 10,
    'plan-a', 'task-a', 'provider-a', 'model-a', '{}'::jsonb
  );
  if coalesce((v->>'ok')::boolean, false) is not true
     or coalesce((v->>'idempotent')::boolean, false) is not true then
    raise exception 'same-payload retry was not idempotent: %', v;
  end if;

  v := public.office_reserve_budget(
    'budget-reservation-0001', 7, 10, 10,
    'plan-a', 'task-a', 'provider-a', 'model-a', '{}'::jsonb
  );
  if v->>'error' is distinct from 'idempotency_conflict' then
    raise exception 'reservation ID reuse with different amount was not rejected: %', v;
  end if;

  v := public.office_reserve_budget(
    'budget-reservation-0002', 5, 10, 10,
    'plan-b', 'task-b', 'provider-a', 'model-a', '{}'::jsonb
  );
  if v->>'error' is distinct from 'monthly_budget_exceeded' then
    raise exception 'monthly limit was not enforced atomically: %', v;
  end if;

  v := public.office_settle_budget(
    'budget-reservation-0001', 4, '{"source":"integration-test"}'::jsonb
  );
  if coalesce((v->>'ok')::boolean, false) is not true then
    raise exception 'initial settlement failed: %', v;
  end if;
end;
$$;

-- Create a second open reservation to simulate work spanning a UTC
-- month/day boundary. The completed first reservation remains untouched.
do $$
declare
  v jsonb;
begin
  v := public.office_reserve_budget(
    'budget-historical-settle-01', 2, 20, 20,
    'plan-historical', 'task-historical', 'provider-a', 'model-a', '{}'::jsonb
  );
  if coalesce((v->>'ok')::boolean, false) is not true then
    raise exception 'historical settlement reservation failed: %', v;
  end if;
end;
$$;

-- Move this still-reserved row to a historical UTC month/day.
reset role;
update public.office_budget_reservations
set period_month = date '2025-01-01',
    period_day = date '2025-01-31'
where id = 'budget-historical-settle-01'
  and tenant_id = '11111111-1111-4111-8111-111111111111';

-- Create a second reservation in the present period, then move it to an
-- earlier period to exercise release's persisted-period accounting.
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

do $$
declare
  v jsonb;
begin
  v := public.office_reserve_budget(
    'budget-reservation-release-01', 2, 20, 20,
    'plan-release', 'task-release', 'provider-a', 'model-a', '{}'::jsonb
  );
  if coalesce((v->>'ok')::boolean, false) is not true then
    raise exception 'release test reservation failed: %', v;
  end if;
end;
$$;

reset role;
update public.office_budget_reservations
set period_month = date '2025-02-01',
    period_day = date '2025-02-01'
where id = 'budget-reservation-release-01'
  and tenant_id = '11111111-1111-4111-8111-111111111111';

-- Shift reservation totals from current period to the historical period rows.
update public.office_budget_month_ledger
set reserved_usd = reserved_usd - 2
where tenant_id = '11111111-1111-4111-8111-111111111111'
  and period_month = date_trunc('month', now() at time zone 'UTC')::date;

insert into public.office_budget_month_ledger (
  tenant_id, period_month, monthly_limit_usd, reserved_usd
) values (
  '11111111-1111-4111-8111-111111111111', date '2025-01-01', 10, 2
)
on conflict (tenant_id, period_month) do update
set reserved_usd = public.office_budget_month_ledger.reserved_usd + 2;

update public.office_budget_ledger
set reserved_usd = reserved_usd - 2
where tenant_id = '11111111-1111-4111-8111-111111111111'
  and period_month = date_trunc('month', now() at time zone 'UTC')::date
  and period_day = (now() at time zone 'UTC')::date;

insert into public.office_budget_ledger (
  tenant_id, period_month, period_day, daily_limit_usd, reserved_usd
) values (
  '11111111-1111-4111-8111-111111111111', date '2025-01-01', date '2025-01-31', 10, 2
)
on conflict (tenant_id, period_month, period_day) do update
set reserved_usd = public.office_budget_ledger.reserved_usd + 2;

-- Shift the release test's reservation into its own historical month/day.
update public.office_budget_month_ledger
set reserved_usd = reserved_usd - 2
where tenant_id = '11111111-1111-4111-8111-111111111111'
  and period_month = date_trunc('month', now() at time zone 'UTC')::date;

insert into public.office_budget_month_ledger (
  tenant_id, period_month, monthly_limit_usd, reserved_usd
) values (
  '11111111-1111-4111-8111-111111111111', date '2025-02-01', 20, 2
)
on conflict (tenant_id, period_month) do update
set reserved_usd = public.office_budget_month_ledger.reserved_usd + 2;

update public.office_budget_ledger
set reserved_usd = reserved_usd - 2
where tenant_id = '11111111-1111-4111-8111-111111111111'
  and period_month = date_trunc('month', now() at time zone 'UTC')::date
  and period_day = (now() at time zone 'UTC')::date;

insert into public.office_budget_ledger (
  tenant_id, period_month, period_day, daily_limit_usd, reserved_usd
) values (
  '11111111-1111-4111-8111-111111111111', date '2025-02-01', date '2025-02-01', 20, 2
)
on conflict (tenant_id, period_month, period_day) do update
set reserved_usd = public.office_budget_ledger.reserved_usd + 2;

set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

do $$
declare
  v jsonb;
  v_month record;
  v_day record;
  v_current_month date := date_trunc('month', now() at time zone 'UTC')::date;
  v_current_day date := (now() at time zone 'UTC')::date;
begin
  v := public.office_settle_budget(
    'budget-historical-settle-01', 1.25, '{"source":"cross-period-test"}'::jsonb
  );
  if coalesce((v->>'ok')::boolean, false) is not true then
    raise exception 'cross-period settlement failed: %', v;
  end if;

  v := public.office_release_budget('budget-reservation-release-01', 'cross-period test');
  if coalesce((v->>'ok')::boolean, false) is not true then
    raise exception 'cross-period release failed: %', v;
  end if;

  select * into v_month
  from public.office_budget_month_ledger
  where tenant_id = '11111111-1111-4111-8111-111111111111'
    and period_month = date '2025-01-01';
  if v_month.spent_month_usd <> 1.25 or v_month.reserved_usd <> 0 then
    raise exception 'historical month ledger incorrect after settlement: %', row_to_json(v_month);
  end if;

  select * into v_day
  from public.office_budget_ledger
  where tenant_id = '11111111-1111-4111-8111-111111111111'
    and period_month = date '2025-01-01'
    and period_day = date '2025-01-31';
  if v_day.spent_day_usd <> 1.25 or v_day.reserved_usd <> 0 then
    raise exception 'historical day ledger incorrect after settlement: %', row_to_json(v_day);
  end if;

  select * into v_month
  from public.office_budget_month_ledger
  where tenant_id = '11111111-1111-4111-8111-111111111111'
    and period_month = date '2025-02-01';
  if v_month.reserved_usd <> 0 then
    raise exception 'historical month reservation not released: %', row_to_json(v_month);
  end if;

  select * into v_day
  from public.office_budget_ledger
  where tenant_id = '11111111-1111-4111-8111-111111111111'
    and period_month = date '2025-02-01'
    and period_day = date '2025-02-01';
  if v_day.reserved_usd <> 0 then
    raise exception 'historical day reservation not released: %', row_to_json(v_day);
  end if;

  select * into v_month
  from public.office_budget_month_ledger
  where tenant_id = '11111111-1111-4111-8111-111111111111'
    and period_month = v_current_month;
  if v_month.spent_month_usd <> 4 or v_month.reserved_usd <> 0 then
    raise exception 'current month ledger was changed by historical settlement: %', row_to_json(v_month);
  end if;

  select * into v_day
  from public.office_budget_ledger
  where tenant_id = '11111111-1111-4111-8111-111111111111'
    and period_month = v_current_month
    and period_day = v_current_day;
  if v_day.spent_day_usd <> 4 or v_day.reserved_usd <> 0 then
    raise exception 'current day ledger was changed by historical settlement: %', row_to_json(v_day);
  end if;
end;
$$;

-- A trusted worker uses service_role and passes tenant_id explicitly. It must
-- not depend on auth.uid(), which is not populated for service-role JWTs.
reset role;
set local role service_role;
select set_config('request.jwt.claim.role', 'service_role', true);
do $$
declare v jsonb;
begin
  v := public.office_reserve_budget_service(
    '22222222-2222-4222-8222-222222222222',
    'service-budget-reservation-01', 1, 5, 5,
    'service-plan', 'service-task', 'provider-a', 'model-a', '{}'::jsonb
  );
  if coalesce((v->>'ok')::boolean, false) is not true then
    raise exception 'service-role reservation failed: %', v;
  end if;

  v := public.office_settle_budget_service(
    '22222222-2222-4222-8222-222222222222',
    'service-budget-reservation-01', 0.75, '{}'::jsonb
  );
  if coalesce((v->>'ok')::boolean, false) is not true then
    raise exception 'service-role settlement failed: %', v;
  end if;
end;
$$;

reset role;
do $$
begin
  if has_function_privilege(
    'authenticated',
    'public.office_reserve_budget_service(uuid,text,numeric,numeric,numeric,text,text,text,text,jsonb)',
    'EXECUTE'
  ) then
    raise exception 'authenticated role can execute service-only reservation RPC';
  end if;
  if has_function_privilege(
    'authenticated',
    'public.office_budget_reserve_internal(uuid,text,numeric,numeric,numeric,text,text,text,text,jsonb)',
    'EXECUTE'
  ) then
    raise exception 'authenticated role can execute internal reservation helper';
  end if;
  if not has_table_privilege('authenticated', 'public.office_budget_month_ledger', 'SELECT') then
    raise exception 'authenticated owner cannot read monthly budget ledger';
  end if;
  if has_table_privilege('authenticated', 'public.office_budget_month_ledger', 'INSERT') then
    raise exception 'authenticated role can write monthly budget ledger directly';
  end if;
end;
$$;

rollback;
