-- Office payments: server-trusted checkout links and webhook events.
-- The browser may prepare a link, but only a verified Stripe webhook can create revenue.
create table if not exists public.office_payment_links (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  customer_id text not null,
  amount_cents integer not null check (amount_cents > 0),
  currency text not null default 'usd' check (currency ~ '^[a-z]{3}$'),
  checkout_session_id text not null unique,
  checkout_url text not null,
  status text not null default 'open' check (status in ('open','paid','expired','cancelled')),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists office_payment_links_owner_idx on public.office_payment_links(owner_user_id, created_at desc);
create index if not exists office_payment_links_customer_idx on public.office_payment_links(owner_user_id, customer_id);

create table if not exists public.office_payment_events (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  stripe_event_id text not null unique,
  checkout_session_id text not null,
  customer_id text not null,
  amount_cents integer not null check (amount_cents > 0),
  currency text not null check (currency ~ '^[a-z]{3}$'),
  status text not null check (status = 'paid'),
  received_at timestamptz not null default now()
);
create index if not exists office_payment_events_owner_idx on public.office_payment_events(owner_user_id, received_at desc);

alter table public.office_payment_links enable row level security;
alter table public.office_payment_events enable row level security;
revoke all on public.office_payment_links from anon, authenticated;
revoke all on public.office_payment_events from anon, authenticated;
grant all on public.office_payment_links to service_role;
grant all on public.office_payment_events to service_role;
