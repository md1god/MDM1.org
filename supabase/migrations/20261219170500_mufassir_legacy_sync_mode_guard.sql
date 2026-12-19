-- Keep older open Explorer tabs identifiable as legacy client-encrypted writes.
-- The next current client can then decrypt them with its previously stored key.
create or replace function public.mufassir_sync_write(
  p_ciphertext text,
  p_iv text,
  p_salt text,
  p_expected_version bigint default null
)
returns bigint
language plpgsql
security definer
set search_path to public
as $function$
declare
  uid uuid := auth.uid();
  current_version bigint;
  next_version bigint;
begin
  if uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  if length(p_ciphertext) > 50000000 then raise exception 'PAYLOAD_TOO_LARGE' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  select version into current_version
    from public.mufassir_sync
    where user_id = uid
    for update;
  if current_version is null then
    if p_expected_version is not null then raise exception 'SYNC_CONFLICT' using errcode = '40001'; end if;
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
    uid, p_ciphertext, p_iv, p_salt, 'client-v1', next_version, now()
  )
  on conflict(user_id) do update set
    ciphertext = excluded.ciphertext,
    iv = excluded.iv,
    salt = excluded.salt,
    encryption_mode = 'client-v1',
    version = excluded.version,
    updated_at = excluded.updated_at;
  return next_version;
end;
$function$;

revoke all on function public.mufassir_sync_write(text, text, text, bigint) from public, anon;
grant execute on function public.mufassir_sync_write(text, text, text, bigint) to authenticated;
