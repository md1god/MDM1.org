-- Office Workspace v2: Stripe transaction ledger.
-- Secrets and authoritative payment state stay server-side; clients only see
-- their own sanitized rows through the Edge Function.
create table if not exists public.office_stripe_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  product_id text not null check (length(product_id) between 2 and 120),
  order_id text not null,
  status text not null default 'checkout_created'
    check (status in ('checkout_created','processing','paid','failed','refunded','cancelled')),
  currency text not null default 'usd' check (currency = lower(currency) and length(currency) = 3),
  amount_total integer check (amount_total is null or amount_total >= 0),
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id text,
  stripe_customer_id text,
  stripe_event_id text unique,
  customer_email text,
  metadata jsonb not null default '{}'::jsonb,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(order_id)
);
create index if not exists office_stripe_transactions_user_idx
  on public.office_stripe_transactions(user_id, created_at desc);
create index if not exists office_stripe_transactions_product_idx
  on public.office_stripe_transactions(product_id, status, created_at desc);

alter table public.office_stripe_transactions enable row level security;
revoke all on public.office_stripe_transactions from anon, authenticated;
grant all on public.office_stripe_transactions to service_role;

-- Service-role-only RPC used by the webhook. The unique event/session/order
-- constraints make retries safe; status transitions are deliberately narrow.
create or replace function public.office_stripe_record_event(
  p_event_id text,
  p_event_type text,
  p_session_id text,
  p_payment_intent_id text,
  p_customer_id text,
  p_user_id uuid,
  p_product_id text,
  p_order_id text,
  p_status text,
  p_currency text,
  p_amount_total integer,
  p_customer_email text,
  p_paid_at timestamptz,
  p_metadata jsonb
) returns public.office_stripe_transactions
language plpgsql security definer set search_path=public
as $$
declare v_row public.office_stripe_transactions;
begin
  if p_event_id is null or p_event_id = '' or p_session_id is null or p_session_id = '' then
    raise exception 'stripe event and checkout session are required';
  end if;
  insert into public.office_stripe_transactions
    (user_id, product_id, order_id, status, currency, amount_total,
     stripe_checkout_session_id, stripe_payment_intent_id, stripe_customer_id,
     stripe_event_id, customer_email, metadata, paid_at, updated_at)
  values
    (p_user_id, coalesce(nullif(p_product_id,''),'unknown'),
     coalesce(nullif(p_order_id,''),p_session_id), p_status, lower(p_currency),
     p_amount_total, p_session_id, p_payment_intent_id, p_customer_id,
     p_event_id, nullif(p_customer_email,''), coalesce(p_metadata,'{}'::jsonb),
     p_paid_at, now())
  on conflict (order_id) do update set
    status = excluded.status,
    amount_total = coalesce(excluded.amount_total, office_stripe_transactions.amount_total),
    stripe_payment_intent_id = coalesce(excluded.stripe_payment_intent_id, office_stripe_transactions.stripe_payment_intent_id),
    stripe_customer_id = coalesce(excluded.stripe_customer_id, office_stripe_transactions.stripe_customer_id),
    stripe_event_id = excluded.stripe_event_id,
    customer_email = coalesce(excluded.customer_email, office_stripe_transactions.customer_email),
    metadata = office_stripe_transactions.metadata || excluded.metadata,
    paid_at = coalesce(excluded.paid_at, office_stripe_transactions.paid_at),
    updated_at = now()
  returning * into v_row;
  if v_row.id is null then
    select * into v_row from public.office_stripe_transactions
      where stripe_checkout_session_id = p_session_id limit 1;
  end if;
  return v_row;
end;
$$;
revoke all on function public.office_stripe_record_event(text,text,text,text,text,uuid,text,text,text,text,integer,text,timestamptz,jsonb) from public, anon, authenticated;
grant execute on function public.office_stripe_record_event(text,text,text,text,text,uuid,text,text,text,text,integer,text,timestamptz,jsonb) to service_role;
