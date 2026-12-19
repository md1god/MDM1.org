-- Server-managed encryption for automatic Google-account sync.
-- Legacy client-encrypted rows remain readable for one-time migration.
alter table public.mufassir_sync
  add column if not exists encryption_mode text not null default 'client-v1'
  check (encryption_mode in ('client-v1', 'server-v1'));

do $$
begin
  if not exists (
    select 1 from vault.decrypted_secrets where name = 'mufassir_sync_server_key'
  ) then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'base64'),
      'mufassir_sync_server_key',
      'Server-managed encryption key for per-user Explorer sync',
      null
    );
  end if;
end
$$;

create or replace function public.mufassir_sync_meta_v2()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, vault
as $function$
declare
  uid uuid := auth.uid();
  row_data public.mufassir_sync%rowtype;
begin
  if uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into row_data from public.mufassir_sync where user_id = uid;
  if not found then
    return jsonb_build_object('mode', 'none', 'version', null, 'updatedAt', null);
  end if;
  return jsonb_build_object(
    'mode', row_data.encryption_mode,
    'version', row_data.version,
    'updatedAt', row_data.updated_at
  );
end
$function$;

create or replace function public.mufassir_sync_read_v2()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, vault
as $function$
declare
  uid uuid := auth.uid();
  row_data public.mufassir_sync%rowtype;
  server_key text;
begin
  if uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into row_data from public.mufassir_sync where user_id = uid;
  if not found then return null; end if;

  if row_data.encryption_mode = 'server-v1' then
    select decrypted_secret into server_key
      from vault.decrypted_secrets
      where name = 'mufassir_sync_server_key';
    if server_key is null then raise exception 'SYNC_KEY_UNAVAILABLE'; end if;
    return jsonb_build_object(
      'mode', 'server-v1',
      'version', row_data.version,
      'updatedAt', row_data.updated_at,
      'payload', extensions.pgp_sym_decrypt(decode(row_data.ciphertext, 'base64'), server_key)::jsonb
    );
  end if;

  return jsonb_build_object(
    'mode', 'client-v1',
    'version', row_data.version,
    'updatedAt', row_data.updated_at,
    'ciphertext', row_data.ciphertext,
    'iv', row_data.iv,
    'salt', row_data.salt
  );
end
$function$;

create or replace function public.mufassir_sync_write_v2(
  p_payload jsonb,
  p_expected_version bigint default null
)
returns bigint
language plpgsql
security definer
set search_path = public, extensions, vault
as $function$
declare
  uid uuid := auth.uid();
  current_version bigint;
  next_version bigint;
  server_key text;
  encrypted_payload text;
begin
  if uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'INVALID_PAYLOAD' using errcode = '22023';
  end if;
  if octet_length(p_payload::text) > 40000000 then
    raise exception 'PAYLOAD_TOO_LARGE' using errcode = '22023';
  end if;

  select decrypted_secret into server_key
    from vault.decrypted_secrets
    where name = 'mufassir_sync_server_key';
  if server_key is null then raise exception 'SYNC_KEY_UNAVAILABLE'; end if;

  encrypted_payload := encode(
    extensions.pgp_sym_encrypt(
      p_payload::text,
      server_key,
      'cipher-algo=aes256, compress-algo=0'
    ),
    'base64'
  );

  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  select version into current_version
    from public.mufassir_sync
    where user_id = uid
    for update;

  if current_version is null then
    if p_expected_version is not null then
      raise exception 'SYNC_CONFLICT' using errcode = '40001';
    end if;
    next_version := 1;
  else
    if p_expected_version is null or current_version <> p_expected_version then
      raise exception 'SYNC_CONFLICT' using errcode = '40001';
    end if;
    next_version := current_version + 1;
  end if;

  insert into public.mufassir_sync(
    user_id, ciphertext, iv, salt, encryption_mode, version, updated_at
  ) values (
    uid, encrypted_payload, 'server-managed-v1', 'server-managed-v1',
    'server-v1', next_version, now()
  )
  on conflict(user_id) do update set
    ciphertext = excluded.ciphertext,
    iv = excluded.iv,
    salt = excluded.salt,
    encryption_mode = excluded.encryption_mode,
    version = excluded.version,
    updated_at = excluded.updated_at;

  return next_version;
end
$function$;

revoke all on function public.mufassir_sync_meta_v2() from public, anon;
revoke all on function public.mufassir_sync_read_v2() from public, anon;
revoke all on function public.mufassir_sync_write_v2(jsonb, bigint) from public, anon;
grant execute on function public.mufassir_sync_meta_v2() to authenticated;
grant execute on function public.mufassir_sync_read_v2() to authenticated;
grant execute on function public.mufassir_sync_write_v2(jsonb, bigint) to authenticated;
