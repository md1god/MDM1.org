-- 013: Pin the already-applied production change to office_user_state_write as a
-- repository migration so live SQL and GitHub cannot drift. (Egress guard.)
--
-- Compared against live pg_get_functiondef('public.office_user_state_write'::regproc):
--   signature, returns-table shape, LANGUAGE plpgsql, SECURITY DEFINER,
--   search_path=public, FOR UPDATE, insert-if-not-found, conflict-only blob,
--   success path NOT reading s.blob, p_blob/p_user_id null checks,
--   length(p_blob) > 8000000 bound — all identical to live.
-- create-or-replace is idempotent; existing table permissions are untouched.
-- Applied once by scripts/apply_supabase_migrations.py (ledger mdm1_schema_migrations),
-- in order AFTER 011_office_state_write_slim_return.sql and 012_office_server_worker.sql.
create or replace function public.office_user_state_write(p_user_id uuid, p_blob text, p_expected bigint)
returns table(version bigint, blob text, conflict boolean)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare cur_version bigint; cur_blob text; begin
  if p_user_id is null or p_blob is null or length(p_blob) > 8000000 then
    raise exception 'invalid state payload';
  end if;
  -- Egress guard: read ONLY version under the row lock; fetch cur_blob solely on conflict.
  select s.version into cur_version from public.office_user_state s where s.user_id = p_user_id for update;
  if not found then
    insert into public.office_user_state (user_id, blob, version)
      values (p_user_id, p_blob, 1)
      returning office_user_state.version into version;
    blob := null;
    conflict := false;
    return next;
    return;
  end if;
  if p_expected <> cur_version then
    select s.blob into cur_blob from public.office_user_state s where s.user_id = p_user_id;
    version := cur_version;
    blob := cur_blob;
    conflict := true;
    return next;
    return;
  end if;
  update public.office_user_state s
     set blob = p_blob, version = cur_version + 1, updated_at = now()
   where s.user_id = p_user_id
  returning s.version into version;
  blob := null;
  conflict := false;
  return next;
end;
$function$;
