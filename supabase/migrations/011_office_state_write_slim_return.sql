-- Egress guard: office_user_state_write used to RETURN the full (multi-MB) blob on every
-- successful save, so PostgREST sent it back to the relay each time. The relay only needs the
-- blob when there is a conflict (to hand the winning copy to the stale client). Signature is
-- unchanged; on success blob is now NULL.
create or replace function public.office_user_state_write(p_user_id uuid, p_blob text, p_expected bigint)
returns table(version bigint, blob text, conflict boolean)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  cur_version bigint;
  cur_blob text;
begin
  if p_user_id is null or p_blob is null or length(p_blob) > 8000000 then
    raise exception 'invalid state payload';
  end if;

  select s.version, s.blob into cur_version, cur_blob
    from public.office_user_state s where s.user_id = p_user_id for update;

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
