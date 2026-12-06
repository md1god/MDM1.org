-- Explorer Quran import: durable orphan reconciliation + per-user rate limiting.
-- Local migration only; do not apply automatically. Requires `023` and `024` applied first.
-- Does not modify `023`, `024`, Quran source text, existing tables' RLS, or existing permissions.
-- No JWTs, API keys, file contents, secrets in logs. `owner_id` DB identity; `reason` machine code only.
-- `source_storage_path` is protected metadata, not source contents.

begin;

/* ---------------- durable orphan queue ---------------- */

create table if not exists explorer_private.quran_source_orphans (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  bucket text not null default 'explorer-quran-source',
  source_storage_path text not null unique,
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  source_bytes bigint not null check (source_bytes > 0),
  status text not null default 'pending' check (
    status in ('pending','orphan_candidate','referenced','delete_failed','deleted','conflict')
  ),
  reason text,
  not_before timestamptz not null default now(),
  attempts integer not null default 0 check (attempts >= 0),
  claim_token uuid,
  claimed_at timestamptz,
  lease_until timestamptz,
  storage_verified_at timestamptz,
  storage_verified_method text check (
    storage_verified_method is null
    or storage_verified_method in ('head_404','list_absent','info_404')
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (storage_verified_at is null and storage_verified_method is null)
    or (storage_verified_at is not null and storage_verified_method is not null)
  )
);

-- Upgrade path if an earlier draft of this migration created the table.
alter table explorer_private.quran_source_orphans
  add column if not exists claimed_at timestamptz,
  add column if not exists storage_verified_at timestamptz,
  add column if not exists storage_verified_method text;

create index if not exists quran_source_orphans_reconcile_idx
  on explorer_private.quran_source_orphans(status, not_before, lease_until)
  where status in ('pending','orphan_candidate','delete_failed');
create index if not exists quran_source_orphans_source_idx
  on explorer_private.quran_source_orphans(source_storage_path);

/* ---------------- durable rate limiting + reservation recovery ---------------- */

create table if not exists explorer_private.quran_import_attempts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  request_bytes bigint not null check (request_bytes > 0),
  source_storage_path text not null,
  referenced_source_storage_path text,
  status text not null default 'reserved' check (
    status in ('reserved','validated','already_imported','ambiguous','failed','released')
  ),
  reservation_token uuid,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists quran_import_attempts_owner_time_idx
  on explorer_private.quran_import_attempts(owner_id, created_at desc);
create index if not exists quran_import_attempts_active_idx
  on explorer_private.quran_import_attempts(owner_id, status, lease_until)
  where status = 'reserved';
create index if not exists quran_import_attempts_source_idx
  on explorer_private.quran_import_attempts(source_storage_path)
  where status = 'reserved';

/* ---------------- shared per-source coordination ---------------- */

create or replace function explorer_private.source_storage_lock_key(p_source_storage_path text)
returns bigint
language sql
immutable
set search_path = pg_catalog
as $$
  select hashtextextended('explorer-quran-source:' || coalesce(p_source_storage_path, ''), 0);
$$;

revoke all on function explorer_private.source_storage_lock_key(text) from public, anon, authenticated;
grant execute on function explorer_private.source_storage_lock_key(text) to service_role;

-- A `quran_corpora.source_storage_path` can only be inserted/updated for a durable `pending` orphan
-- with no claim and no cleanup state. `orphan_candidate` + claim => reject. Same per-source advisory key as cleanup.
-- `024` always `explorer_record_source_orphan` first. `already_imported` no insert. original source never updated by `024`.
create or replace function explorer_private.guard_quran_source_storage()
returns trigger
language plpgsql
set search_path = pg_catalog, explorer_private
as $$
declare
  v_orphan explorer_private.quran_source_orphans%rowtype;
begin
  -- Corpus identity/reference immutability: owner/SHA/source path never move on
  -- UPDATE, and a validated/retired corpus cannot move back to another status.
  -- `finalize_quran_corpus` only transitions draft -> validated with the same
  -- owner/SHA/path, and updates validation_report/validated_at otherwise.
  if tg_op = 'UPDATE' then
    if new.owner_id is distinct from old.owner_id
       or new.source_sha256 is distinct from old.source_sha256
       or new.source_storage_path is distinct from old.source_storage_path then
      raise exception 'quran_corpus_immutable';
    end if;
    if old.status in ('validated','retired') and new.status is distinct from old.status then
      raise exception 'quran_corpus_immutable';
    end if;
  end if;

  if new.source_storage_path is null then
    return new;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(explorer_private.source_storage_lock_key(new.source_storage_path));

  if new.source_storage_path !~ ('^' || new.owner_id::text || '/' || new.source_sha256 || '/[0-9a-f-]+[.]html$') then
    raise exception 'invalid_source_storage_path';
  end if;

  select * into v_orphan
  from explorer_private.quran_source_orphans
  where source_storage_path = new.source_storage_path
  for update;

  if not found then
    raise exception 'source_orphan_not_registered';
  end if;
  if v_orphan.owner_id <> new.owner_id
     or v_orphan.source_sha256 <> new.source_sha256
     or v_orphan.bucket <> 'explorer-quran-source' then
    raise exception 'source_orphan_mismatch';
  end if;
  if v_orphan.status <> 'pending' then
    raise exception 'source_orphan_not_accepting_reference';
  end if;
  if v_orphan.claim_token is not null then
    raise exception 'source_orphan_claim_active';
  end if;

  return new;
end;
$$;

drop trigger if exists quran_source_storage_guard on explorer_private.quran_corpora;
create trigger quran_source_storage_guard
before insert or update of source_storage_path, owner_id, source_sha256, status on explorer_private.quran_corpora
for each row execute function explorer_private.guard_quran_source_storage();

-- `quran_corpora.source_storage_path` unique `not null`? `023` nullable; `024` always sets; partial unique protects references.
create unique index if not exists quran_corpora_source_storage_path_key
  on explorer_private.quran_corpora(source_storage_path)
  where source_storage_path is not null;

/* ---------------- `explorer_record_source_orphan` ---------------- */

create or replace function public.explorer_record_source_orphan(
  p_owner_id uuid,
  p_bucket text,
  p_source_storage_path text,
  p_source_sha256 text,
  p_source_bytes bigint,
  p_status text,
  p_reason text,
  p_not_before timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, explorer_private
as $$
declare
  v_status text;
  v_existing explorer_private.quran_source_orphans%rowtype;
  v_referenced boolean;
begin
  if p_owner_id is null or coalesce(btrim(p_source_storage_path), '') = ''
     or p_source_sha256 !~ '^[0-9a-f]{64}$'
     or coalesce(p_source_bytes, 0) <= 0
     or p_bucket <> 'explorer-quran-source'
     or p_source_storage_path !~ ('^' || p_owner_id::text || '/[0-9a-f]{64}/[0-9a-f-]+[.]html$')
     or p_source_storage_path !~ ('^' || p_owner_id::text || '/' || p_source_sha256 || '/[0-9a-f-]+[.]html$') then
    raise exception 'invalid_orphan_metadata';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(explorer_private.source_storage_lock_key(p_source_storage_path));

  select * into v_existing
  from explorer_private.quran_source_orphans
  where source_storage_path = p_source_storage_path
  for update;

  v_referenced := exists (
    select 1 from explorer_private.quran_corpora
    where source_storage_path = p_source_storage_path
  );

  -- Never rewind a claim, a referenced source, a `delete_failed`, or a `deleted` orphan.
  if found then
    if v_existing.claim_token is not null then
      raise exception 'orphan_claim_active';
    end if;
    if v_existing.status in ('referenced','delete_failed','deleted','conflict') or v_referenced then
      return jsonb_build_object('ok', true, 'status', v_existing.status, 'unchanged', true);
    end if;
    -- only `pending` + no claim may be re-registered; preserve safety `not_before`.
    update explorer_private.quran_source_orphans
    set not_before = greatest(not_before, coalesce(p_not_before, now())),
        reason = left(coalesce(p_reason, reason, ''), 200),
        updated_at = now()
    where source_storage_path = p_source_storage_path
      and claim_token is null
      and status = 'pending';
    return jsonb_build_object('ok', true, 'status', 'pending');
  end if;

  v_status := 'pending'; -- caller `orphan_candidate` normalized by `explorer_mark...`; new orphan starts `pending`.
  insert into explorer_private.quran_source_orphans (
    owner_id, bucket, source_storage_path, source_sha256, source_bytes,
    status, reason, not_before, updated_at
  ) values (
    p_owner_id, p_bucket, p_source_storage_path, p_source_sha256, p_source_bytes,
    v_status, left(coalesce(p_reason, ''), 200), coalesce(p_not_before, now()), now()
  );

  return jsonb_build_object('ok', true, 'status', v_status);
end;
$$;

/* ---------------- `explorer_mark_source_orphan_status`; no claim bypass; no `deleted`; no `delete_failed` ---------------- */

create or replace function public.explorer_mark_source_orphan_status(
  p_source_storage_path text,
  p_status text,
  p_reason text,
  p_not_before timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, explorer_private
as $$
declare
  v_referenced boolean;
  v_found boolean := false;
  v_status text;
  v_existing_status text;
  v_claim_token uuid;
begin
  if coalesce(btrim(p_source_storage_path), '') = '' then
    raise exception 'invalid_orphan_path';
  end if;
  if p_status not in ('pending','orphan_candidate','referenced','conflict') then
    raise exception 'invalid_orphan_status'; -- `delete_failed` and `deleted` only via claimed worker/finalize
  end if;

  perform pg_catalog.pg_advisory_xact_lock(explorer_private.source_storage_lock_key(p_source_storage_path));

  select status, claim_token into v_existing_status, v_claim_token
  from explorer_private.quran_source_orphans
  where source_storage_path = p_source_storage_path
  for update;
  v_found := found;

  if not v_found then
    raise exception 'orphan_not_found';
  end if;
  if v_existing_status = 'deleted' then
    return jsonb_build_object(
      'ok', true,
      'found', true,
      'referenced', exists (
        select 1 from explorer_private.quran_corpora
        where source_storage_path = p_source_storage_path
      ),
      'can_delete', false,
      'status', 'deleted',
      'unchanged', true
    );
  end if;
  if v_claim_token is not null then
    raise exception 'orphan_claim_active';
  end if;

  v_referenced := exists (
    select 1 from explorer_private.quran_corpora
    where source_storage_path = p_source_storage_path
  );

  update explorer_private.quran_source_orphans
  set status = case
        when v_referenced then 'referenced'
        when p_status = 'referenced' and not v_referenced then 'conflict'
        when p_status = 'orphan_candidate' and v_referenced then 'referenced'
        else p_status
      end,
      reason = left(coalesce(p_reason, reason, ''), 200),
      not_before = case
        when v_referenced then now()
        else greatest(not_before, coalesce(p_not_before, not_before))
      end,
      updated_at = now()
  where source_storage_path = p_source_storage_path
    and claim_token is null
    and status <> 'deleted'
  returning status into v_status;

  return jsonb_build_object(
    'ok', true,
    'found', v_found,
    'referenced', v_referenced,
    'can_delete', false,
    'status', coalesce(v_status, case when v_referenced then 'referenced' else 'unknown' end)
  );
end;
$$;

/* ---------------- `explorer_reconcile_source_orphan`; claim + not_before + in-flight + no reference ---------------- */

create or replace function public.explorer_reconcile_source_orphan(
  p_source_storage_path text,
  p_claim_token uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, explorer_private
as $$
declare
  v_row explorer_private.quran_source_orphans%rowtype;
begin
  if coalesce(btrim(p_source_storage_path), '') = '' or p_claim_token is null then
    raise exception 'invalid_orphan_claim';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(explorer_private.source_storage_lock_key(p_source_storage_path));

  select * into v_row
  from explorer_private.quran_source_orphans
  where source_storage_path = p_source_storage_path
  for update;

  if not found then return jsonb_build_object('ok', false, 'status', 'orphan_not_found', 'can_delete', false); end if;

  -- no finalize/delete without valid claim; expired old worker cannot authorize deletion
  if v_row.claim_token is distinct from p_claim_token
     or v_row.lease_until is null
     or v_row.lease_until <= now() then
    return jsonb_build_object('ok', false, 'status', 'claim_mismatch', 'can_delete', false);
  end if;

  if exists (select 1 from explorer_private.quran_corpora where source_storage_path = p_source_storage_path) then
    update explorer_private.quran_source_orphans
    set status = 'referenced',
        reason = 'referenced_by_quran_corpora',
        claim_token = null,
        claimed_at = null,
        lease_until = null,
        storage_verified_at = null,
        storage_verified_method = null,
        updated_at = now()
    where source_storage_path = p_source_storage_path;
    return jsonb_build_object('ok', true, 'can_delete', false, 'status', 'referenced');
  end if;

  if v_row.status not in ('pending','orphan_candidate','delete_failed') then
    return jsonb_build_object('ok', true, 'can_delete', false, 'status', v_row.status);
  end if;

  if v_row.not_before > now() then
    return jsonb_build_object('ok', true, 'can_delete', false, 'status', 'waiting', 'not_before', v_row.not_before);
  end if;

  -- in-flight import reservation; RPC may still commit. `quran_import_attempts` `source_storage_path`.
  if exists (
    select 1 from explorer_private.quran_import_attempts
    where source_storage_path = p_source_storage_path and status = 'reserved' and lease_until > now()
  ) then
    return jsonb_build_object('ok', true, 'can_delete', false, 'status', 'in_flight');
  end if;

  -- NOT `not_before`, NOT `claim`, NOT `in_flight`, NOT `quran_corpora` reference. actual Storage DELETE next.
  return jsonb_build_object(
    'ok', true,
    'can_delete', true,
    'status', v_row.status,
    'claimed_at', v_row.claimed_at,
    'lease_until', v_row.lease_until,
    'not_before', v_row.not_before
  );
end;
$$;

/* ---------------- `explorer_claim_source_orphan`; advisory lock + `for update skip locked` + lease recovery ---------------- */

create or replace function public.explorer_claim_source_orphan(p_limit integer default 50)
returns setof explorer_private.quran_source_orphans
language plpgsql
security definer
set search_path = pg_catalog, explorer_private
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 500));
  v_claimed integer := 0;
  v_tried integer := 0;
  v_candidate_id uuid;
  v_candidate_path text;
  v_row explorer_private.quran_source_orphans%rowtype;
  v_updated explorer_private.quran_source_orphans%rowtype;
begin
  -- Acquire the shared per-source advisory lock BEFORE row locks (same order as
  -- the corpus guard/reconcile/finalize paths), then recheck every predicate
  -- under advisory + row lock. This closes the claim/import race without
  -- introducing advisory->row vs row->advisory deadlocks.
  while v_claimed < v_limit and v_tried < v_limit * 20 + 100 loop
    v_tried := v_tried + 1;

    select o.id, o.source_storage_path
      into v_candidate_id, v_candidate_path
    from explorer_private.quran_source_orphans o
    where o.status in ('pending','orphan_candidate','delete_failed')
      and o.not_before <= clock_timestamp()
      and (o.lease_until is null or o.lease_until <= clock_timestamp())
      and not exists (
        select 1 from explorer_private.quran_corpora c
        where c.source_storage_path = o.source_storage_path
      )
      and not exists (
        select 1 from explorer_private.quran_import_attempts a
        where a.source_storage_path = o.source_storage_path
          and a.status = 'reserved'
          and a.lease_until > clock_timestamp()
      )
    order by o.not_before, o.created_at
    limit 1;

    if not found then
      exit;
    end if;

    perform pg_catalog.pg_advisory_xact_lock(explorer_private.source_storage_lock_key(v_candidate_path));

    select * into v_row
    from explorer_private.quran_source_orphans o
    where o.id = v_candidate_id
    for update skip locked;

    if not found then
      continue;
    end if;

    if v_row.status not in ('pending','orphan_candidate','delete_failed')
       or v_row.not_before > clock_timestamp()
       or (v_row.lease_until is not null and v_row.lease_until > clock_timestamp())
       or exists (
         select 1 from explorer_private.quran_corpora c
         where c.source_storage_path = v_row.source_storage_path
       )
       or exists (
         select 1 from explorer_private.quran_import_attempts a
         where a.source_storage_path = v_row.source_storage_path
           and a.status = 'reserved'
           and a.lease_until > clock_timestamp()
       ) then
      continue;
    end if;

    update explorer_private.quran_source_orphans
    set claim_token = gen_random_uuid(),
        claimed_at = clock_timestamp(),
        storage_verified_at = null,
        storage_verified_method = null,
        lease_until = clock_timestamp() + interval '5 minutes',
        attempts = attempts + 1,
        updated_at = clock_timestamp()
    where id = v_row.id
      and (lease_until is null or lease_until <= clock_timestamp())
    returning * into v_updated;

    if found then
      v_claimed := v_claimed + 1;
      return next v_updated;
    end if;
  end loop;
end;
$$;

/* ---------------- `explorer_finalize_source_orphan`; fencing + Storage-verification proof ---------------- */

create or replace function public.explorer_finalize_source_orphan(
  p_id uuid,
  p_claim_token uuid,
  p_status text,
  p_reason text,
  p_retry_after interval default interval '5 minutes',
  p_storage_verified boolean default false,
  p_storage_verified_at timestamptz default null,
  p_storage_verified_method text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, explorer_private
as $$
declare
  v_id uuid;
  v_path text;
  v_row explorer_private.quran_source_orphans%rowtype;
  v_referenced boolean;
  v_in_flight boolean;
  v_final_status text;
  v_retry interval;
begin
  if p_id is null or p_claim_token is null
     or p_status not in ('deleted','delete_failed','pending','orphan_candidate','conflict','referenced') then
    raise exception 'invalid_finalize';
  end if;

  -- `deleted` requires independent Storage absence evidence recorded by the
  -- separate worker AFTER its claim. A DELETE response (including 404) or a
  -- bare boolean assertion without method/timestamp is not sufficient here.
  if p_status = 'deleted'
     and (coalesce(p_storage_verified, false) = false
          or p_storage_verified_at is null
          or p_storage_verified_method not in ('head_404','list_absent','info_404')) then
    raise exception 'storage_not_verified';
  end if;

  v_retry := least(
    greatest(coalesce(p_retry_after, interval '5 minutes'), interval '30 seconds'),
    interval '1 day'
  );

  select source_storage_path into v_path
  from explorer_private.quran_source_orphans
  where id = p_id;
  if v_path is null then return jsonb_build_object('ok', false, 'status', 'orphan_not_found'); end if;

  perform pg_catalog.pg_advisory_xact_lock(explorer_private.source_storage_lock_key(v_path));

  select * into v_row
  from explorer_private.quran_source_orphans
  where id = p_id
  for update;

  if not found then return jsonb_build_object('ok', false, 'status', 'orphan_not_found'); end if;

  -- Terminal idempotency: a repeat finalize cannot rewrite a deleted row.
  if v_row.status = 'deleted' then
    return jsonb_build_object('ok', true, 'status', 'deleted', 'unchanged', true);
  end if;

  -- Fencing: only the current claim holder with an unexpired lease may finalize.
  if v_row.claim_token is distinct from p_claim_token
     or v_row.lease_until is null
     or v_row.lease_until <= now() then
    return jsonb_build_object('ok', false, 'status', 'claim_mismatch');
  end if;

  if p_status = 'deleted'
     and (v_row.claimed_at is null
          or p_storage_verified_at < v_row.claimed_at - interval '1 minute'
          or p_storage_verified_at > now() + interval '5 minutes') then
    raise exception 'storage_verification_stale';
  end if;

  v_referenced := exists (
    select 1 from explorer_private.quran_corpora c
    where c.source_storage_path = v_row.source_storage_path
  );
  v_in_flight := exists (
    select 1 from explorer_private.quran_import_attempts a
    where a.source_storage_path = v_row.source_storage_path
      and a.status = 'reserved'
      and a.lease_until > now()
  );

  v_final_status := case
    when v_referenced then 'referenced'
    when p_status = 'deleted' and (v_in_flight or v_row.not_before > now()) then 'delete_failed'
    when p_status = 'referenced' then 'conflict' -- never claim referenced without a corpus row
    else p_status
  end;

  update explorer_private.quran_source_orphans
  set status = v_final_status,
      reason = left(coalesce(p_reason, reason, ''), 200),
      not_before = case
        when v_final_status in ('delete_failed','pending','orphan_candidate') then now() + v_retry
        else now()
      end,
      claim_token = null,
      claimed_at = null,
      lease_until = null,
      storage_verified_at = case when v_final_status = 'deleted' then p_storage_verified_at else null end,
      storage_verified_method = case when v_final_status = 'deleted' then p_storage_verified_method else null end,
      updated_at = now()
  where id = p_id
    and claim_token = p_claim_token
    and status <> 'deleted'
    and lease_until is not null
    and lease_until > now()
  returning id into v_id;

  return jsonb_build_object(
    'ok', v_id is not null,
    'status', case when v_id is null then 'claim_mismatch' else v_final_status end
  );
end;
$$;

/* ---------------- durable per-user rate limiting ---------------- */

create or replace function public.explorer_reserve_quran_import(
  p_owner_id uuid,
  p_source_sha256 text,
  p_request_bytes bigint,
  p_source_storage_path text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, explorer_private
as $$
declare
  v_attempt_id uuid;
  v_reservation_token uuid;
  v_attempts_last_hour integer;
  v_success_last_day integer;
  v_active integer;
  v_storage_bytes bigint;
  v_additional_bytes bigint;
  v_limit_attempts_per_hour integer := 30;      -- suggested initial value
  v_limit_success_per_day integer := 20;        -- suggested initial value
  v_limit_storage_bytes bigint := 536870912;    -- 512 MiB suggested initial value
  v_limit_concurrent integer := 1;              -- one import per user at a time
  v_reservation_lease interval := interval '10 minutes';
begin
  if p_owner_id is null
     or p_source_sha256 !~ '^[0-9a-f]{64}$'
     or coalesce(p_request_bytes, 0) <= 0
     or coalesce(btrim(p_source_storage_path), '') = ''
     or p_source_storage_path !~ ('^' || p_owner_id::text || '/[0-9a-f]{64}/[0-9a-f-]+[.]html$')
     or p_source_storage_path !~ ('^' || p_owner_id::text || '/' || p_source_sha256 || '/[0-9a-f-]+[.]html$') then
    raise exception 'invalid_rate_limit_metadata';
  end if;

  -- serialized per-user critical section; no Edge-worker memory reliance.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('explorer-quran-import:' || p_owner_id::text, 0));

  -- no `reserved` forever; stale `reserved` is released before counting. `fail-closed`.
  update explorer_private.quran_import_attempts
  set status = 'released',
      finished_at = now()
  where owner_id = p_owner_id
    and status = 'reserved'
    and (lease_until is null or lease_until <= now());

  select count(*) into v_attempts_last_hour
  from explorer_private.quran_import_attempts
  where owner_id = p_owner_id
    and created_at >= now() - interval '1 hour'
    and status <> 'released';

  select count(*) into v_success_last_day
  from explorer_private.quran_import_attempts
  where owner_id = p_owner_id
    and created_at >= now() - interval '1 day'
    and status = 'validated';

  select count(*) into v_active
  from explorer_private.quran_import_attempts
  where owner_id = p_owner_id
    and status = 'reserved'
    and lease_until > now();

  select coalesce(sum(source_bytes), 0) into v_storage_bytes
  from explorer_private.quran_corpora
  where owner_id = p_owner_id
    and status = 'validated';

  if v_attempts_last_hour >= v_limit_attempts_per_hour then
    return jsonb_build_object('ok', false, 'status', 'rate_limited', 'retry_after_seconds', 3600);
  end if;
  if v_success_last_day >= v_limit_success_per_day then
    return jsonb_build_object('ok', false, 'status', 'rate_limited', 'retry_after_seconds', 86400);
  end if;
  if v_active >= v_limit_concurrent then
    return jsonb_build_object('ok', false, 'status', 'rate_limited', 'retry_after_seconds', 60);
  end if;

  v_additional_bytes := case when exists (
    select 1 from explorer_private.quran_corpora
    where owner_id = p_owner_id and source_sha256 = p_source_sha256 and status = 'validated'
  ) then 0 else p_request_bytes end;

  if v_storage_bytes + v_additional_bytes > v_limit_storage_bytes then
    return jsonb_build_object('ok', false, 'status', 'storage_quota_exceeded', 'retry_after_seconds', null);
  end if;

  v_reservation_token := gen_random_uuid();
  insert into explorer_private.quran_import_attempts (
    owner_id, source_sha256, request_bytes, source_storage_path, status, reservation_token, lease_until
  ) values (
    p_owner_id, p_source_sha256, p_request_bytes, p_source_storage_path, 'reserved',
    v_reservation_token, now() + v_reservation_lease
  ) returning id into v_attempt_id;

  return jsonb_build_object(
    'ok', true, 'attempt_id', v_attempt_id, 'reservation_token', v_reservation_token, 'status', 'reserved',
    'lease_until', now() + v_reservation_lease
  );
end;
$$;

create or replace function public.explorer_finish_quran_import(
  p_attempt_id uuid,
  p_owner_id uuid,
  p_reservation_token uuid,
  p_status text,
  p_referenced_source_storage_path text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, explorer_private
as $$
declare
  v_id uuid;
  v_attempt explorer_private.quran_import_attempts%rowtype;
begin
  if p_attempt_id is null or p_owner_id is null or p_reservation_token is null then
    raise exception 'invalid_attempt';
  end if;
  if p_status not in ('validated','already_imported','ambiguous','failed','released') then
    raise exception 'invalid_attempt_status';
  end if;

  select * into v_attempt
  from explorer_private.quran_import_attempts
  where id = p_attempt_id
  for update;

  if not found then return jsonb_build_object('ok', false, 'status', 'attempt_not_found'); end if;
  -- ownership + reservation token; cannot finish another user's attempt; no `p_owner_id` arbitrary.
  if v_attempt.owner_id <> p_owner_id then
    raise exception 'attempt_owner_mismatch';
  end if;
  if v_attempt.status <> 'reserved' or v_attempt.reservation_token is distinct from p_reservation_token then
    raise exception 'attempt_not_reserved';
  end if;
  -- stale worker cannot count successful import. `explorer_reserve` may already have released it.
  if v_attempt.lease_until is null or v_attempt.lease_until <= now() then
    raise exception 'attempt_lease_expired';
  end if;

  if p_status = 'validated' then
    -- `024` `quran_corpora` + `025` `quran_source_storage_guard`; `source_storage_path=path`; no `not_before` no.
    if p_referenced_source_storage_path is null
       or p_referenced_source_storage_path !~ ('^' || p_owner_id::text || '/[0-9a-f]{64}/[0-9a-f-]+[.]html$')
       or p_referenced_source_storage_path !~ ('^' || p_owner_id::text || '/' || v_attempt.source_sha256 || '/[0-9a-f-]+[.]html$') then
      raise exception 'invalid_referenced_source';
    end if;
    if not exists (
      select 1 from explorer_private.quran_corpora
      where owner_id = p_owner_id
        and source_sha256 = v_attempt.source_sha256
        and source_storage_path = p_referenced_source_storage_path
        and status = 'validated'
    ) then
      raise exception 'successful_import_not_verified';
    end if;
  else
    p_referenced_source_storage_path := null;
  end if;

  update explorer_private.quran_import_attempts
  set status = p_status,
      referenced_source_storage_path = p_referenced_source_storage_path,
      finished_at = now()
  where id = p_attempt_id
    and owner_id = p_owner_id
    and reservation_token = p_reservation_token
    and status = 'reserved'
  returning id into v_id;

  return jsonb_build_object('ok', v_id is not null);
end;
$$;

/* ---------------- RLS + restricted execution; no `anon`/`authenticated` ---------------- */

alter table explorer_private.quran_source_orphans enable row level security;
alter table explorer_private.quran_import_attempts enable row level security;

revoke all on explorer_private.quran_source_orphans from public, anon, authenticated;
revoke all on explorer_private.quran_import_attempts from public, anon, authenticated;
grant all on explorer_private.quran_source_orphans to service_role;
grant all on explorer_private.quran_import_attempts to service_role;

revoke all on function public.explorer_record_source_orphan(uuid, text, text, text, bigint, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.explorer_mark_source_orphan_status(text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.explorer_reconcile_source_orphan(text, uuid) from public, anon, authenticated;
revoke all on function public.explorer_claim_source_orphan(integer) from public, anon, authenticated;
revoke all on function public.explorer_finalize_source_orphan(uuid, uuid, text, text, interval, boolean, timestamptz, text) from public, anon, authenticated;
revoke all on function public.explorer_reserve_quran_import(uuid, text, bigint, text) from public, anon, authenticated;
revoke all on function public.explorer_finish_quran_import(uuid, uuid, uuid, text, text) from public, anon, authenticated;

grant execute on function public.explorer_record_source_orphan(uuid, text, text, text, bigint, text, text, timestamptz) to service_role;
grant execute on function public.explorer_mark_source_orphan_status(text, text, text, timestamptz) to service_role;
grant execute on function public.explorer_reconcile_source_orphan(text, uuid) to service_role;
grant execute on function public.explorer_claim_source_orphan(integer) to service_role;
grant execute on function public.explorer_finalize_source_orphan(uuid, uuid, text, text, interval, boolean, timestamptz, text) to service_role;
grant execute on function public.explorer_reserve_quran_import(uuid, text, bigint, text) to service_role;
grant execute on function public.explorer_finish_quran_import(uuid, uuid, uuid, text, text) to service_role;

comment on table explorer_private.quran_source_orphans is
  'Durable cleanup queue. `referenced` only when quran_corpora.source_storage_path matches. `not_before` safety. `claim_token`/`lease`. no secrets.';
comment on table explorer_private.quran_import_attempts is
  'Durable per-user rate limiting + concurrency. `reservation_token`, `lease_until`, `owner_id`, no secrets. reserved recovery.';
comment on function public.explorer_claim_source_orphan(integer) is
  'per-source advisory lock before row lock; `for update skip locked`; `not_before`; `lease_until`; `claimed_at`; no `quran_corpora` reference; no in-flight reserved.';
comment on function public.explorer_reconcile_source_orphan(text, uuid) is
  'claim + `not_before` + in-flight + no `quran_corpora.source_storage_path` + shared per-source advisory + `for update`.';
comment on function public.explorer_finalize_source_orphan(uuid, uuid, text, text, interval, boolean, timestamptz, text) is
  'valid `claim_token` + unexpired `lease_until`; `deleted` only with post-claim Storage absence proof (method + timestamp), no reference, no in-flight; old worker cannot finalize.';
comment on function explorer_private.guard_quran_source_storage() is
  '`024` source_storage_path reference requires durable `pending` orphan no claim + shared advisory; blocks orphan_candidate/deleted/etc.';

commit;
