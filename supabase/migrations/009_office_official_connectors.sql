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

-- Atomic per-user/per-account reservation: serializes concurrent publishes and
-- prevents replay of an intent or bypass of the daily cap with parallel calls.
create or replace function public.office_connector_publish_reserve(
  p_user_id uuid,
  p_intent_id text,
  p_provider text,
  p_account_id text,
  p_content_hash text,
  p_daily_limit integer
) returns table(reserved boolean, error text, publication_id uuid)
language plpgsql
security definer
set search_path=public
as $$
declare
  v_count integer;
  v_id uuid;
begin
  if p_user_id is null or p_intent_id is null or length(p_intent_id) < 3
     or p_provider not in ('facebook','instagram','telegram')
     or p_account_id is null or p_content_hash is null
     or p_daily_limit < 1 or p_daily_limit > 100 then
    raise exception 'invalid connector publish reservation';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    p_user_id::text || ':' || p_provider || ':' || p_account_id, 0
  ));

  if exists (
    select 1 from public.office_connector_publications p
     where p.user_id=p_user_id and p.intent_id=p_intent_id
  ) then
    reserved := false; error := 'duplicate_intent'; publication_id := null;
    return next; return;
  end if;

  select count(*)::integer into v_count
    from public.office_connector_publications p
   where p.user_id=p_user_id and p.provider=p_provider
     and p.account_id=p_account_id
     and p.created_at >= now() - interval '24 hours';

  if v_count >= p_daily_limit then
    reserved := false; error := 'daily_limit'; publication_id := null;
    return next; return;
  end if;

  insert into public.office_connector_publications
    (user_id,intent_id,provider,account_id,content_hash,status)
  values
    (p_user_id,p_intent_id,p_provider,p_account_id,p_content_hash,'pending')
  returning id into v_id;

  reserved := true; error := null; publication_id := v_id;
  return next;
end;
$$;
revoke all on function public.office_connector_publish_reserve(uuid,text,text,text,text,integer) from public, anon, authenticated;
grant execute on function public.office_connector_publish_reserve(uuid,text,text,text,text,integer) to service_role;
