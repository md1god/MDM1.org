-- Official per-user publishing connectors. Secrets are service-role-only.
create table if not exists public.office_connector_oauth_states (
  state_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  used boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists office_connector_oauth_expiry_idx on public.office_connector_oauth_states(expires_at);
create table if not exists public.office_connected_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('facebook','instagram','telegram')),
  account_id text not null,
  account_name text not null default '',
  encrypted_token text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  status text not null default 'connected' check (status in ('connected','revoked','error')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id,provider,account_id)
);
create index if not exists office_connected_accounts_owner_idx on public.office_connected_accounts(user_id,provider,status);
alter table public.office_connector_oauth_states enable row level security;
alter table public.office_connected_accounts enable row level security;
revoke all on public.office_connector_oauth_states from anon, authenticated;
revoke all on public.office_connected_accounts from anon, authenticated;
grant all on public.office_connector_oauth_states to service_role;
grant all on public.office_connected_accounts to service_role;
create or replace function public.office_connector_oauth_consume(p_state_hash text)
returns table(user_id uuid)
language plpgsql security definer set search_path=public
as $$
begin
  return query
  update public.office_connector_oauth_states s
     set used=true
   where s.state_hash=p_state_hash and s.used=false and s.expires_at>now()
  returning s.user_id;
end;
$$;
revoke all on function public.office_connector_oauth_consume(text) from public, anon, authenticated;
grant execute on function public.office_connector_oauth_consume(text) to service_role;

-- Server-side idempotency/audit ledger. Campaign bodies are never stored here.
create table if not exists public.office_connector_publications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  intent_id text not null,
  provider text not null check (provider in ('facebook','instagram','telegram')),
  account_id text not null,
  content_hash text not null,
  status text not null default 'pending' check (status in ('pending','published','failed')),
  provider_result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique(user_id,intent_id)
);
alter table public.office_connector_publications enable row level security;
revoke all on public.office_connector_publications from anon, authenticated;
grant all on public.office_connector_publications to service_role;
