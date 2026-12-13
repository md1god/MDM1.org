-- 031_office_cloud_budget_ledger_hardening.sql
-- Repair the v1 daily/monthly accounting split and make reservations settle
-- against the UTC period in which they were created. Adds service-role RPCs
-- for trusted server workers without exposing tenant selection to users.
--
-- This migration is additive: migration 030 remains unchanged for auditability.

create table if not exists public.office_budget_month_ledger (
  tenant_id uuid not null references auth.users(id) on delete cascade,
  period_month date not null,
  monthly_limit_usd numeric(12,6) not null default 0,
  spent_month_usd numeric(12,6) not null default 0,
  reserved_usd numeric(12,6) not null default 0,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, period_month),
  check (monthly_limit_usd >= 0),
  check (spent_month_usd >= 0),
  check (reserved_usd >= 0)
);

alter table public.office_budget_reservations
  add column if not exists period_month date,
  add column if not exists period_day date,
  add column if not exists request_fingerprint text;

-- Historical reservations are assigned to the UTC date on which they were
-- created. This is critical: settle/release must never decrement today's row
-- for a reservation made yesterday or in a previous month.
update public.office_budget_reservations
set period_day = (created_at at time zone 'UTC')::date,
    period_month = date_trunc('month', created_at at time zone 'UTC')::date
where period_day is null or period_month is null;

alter table public.office_budget_reservations
  alter column period_month set not null,
  alter column period_day set not null;

create index if not exists office_budget_reservations_period_idx
  on public.office_budget_reservations (tenant_id, period_month, period_day, status);

-- Rebuild the monthly aggregate from daily settled spend. Migration 030 stored
-- a monthly running total in each day row, so summing spent_month_usd would
-- multiply or omit usage. The sum of each day's spent_day_usd is the correct
-- monthly total.
insert into public.office_budget_month_ledger (
  tenant_id, period_month, monthly_limit_usd, spent_month_usd, reserved_usd
)
select
  d.tenant_id,
  d.period_month,
  greatest(0, max(d.monthly_limit_usd)),
  greatest(0, sum(d.spent_day_usd)),
  greatest(0, coalesce((
    select sum(r.reserved_usd)
    from public.office_budget_reservations r
    where r.tenant_id = d.tenant_id
      and r.period_month = d.period_month
      and r.status = 'reserved'
  ), 0))
from public.office_budget_ledger d
group by d.tenant_id, d.period_month
on conflict (tenant_id, period_month) do update
set monthly_limit_usd = case
      when excluded.monthly_limit_usd > 0 then excluded.monthly_limit_usd
      else public.office_budget_month_ledger.monthly_limit_usd
    end,
    spent_month_usd = greatest(
      public.office_budget_month_ledger.spent_month_usd,
      excluded.spent_month_usd
    ),
    reserved_usd = excluded.reserved_usd,
    updated_at = now();

-- Include months represented by reservations even if a damaged/old ledger
-- row is missing. Preserve existing configured limits.
insert into public.office_budget_month_ledger (tenant_id, period_month)
select distinct tenant_id, period_month
from public.office_budget_reservations
on conflict (tenant_id, period_month) do nothing;

-- Ensure a daily row exists for every historical reservation before reconciling.
insert into public.office_budget_ledger (tenant_id, period_month, period_day)
select distinct tenant_id, period_month, period_day
from public.office_budget_reservations
on conflict (tenant_id, period_month, period_day) do nothing;

-- Reconcile outstanding reservations per UTC day and month. The reservation
-- rows are the authoritative source for money still reserved.
update public.office_budget_ledger d
set reserved_usd = coalesce((
  select sum(r.reserved_usd)
  from public.office_budget_reservations r
  where r.tenant_id = d.tenant_id
    and r.period_month = d.period_month
    and r.period_day = d.period_day
    and r.status = 'reserved'
), 0),
updated_at = now();

update public.office_budget_month_ledger m
set reserved_usd = coalesce((
  select sum(r.reserved_usd)
  from public.office_budget_reservations r
  where r.tenant_id = m.tenant_id
    and r.period_month = m.period_month
    and r.status = 'reserved'
), 0),
updated_at = now();

alter table public.office_budget_month_ledger enable row level security;
drop policy if exists office_budget_month_ledger_select_own
  on public.office_budget_month_ledger;
create policy office_budget_month_ledger_select_own
  on public.office_budget_month_ledger
  for select using (tenant_id = auth.uid());

-- Clients can inspect their own totals, but all mutations are RPC-only.
revoke all on public.office_budget_month_ledger from public, anon, authenticated;
revoke all on public.office_budget_ledger from public, anon, authenticated;
revoke all on public.office_budget_reservations from public, anon, authenticated;
grant select on public.office_budget_month_ledger to authenticated;
grant select on public.office_budget_ledger to authenticated;
grant select on public.office_budget_reservations to authenticated;

create or replace function public.office_budget_reserve_internal(
  p_tenant_id uuid,
  p_reservation_id text,
  p_amount_usd numeric,
  p_monthly_limit_usd numeric,
  p_daily_limit_usd numeric,
  p_plan_id text,
  p_task_id text,
  p_provider text,
  p_model text,
  p_meta jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_now timestamptz := now();
  v_month date := date_trunc('month', now() at time zone 'UTC')::date;
  v_day date := (now() at time zone 'UTC')::date;
  v_amount numeric(12,6);
  v_month_limit numeric(12,6) := greatest(0, coalesce(p_monthly_limit_usd, 0));
  v_day_limit numeric(12,6) := greatest(0, coalesce(p_daily_limit_usd, 0));
  v_fingerprint text;
  v_existing public.office_budget_reservations%rowtype;
  v_inserted_id text;
  v_month_row public.office_budget_month_ledger%rowtype;
  v_day_row public.office_budget_ledger%rowtype;
begin
  if p_tenant_id is null then raise exception 'tenant_required'; end if;
  if p_reservation_id is null or length(p_reservation_id) < 8 then
    raise exception 'invalid_reservation_id';
  end if;
  if p_amount_usd is null or p_amount_usd < 0 or p_amount_usd > 999999.999999 then
    raise exception 'invalid_reservation_amount';
  end if;
  if coalesce(p_monthly_limit_usd, 0) < 0 or coalesce(p_daily_limit_usd, 0) < 0 then
    raise exception 'invalid_budget_limit';
  end if;

  v_amount := p_amount_usd::numeric(12,6);
  v_fingerprint := md5(jsonb_build_object(
    'tenant_id', p_tenant_id,
    'amount_usd', v_amount,
    'monthly_limit_usd', v_month_limit,
    'daily_limit_usd', v_day_limit,
    'plan_id', p_plan_id,
    'task_id', p_task_id,
    'provider', p_provider,
    'model', p_model,
    'meta', coalesce(p_meta, '{}'::jsonb)
  )::text);

  -- Lock order is always month -> day -> reservation. This serializes all
  -- reservations for one tenant/month and prevents concurrent overspend.
  insert into public.office_budget_month_ledger (
    tenant_id, period_month, monthly_limit_usd
  ) values (p_tenant_id, v_month, v_month_limit)
  on conflict (tenant_id, period_month) do update
    set monthly_limit_usd = case
      when excluded.monthly_limit_usd > 0 then excluded.monthly_limit_usd
      else public.office_budget_month_ledger.monthly_limit_usd
    end,
    updated_at = now();

  select * into v_month_row
  from public.office_budget_month_ledger
  where tenant_id = p_tenant_id and period_month = v_month
  for update;

  insert into public.office_budget_ledger (
    tenant_id, period_month, period_day, monthly_limit_usd, daily_limit_usd
  ) values (p_tenant_id, v_month, v_day, v_month_limit, v_day_limit)
  on conflict (tenant_id, period_month, period_day) do update
    set daily_limit_usd = case
      when excluded.daily_limit_usd > 0 then excluded.daily_limit_usd
      else public.office_budget_ledger.daily_limit_usd
    end,
    updated_at = now();

  select * into v_day_row
  from public.office_budget_ledger
  where tenant_id = p_tenant_id
    and period_month = v_month
    and period_day = v_day
  for update;

  select * into v_existing
  from public.office_budget_reservations
  where id = p_reservation_id;

  if found then
    if v_existing.tenant_id <> p_tenant_id
       or v_existing.request_fingerprint is distinct from v_fingerprint then
      return jsonb_build_object('ok', false, 'error', 'idempotency_conflict');
    end if;
    return jsonb_build_object(
      'ok', true, 'idempotent', true, 'status', v_existing.status,
      'reserved_usd', v_existing.reserved_usd,
      'settled_usd', v_existing.settled_usd
    );
  end if;

  if v_month_row.monthly_limit_usd > 0
     and v_month_row.spent_month_usd + v_month_row.reserved_usd + v_amount > v_month_row.monthly_limit_usd then
    return jsonb_build_object(
      'ok', false, 'error', 'monthly_budget_exceeded',
      'remaining_usd', greatest(0, v_month_row.monthly_limit_usd - v_month_row.spent_month_usd - v_month_row.reserved_usd)
    );
  end if;

  if v_day_row.daily_limit_usd > 0
     and v_day_row.spent_day_usd + v_day_row.reserved_usd + v_amount > v_day_row.daily_limit_usd then
    return jsonb_build_object(
      'ok', false, 'error', 'daily_budget_exceeded',
      'remaining_usd', greatest(0, v_day_row.daily_limit_usd - v_day_row.spent_day_usd - v_day_row.reserved_usd)
    );
  end if;

  insert into public.office_budget_reservations (
    id, tenant_id, plan_id, task_id, provider, model, reserved_usd,
    status, meta, period_month, period_day, request_fingerprint
  ) values (
    p_reservation_id, p_tenant_id, p_plan_id, p_task_id, p_provider, p_model,
    v_amount, 'reserved', coalesce(p_meta, '{}'::jsonb),
    v_month, v_day, v_fingerprint
  ) on conflict (id) do nothing
  returning id into v_inserted_id;

  if v_inserted_id is null then
    select * into v_existing
    from public.office_budget_reservations
    where id = p_reservation_id;
    if not found or v_existing.tenant_id <> p_tenant_id
       or v_existing.request_fingerprint is distinct from v_fingerprint then
      return jsonb_build_object('ok', false, 'error', 'idempotency_conflict');
    end if;
    return jsonb_build_object(
      'ok', true, 'idempotent', true, 'status', v_existing.status,
      'reserved_usd', v_existing.reserved_usd,
      'settled_usd', v_existing.settled_usd
    );
  end if;

  update public.office_budget_month_ledger
  set reserved_usd = reserved_usd + v_amount, updated_at = now()
  where tenant_id = p_tenant_id and period_month = v_month;

  update public.office_budget_ledger
  set reserved_usd = reserved_usd + v_amount, updated_at = now()
  where tenant_id = p_tenant_id and period_month = v_month and period_day = v_day;

  return jsonb_build_object(
    'ok', true, 'idempotent', false, 'status', 'reserved',
    'reserved_usd', v_amount, 'period_month', v_month, 'period_day', v_day
  );
end;
$$;

create or replace function public.office_budget_settle_internal(
  p_tenant_id uuid,
  p_reservation_id text,
  p_actual_usd numeric,
  p_meta jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_res public.office_budget_reservations%rowtype;
  v_actual numeric(12,6);
  v_month_row public.office_budget_month_ledger%rowtype;
  v_day_row public.office_budget_ledger%rowtype;
  v_month_over boolean := false;
  v_day_over boolean := false;
begin
  if p_tenant_id is null then raise exception 'tenant_required'; end if;
  if p_actual_usd is null or p_actual_usd < 0 or p_actual_usd > 999999.999999 then
    raise exception 'invalid_actual_amount';
  end if;
  v_actual := p_actual_usd::numeric(12,6);

  select * into v_res
  from public.office_budget_reservations
  where id = p_reservation_id and tenant_id = p_tenant_id;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;

  if v_res.status = 'settled' then
    if v_res.settled_usd is distinct from v_actual then
      return jsonb_build_object('ok', false, 'error', 'idempotency_conflict');
    end if;
    return jsonb_build_object('ok', true, 'idempotent', true, 'status', 'settled', 'settled_usd', v_res.settled_usd);
  end if;
  if v_res.status <> 'reserved' then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'status', v_res.status);
  end if;

  -- Use the dates saved on the reservation, not the current UTC date.
  insert into public.office_budget_month_ledger (tenant_id, period_month)
  values (p_tenant_id, v_res.period_month)
  on conflict (tenant_id, period_month) do nothing;
  select * into v_month_row
  from public.office_budget_month_ledger
  where tenant_id = p_tenant_id and period_month = v_res.period_month
  for update;

  insert into public.office_budget_ledger (tenant_id, period_month, period_day)
  values (p_tenant_id, v_res.period_month, v_res.period_day)
  on conflict (tenant_id, period_month, period_day) do nothing;
  select * into v_day_row
  from public.office_budget_ledger
  where tenant_id = p_tenant_id
    and period_month = v_res.period_month
    and period_day = v_res.period_day
  for update;

  select * into v_res
  from public.office_budget_reservations
  where id = p_reservation_id and tenant_id = p_tenant_id
  for update;

  if v_res.status = 'settled' then
    if v_res.settled_usd is distinct from v_actual then
      return jsonb_build_object('ok', false, 'error', 'idempotency_conflict');
    end if;
    return jsonb_build_object('ok', true, 'idempotent', true, 'status', 'settled', 'settled_usd', v_res.settled_usd);
  end if;
  if v_res.status <> 'reserved' then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'status', v_res.status);
  end if;

  update public.office_budget_reservations
  set status = 'settled',
      settled_usd = v_actual,
      meta = coalesce(meta, '{}'::jsonb) || coalesce(p_meta, '{}'::jsonb),
      updated_at = now()
  where id = p_reservation_id and tenant_id = p_tenant_id;

  update public.office_budget_month_ledger
  set reserved_usd = greatest(0, reserved_usd - v_res.reserved_usd),
      spent_month_usd = spent_month_usd + v_actual,
      updated_at = now()
  where tenant_id = p_tenant_id and period_month = v_res.period_month;

  update public.office_budget_ledger
  set reserved_usd = greatest(0, reserved_usd - v_res.reserved_usd),
      spent_day_usd = spent_day_usd + v_actual,
      updated_at = now()
  where tenant_id = p_tenant_id
    and period_month = v_res.period_month
    and period_day = v_res.period_day;

  select (monthly_limit_usd > 0 and spent_month_usd + reserved_usd > monthly_limit_usd)
  into v_month_over
  from public.office_budget_month_ledger
  where tenant_id = p_tenant_id and period_month = v_res.period_month;

  select (daily_limit_usd > 0 and spent_day_usd + reserved_usd > daily_limit_usd)
  into v_day_over
  from public.office_budget_ledger
  where tenant_id = p_tenant_id
    and period_month = v_res.period_month
    and period_day = v_res.period_day;

  return jsonb_build_object(
    'ok', true, 'idempotent', false, 'status', 'settled',
    'reserved_usd', v_res.reserved_usd, 'settled_usd', v_actual,
    'over_budget_after_settlement', coalesce(v_month_over, false) or coalesce(v_day_over, false)
  );
end;
$$;

create or replace function public.office_budget_release_internal(
  p_tenant_id uuid,
  p_reservation_id text,
  p_reason text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_res public.office_budget_reservations%rowtype;
begin
  if p_tenant_id is null then raise exception 'tenant_required'; end if;

  select * into v_res
  from public.office_budget_reservations
  where id = p_reservation_id and tenant_id = p_tenant_id;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_res.status = 'released' then
    return jsonb_build_object('ok', true, 'idempotent', true, 'status', 'released');
  end if;
  if v_res.status <> 'reserved' then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'status', v_res.status);
  end if;

  -- Lock the exact month/day that was reserved. Keep lock order aligned with
  -- reserve/settle (month -> day -> reservation) to avoid deadlocks.
  insert into public.office_budget_month_ledger (tenant_id, period_month)
  values (p_tenant_id, v_res.period_month)
  on conflict (tenant_id, period_month) do nothing;
  perform 1 from public.office_budget_month_ledger
  where tenant_id = p_tenant_id and period_month = v_res.period_month
  for update;

  insert into public.office_budget_ledger (tenant_id, period_month, period_day)
  values (p_tenant_id, v_res.period_month, v_res.period_day)
  on conflict (tenant_id, period_month, period_day) do nothing;
  perform 1 from public.office_budget_ledger
  where tenant_id = p_tenant_id
    and period_month = v_res.period_month
    and period_day = v_res.period_day
  for update;

  select * into v_res
  from public.office_budget_reservations
  where id = p_reservation_id and tenant_id = p_tenant_id
  for update;

  if v_res.status = 'released' then
    return jsonb_build_object('ok', true, 'idempotent', true, 'status', 'released');
  end if;
  if v_res.status <> 'reserved' then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'status', v_res.status);
  end if;

  update public.office_budget_reservations
  set status = 'released',
      meta = coalesce(meta, '{}'::jsonb) || jsonb_build_object('release_reason', coalesce(p_reason, '')),
      updated_at = now()
  where id = p_reservation_id and tenant_id = p_tenant_id;

  update public.office_budget_month_ledger
  set reserved_usd = greatest(0, reserved_usd - v_res.reserved_usd), updated_at = now()
  where tenant_id = p_tenant_id and period_month = v_res.period_month;

  update public.office_budget_ledger
  set reserved_usd = greatest(0, reserved_usd - v_res.reserved_usd), updated_at = now()
  where tenant_id = p_tenant_id
    and period_month = v_res.period_month
    and period_day = v_res.period_day;

  return jsonb_build_object(
    'ok', true, 'idempotent', false, 'status', 'released',
    'reserved_usd', v_res.reserved_usd, 'period_month', v_res.period_month, 'period_day', v_res.period_day
  );
end;
$$;

-- User-facing RPCs derive tenant identity only from the authenticated JWT.
create or replace function public.office_reserve_budget(
  p_reservation_id text,
  p_amount_usd numeric,
  p_monthly_limit_usd numeric default 0,
  p_daily_limit_usd numeric default 0,
  p_plan_id text default null,
  p_task_id text default null,
  p_provider text default null,
  p_model text default null,
  p_meta jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_tenant uuid := auth.uid();
begin
  if v_tenant is null or auth.role() is distinct from 'authenticated' then raise exception 'unauthorized'; end if;
  return public.office_budget_reserve_internal(
    v_tenant, p_reservation_id, p_amount_usd, p_monthly_limit_usd,
    p_daily_limit_usd, p_plan_id, p_task_id, p_provider, p_model, p_meta
  );
end;
$$;

create or replace function public.office_settle_budget(
  p_reservation_id text,
  p_actual_usd numeric default 0,
  p_meta jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_tenant uuid := auth.uid();
begin
  if v_tenant is null or auth.role() is distinct from 'authenticated' then raise exception 'unauthorized'; end if;
  return public.office_budget_settle_internal(v_tenant, p_reservation_id, p_actual_usd, p_meta);
end;
$$;

create or replace function public.office_release_budget(
  p_reservation_id text,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_tenant uuid := auth.uid();
begin
  if v_tenant is null or auth.role() is distinct from 'authenticated' then raise exception 'unauthorized'; end if;
  return public.office_budget_release_internal(v_tenant, p_reservation_id, p_reason);
end;
$$;

-- Server-only RPCs accept an explicit tenant only from a service-role JWT.
create or replace function public.office_reserve_budget_service(
  p_tenant_id uuid,
  p_reservation_id text,
  p_amount_usd numeric,
  p_monthly_limit_usd numeric default 0,
  p_daily_limit_usd numeric default 0,
  p_plan_id text default null,
  p_task_id text default null,
  p_provider text default null,
  p_model text default null,
  p_meta jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service_role_required'; end if;
  return public.office_budget_reserve_internal(
    p_tenant_id, p_reservation_id, p_amount_usd, p_monthly_limit_usd,
    p_daily_limit_usd, p_plan_id, p_task_id, p_provider, p_model, p_meta
  );
end;
$$;

create or replace function public.office_settle_budget_service(
  p_tenant_id uuid,
  p_reservation_id text,
  p_actual_usd numeric default 0,
  p_meta jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service_role_required'; end if;
  return public.office_budget_settle_internal(p_tenant_id, p_reservation_id, p_actual_usd, p_meta);
end;
$$;

create or replace function public.office_release_budget_service(
  p_tenant_id uuid,
  p_reservation_id text,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service_role_required'; end if;
  return public.office_budget_release_internal(p_tenant_id, p_reservation_id, p_reason);
end;
$$;

-- Do not expose the internal helpers. User RPCs are authenticated-only;
-- explicit-tenant RPCs are service_role-only.
revoke all on function public.office_budget_reserve_internal(uuid,text,numeric,numeric,numeric,text,text,text,text,jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.office_budget_settle_internal(uuid,text,numeric,jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.office_budget_release_internal(uuid,text,text)
  from public, anon, authenticated, service_role;

revoke all on function public.office_reserve_budget(text,numeric,numeric,numeric,text,text,text,text,jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.office_settle_budget(text,numeric,jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.office_release_budget(text,text)
  from public, anon, authenticated, service_role;

revoke all on function public.office_reserve_budget_service(uuid,text,numeric,numeric,numeric,text,text,text,text,jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.office_settle_budget_service(uuid,text,numeric,jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.office_release_budget_service(uuid,text,text)
  from public, anon, authenticated, service_role;

grant execute on function public.office_reserve_budget(text,numeric,numeric,numeric,text,text,text,text,jsonb)
  to authenticated;
grant execute on function public.office_settle_budget(text,numeric,jsonb)
  to authenticated;
grant execute on function public.office_release_budget(text,text)
  to authenticated;

grant execute on function public.office_reserve_budget_service(uuid,text,numeric,numeric,numeric,text,text,text,text,jsonb)
  to service_role;
grant execute on function public.office_settle_budget_service(uuid,text,numeric,jsonb)
  to service_role;
grant execute on function public.office_release_budget_service(uuid,text,text)
  to service_role;

comment on table public.office_budget_month_ledger is
  'Single row per tenant/month; canonical monthly spend and reservation totals.';
comment on column public.office_budget_reservations.period_day is
  'UTC reservation day. Settle/release always adjust this day, never the current day.';
comment on column public.office_budget_reservations.request_fingerprint is
  'Canonical MD5 fingerprint used to reject reuse of a reservation ID with a different payload.';
