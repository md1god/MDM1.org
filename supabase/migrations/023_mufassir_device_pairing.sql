-- One-time, same-account device pairing for encrypted Explorer sync.
-- Only SHA-256 token hashes are stored; raw QR tokens never reach the database.
create table if not exists public.mufassir_device_pairings (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists mufassir_device_pairings_owner_idx
  on public.mufassir_device_pairings(user_id, expires_at);

alter table public.mufassir_device_pairings enable row level security;
revoke all on public.mufassir_device_pairings from public, anon, authenticated;

create or replace function public.mufassir_pairing_create(p_token_hash text)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  expiry timestamptz := now() + interval '3 minutes';
begin
  if uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}
    raise exception 'INVALID_PAIRING_TOKEN' using errcode = '22023';
  end if;

  delete from public.mufassir_device_pairings
  where expires_at < now() or consumed_at is not null;

  insert into public.mufassir_device_pairings(token_hash, user_id, expires_at)
  values (p_token_hash, uid, expiry);

  return expiry;
end;
$$;

create or replace function public.mufassir_pairing_consume(p_token_hash text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  owner_id uuid;
  expiry timestamptz;
  used_at timestamptz;
begin
  if uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_PAIRING_TOKEN' using errcode = '22023';
  end if;

  select user_id, expires_at, consumed_at
    into owner_id, expiry, used_at
    from public.mufassir_device_pairings
    where token_hash = p_token_hash
    for update;

  if owner_id is null or owner_id <> uid or expiry <= now() or used_at is not null then
    raise exception 'PAIRING_INVALID_OR_EXPIRED' using errcode = '22023';
  end if;

  update public.mufassir_device_pairings
    set consumed_at = now()
    where token_hash = p_token_hash;

  return true;
end;
$$;

create or replace function public.mufassir_pairing_status(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  row_data public.mufassir_device_pairings%rowtype;
begin
  if uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_PAIRING_TOKEN' using errcode = '22023';
  end if;

  select *
    into row_data
    from public.mufassir_device_pairings
    where token_hash = p_token_hash and user_id = uid;

  if row_data.token_hash is null or row_data.expires_at <= now() then
    return jsonb_build_object('state', 'expired');
  end if;

  return jsonb_build_object(
    'state',
    case when row_data.consumed_at is null then 'waiting' else 'paired' end
  );
end;
$$;

create or replace function public.mufassir_pairing_cancel(p_token_hash text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_PAIRING_TOKEN' using errcode = '22023';
  end if;

  delete from public.mufassir_device_pairings
    where token_hash = p_token_hash and user_id = uid;

  return found;
end;
$$;

revoke all on function public.mufassir_pairing_create(text) from public, anon;
revoke all on function public.mufassir_pairing_consume(text) from public, anon;
revoke all on function public.mufassir_pairing_status(text) from public, anon;
revoke all on function public.mufassir_pairing_cancel(text) from public, anon;

grant execute on function public.mufassir_pairing_create(text) to authenticated;
grant execute on function public.mufassir_pairing_consume(text) to authenticated;
grant execute on function public.mufassir_pairing_status(text) to authenticated;
grant execute on function public.mufassir_pairing_cancel(text) to authenticated;
 then
    raise exception 'INVALID_PAIRING_TOKEN' using errcode = '22023';
  end if;

  delete from public.mufassir_device_pairings
  where expires_at < now() or consumed_at is not null;

  insert into public.mufassir_device_pairings(token_hash, user_id, expires_at)
  values (p_token_hash, uid, expiry);

  return expiry;
end;
$$;

create or replace function public.mufassir_pairing_consume(p_token_hash text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  owner_id uuid;
  expiry timestamptz;
  used_at timestamptz;
begin
  if uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}
    raise exception 'INVALID_PAIRING_TOKEN' using errcode = '22023';
  end if;

  select user_id, expires_at, consumed_at
    into owner_id, expiry, used_at
    from public.mufassir_device_pairings
    where token_hash = p_token_hash
    for update;

  if owner_id is null or owner_id <> uid or expiry <= now() or used_at is not null then
    raise exception 'PAIRING_INVALID_OR_EXPIRED' using errcode = '22023';
  end if;

  update public.mufassir_device_pairings
    set consumed_at = now()
    where token_hash = p_token_hash;

  return true;
end;
$$;

create or replace function public.mufassir_pairing_status(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  row_data public.mufassir_device_pairings%rowtype;
begin
  if uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_PAIRING_TOKEN' using errcode = '22023';
  end if;

  select *
    into row_data
    from public.mufassir_device_pairings
    where token_hash = p_token_hash and user_id = uid;

  if row_data.token_hash is null or row_data.expires_at <= now() then
    return jsonb_build_object('state', 'expired');
  end if;

  return jsonb_build_object(
    'state',
    case when row_data.consumed_at is null then 'waiting' else 'paired' end
  );
end;
$$;

create or replace function public.mufassir_pairing_cancel(p_token_hash text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_PAIRING_TOKEN' using errcode = '22023';
  end if;

  delete from public.mufassir_device_pairings
    where token_hash = p_token_hash and user_id = uid;

  return found;
end;
$$;

revoke all on function public.mufassir_pairing_create(text) from public, anon;
revoke all on function public.mufassir_pairing_consume(text) from public, anon;
revoke all on function public.mufassir_pairing_status(text) from public, anon;
revoke all on function public.mufassir_pairing_cancel(text) from public, anon;

grant execute on function public.mufassir_pairing_create(text) to authenticated;
grant execute on function public.mufassir_pairing_consume(text) to authenticated;
grant execute on function public.mufassir_pairing_status(text) to authenticated;
grant execute on function public.mufassir_pairing_cancel(text) to authenticated;
 then
    raise exception 'INVALID_PAIRING_TOKEN' using errcode = '22023';
  end if;

  select user_id, expires_at, consumed_at
    into owner_id, expiry, used_at
    from public.mufassir_device_pairings
    where token_hash = p_token_hash
    for update;

  if owner_id is null or owner_id <> uid or expiry <= now() or used_at is not null then
    raise exception 'PAIRING_INVALID_OR_EXPIRED' using errcode = '22023';
  end if;

  update public.mufassir_device_pairings
    set consumed_at = now()
    where token_hash = p_token_hash;

  return true;
end;
$$;

create or replace function public.mufassir_pairing_status(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  row_data public.mufassir_device_pairings%rowtype;
begin
  if uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}
    raise exception 'INVALID_PAIRING_TOKEN' using errcode = '22023';
  end if;

  select *
    into row_data
    from public.mufassir_device_pairings
    where token_hash = p_token_hash and user_id = uid;

  if row_data.token_hash is null or row_data.expires_at <= now() then
    return jsonb_build_object('state', 'expired');
  end if;

  return jsonb_build_object(
    'state',
    case when row_data.consumed_at is null then 'waiting' else 'paired' end
  );
end;
$$;

create or replace function public.mufassir_pairing_cancel(p_token_hash text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_PAIRING_TOKEN' using errcode = '22023';
  end if;

  delete from public.mufassir_device_pairings
    where token_hash = p_token_hash and user_id = uid;

  return found;
end;
$$;

revoke all on function public.mufassir_pairing_create(text) from public, anon;
revoke all on function public.mufassir_pairing_consume(text) from public, anon;
revoke all on function public.mufassir_pairing_status(text) from public, anon;
revoke all on function public.mufassir_pairing_cancel(text) from public, anon;

grant execute on function public.mufassir_pairing_create(text) to authenticated;
grant execute on function public.mufassir_pairing_consume(text) to authenticated;
grant execute on function public.mufassir_pairing_status(text) to authenticated;
grant execute on function public.mufassir_pairing_cancel(text) to authenticated;
 then
    raise exception 'INVALID_PAIRING_TOKEN' using errcode = '22023';
  end if;

  select *
    into row_data
    from public.mufassir_device_pairings
    where token_hash = p_token_hash and user_id = uid;

  if row_data.token_hash is null or row_data.expires_at <= now() then
    return jsonb_build_object('state', 'expired');
  end if;

  return jsonb_build_object(
    'state',
    case when row_data.consumed_at is null then 'waiting' else 'paired' end
  );
end;
$$;

create or replace function public.mufassir_pairing_cancel(p_token_hash text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}
    raise exception 'INVALID_PAIRING_TOKEN' using errcode = '22023';
  end if;

  delete from public.mufassir_device_pairings
    where token_hash = p_token_hash and user_id = uid;

  return found;
end;
$$;

revoke all on function public.mufassir_pairing_create(text) from public, anon;
revoke all on function public.mufassir_pairing_consume(text) from public, anon;
revoke all on function public.mufassir_pairing_status(text) from public, anon;
revoke all on function public.mufassir_pairing_cancel(text) from public, anon;

grant execute on function public.mufassir_pairing_create(text) to authenticated;
grant execute on function public.mufassir_pairing_consume(text) to authenticated;
grant execute on function public.mufassir_pairing_status(text) to authenticated;
grant execute on function public.mufassir_pairing_cancel(text) to authenticated;
 then
    raise exception 'INVALID_PAIRING_TOKEN' using errcode = '22023';
  end if;

  delete from public.mufassir_device_pairings
    where token_hash = p_token_hash and user_id = uid;

  return found;
end;
$$;

revoke all on function public.mufassir_pairing_create(text) from public, anon;
revoke all on function public.mufassir_pairing_consume(text) from public, anon;
revoke all on function public.mufassir_pairing_status(text) from public, anon;
revoke all on function public.mufassir_pairing_cancel(text) from public, anon;

grant execute on function public.mufassir_pairing_create(text) to authenticated;
grant execute on function public.mufassir_pairing_consume(text) to authenticated;
grant execute on function public.mufassir_pairing_status(text) to authenticated;
grant execute on function public.mufassir_pairing_cancel(text) to authenticated;
