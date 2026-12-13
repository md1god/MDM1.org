-- 030_office_cloud_budget_ledger.sql
-- Atomic budget ledger/reservations for cloud execution. No secrets.
-- This is additive; local mode continues to work without it.

create table if not exists public.office_budget_ledger (
  tenant_id uuid not null references auth.users(id) on delete cascade,
  period_month date not null, -- first day of month UTC
  period_day date not null,
  monthly_limit_usd numeric(12,6) not null default 0,
  daily_limit_usd numeric(12,6) not null default 0,
  spent_month_usd numeric(12,6) not null default 0,
  spent_day_usd numeric(12,6) not null default 0,
  reserved_usd numeric(12,6) not null default 0,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, period_month, period_day)
);

create table if not exists public.office_budget_reservations (
  id text primary key,
  tenant_id uuid not null references auth.users(id) on delete cascade,
  plan_id text,
  task_id text,
  provider text,
  model text,
  reserved_usd numeric(12,6) not null default 0,
  settled_usd numeric(12,6),
  status text not null default 'reserved', -- reserved|settled|released|expired
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists office_budget_reservations_tenant_idx
  on public.office_budget_reservations (tenant_id, status, created_at desc);

alter table public.office_budget_ledger enable row level security;
alter table public.office_budget_reservations enable row level security;

drop policy if exists office_budget_ledger_select_own on public.office_budget_ledger;
create policy office_budget_ledger_select_own on public.office_budget_ledger for select using (tenant_id = auth.uid());
drop policy if exists office_budget_reservations_select_own on public.office_budget_reservations;
create policy office_budget_reservations_select_own on public.office_budget_reservations for select using (tenant_id = auth.uid());
-- writes go through RPC (security definer) after auth checks.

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
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_month date := date_trunc('month', now() at time zone 'utc')::date;
  v_day date := (now() at time zone 'utc')::date;
  v_row public.office_budget_ledger%rowtype;
  v_existing public.office_budget_reservations%rowtype;
  v_amount numeric(12,6) := greatest(0, coalesce(p_amount_usd,0));
begin
  if v_uid is null then raise exception 'unauthorized'; end if;
  if p_reservation_id is null or length(p_reservation_id) < 8 then raise exception 'invalid_reservation_id'; end if;

  select * into v_existing from public.office_budget_reservations where id = p_reservation_id and tenant_id = v_uid for update;
  if found then
    return jsonb_build_object('ok', true, 'idempotent', true, 'status', v_existing.status, 'reserved_usd', v_existing.reserved_usd);
  end if;

  insert into public.office_budget_ledger (tenant_id, period_month, period_day, monthly_limit_usd, daily_limit_usd)
  values (v_uid, v_month, v_day, greatest(0,coalesce(p_monthly_limit_usd,0)), greatest(0,coalesce(p_daily_limit_usd,0)))
  on conflict (tenant_id, period_month, period_day) do nothing;

  select * into v_row from public.office_budget_ledger
  where tenant_id = v_uid and period_month = v_month and period_day = v_day
  for update;

  if coalesce(p_monthly_limit_usd,0) > 0 and v_row.monthly_limit_usd <> p_monthly_limit_usd then
    update public.office_budget_ledger set monthly_limit_usd = p_monthly_limit_usd, updated_at = now()
    where tenant_id=v_uid and period_month=v_month and period_day=v_day;
    v_row.monthly_limit_usd := p_monthly_limit_usd;
  end if;
  if coalesce(p_daily_limit_usd,0) > 0 and v_row.daily_limit_usd <> p_daily_limit_usd then
    update public.office_budget_ledger set daily_limit_usd = p_daily_limit_usd, updated_at = now()
    where tenant_id=v_uid and period_month=v_month and period_day=v_day;
    v_row.daily_limit_usd := p_daily_limit_usd;
  end if;

  if v_row.monthly_limit_usd > 0 and (v_row.spent_month_usd + v_row.reserved_usd + v_amount) > v_row.monthly_limit_usd then
    return jsonb_build_object('ok', false, 'error', 'monthly_budget_exceeded', 'remaining_usd', greatest(0, v_row.monthly_limit_usd - v_row.spent_month_usd - v_row.reserved_usd));
  end if;
  if v_row.daily_limit_usd > 0 and (v_row.spent_day_usd + v_row.reserved_usd + v_amount) > v_row.daily_limit_usd then
    return jsonb_build_object('ok', false, 'error', 'daily_budget_exceeded', 'remaining_usd', greatest(0, v_row.daily_limit_usd - v_row.spent_day_usd - v_row.reserved_usd));
  end if;

  insert into public.office_budget_reservations (id, tenant_id, plan_id, task_id, provider, model, reserved_usd, status, meta)
  values (p_reservation_id, v_uid, p_plan_id, p_task_id, p_provider, p_model, v_amount, 'reserved', coalesce(p_meta,'{}'::jsonb));

  update public.office_budget_ledger
    set reserved_usd = reserved_usd + v_amount, updated_at = now()
    where tenant_id=v_uid and period_month=v_month and period_day=v_day;

  return jsonb_build_object('ok', true, 'idempotent', false, 'status', 'reserved', 'reserved_usd', v_amount);
end;
$$;

create or replace function public.office_settle_budget(
  p_reservation_id text,
  p_actual_usd numeric default 0,
  p_meta jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_month date := date_trunc('month', now() at time zone 'utc')::date;
  v_day date := (now() at time zone 'utc')::date;
  v_res public.office_budget_reservations%rowtype;
  v_actual numeric(12,6) := greatest(0, coalesce(p_actual_usd,0));
  v_reserved numeric(12,6);
begin
  if v_uid is null then raise exception 'unauthorized'; end if;
  select * into v_res from public.office_budget_reservations where id=p_reservation_id and tenant_id=v_uid for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_res.status = 'settled' then
    return jsonb_build_object('ok', true, 'idempotent', true, 'status', 'settled', 'settled_usd', v_res.settled_usd);
  end if;
  if v_res.status <> 'reserved' then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'status', v_res.status);
  end if;
  v_reserved := coalesce(v_res.reserved_usd,0);
  update public.office_budget_reservations
    set status='settled', settled_usd=v_actual, meta = coalesce(meta,'{}'::jsonb) || coalesce(p_meta,'{}'::jsonb), updated_at=now()
    where id=p_reservation_id and tenant_id=v_uid;
  update public.office_budget_ledger
    set reserved_usd = greatest(0, reserved_usd - v_reserved),
        spent_month_usd = spent_month_usd + v_actual,
        spent_day_usd = spent_day_usd + v_actual,
        updated_at = now()
    where tenant_id=v_uid and period_month=v_month and period_day=v_day;
  return jsonb_build_object('ok', true, 'idempotent', false, 'status', 'settled', 'reserved_usd', v_reserved, 'settled_usd', v_actual);
end;
$$;

create or replace function public.office_release_budget(
  p_reservation_id text,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_month date := date_trunc('month', now() at time zone 'utc')::date;
  v_day date := (now() at time zone 'utc')::date;
  v_res public.office_budget_reservations%rowtype;
begin
  if v_uid is null then raise exception 'unauthorized'; end if;
  select * into v_res from public.office_budget_reservations where id=p_reservation_id and tenant_id=v_uid for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_res.status = 'released' then
    return jsonb_build_object('ok', true, 'idempotent', true, 'status', 'released');
  end if;
  if v_res.status <> 'reserved' then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'status', v_res.status);
  end if;
  update public.office_budget_reservations
    set status='released', meta = coalesce(meta,'{}'::jsonb) || jsonb_build_object('release_reason', coalesce(p_reason,'')), updated_at=now()
    where id=p_reservation_id and tenant_id=v_uid;
  update public.office_budget_ledger
    set reserved_usd = greatest(0, reserved_usd - coalesce(v_res.reserved_usd,0)), updated_at = now()
    where tenant_id=v_uid and period_month=v_month and period_day=v_day;
  return jsonb_build_object('ok', true, 'idempotent', false, 'status', 'released', 'reserved_usd', v_res.reserved_usd);
end;
$$;

revoke all on function public.office_reserve_budget(text,numeric,numeric,numeric,text,text,text,text,jsonb) from public;
revoke all on function public.office_settle_budget(text,numeric,jsonb) from public;
revoke all on function public.office_release_budget(text,text) from public;
grant execute on function public.office_reserve_budget(text,numeric,numeric,numeric,text,text,text,text,jsonb) to authenticated;
grant execute on function public.office_settle_budget(text,numeric,jsonb) to authenticated;
grant execute on function public.office_release_budget(text,text) to authenticated;
