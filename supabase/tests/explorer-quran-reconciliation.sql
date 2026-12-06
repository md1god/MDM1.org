-- PostgreSQL integration tests for Explorer Quran orphan reconciliation.
--
-- Disposable test database only. Prerequisites (local vanilla PostgreSQL):
--   * roles: anon, authenticated, service_role
--   * auth.users(id uuid primary key)
--   * extensions schema with pgcrypto installed
--   * storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
--   * migrations 023 -> 024 -> 025 applied
-- Run with: psql -v ON_ERROR_STOP=1 -f supabase/tests/explorer-quran-reconciliation.sql
-- Every mismatch raises an exception, so a clean exit means every assertion passed.

\set ON_ERROR_STOP on

insert into auth.users (id) values
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222'),
  ('33333333-3333-4333-8333-333333333333')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Fixtures: one claimable orphan, one corpus-referenced orphan, one with an
-- active import reservation, and one still inside its safety delay.
-- ---------------------------------------------------------------------------
insert into explorer_private.quran_source_orphans
  (owner_id, source_storage_path, source_sha256, source_bytes, status, reason, not_before)
values
  ('11111111-1111-4111-8111-111111111111',
   '11111111-1111-4111-8111-111111111111/' || repeat('a', 64) || '/00000000-0000-4000-8000-000000000101.html',
   repeat('a', 64), 100, 'orphan_candidate', 'fixture', now() - interval '1 day'),
  ('11111111-1111-4111-8111-111111111111',
   '11111111-1111-4111-8111-111111111111/' || repeat('b', 64) || '/00000000-0000-4000-8000-000000000102.html',
   repeat('b', 64), 100, 'pending', 'fixture', now() - interval '10 minutes'),
  ('11111111-1111-4111-8111-111111111111',
   '11111111-1111-4111-8111-111111111111/' || repeat('c', 64) || '/00000000-0000-4000-8000-000000000103.html',
   repeat('c', 64), 100, 'orphan_candidate', 'fixture', now() - interval '10 minutes'),
  ('11111111-1111-4111-8111-111111111111',
   '11111111-1111-4111-8111-111111111111/' || repeat('d', 64) || '/00000000-0000-4000-8000-000000000104.html',
   repeat('d', 64), 100, 'orphan_candidate', 'fixture', now() + interval '10 minutes');

insert into explorer_private.quran_import_attempts
  (owner_id, source_sha256, request_bytes, source_storage_path, status, reservation_token, lease_until)
values
  ('11111111-1111-4111-8111-111111111111', repeat('c', 64), 100,
   '11111111-1111-4111-8111-111111111111/' || repeat('c', 64) || '/00000000-0000-4000-8000-000000000103.html',
   'reserved', gen_random_uuid(), now() + interval '10 minutes');

insert into explorer_private.quran_corpora
  (owner_id, source_file_name, source_sha256, source_bytes, source_storage_path, status)
values
  ('11111111-1111-4111-8111-111111111111', 'quran.html', repeat('b', 64), 100,
   '11111111-1111-4111-8111-111111111111/' || repeat('b', 64) || '/00000000-0000-4000-8000-000000000102.html',
   'draft');
update explorer_private.quran_corpora
set status = 'validated'
where source_storage_path =
  '11111111-1111-4111-8111-111111111111/' || repeat('b', 64) || '/00000000-0000-4000-8000-000000000102.html';

-- ---------------------------------------------------------------------------
-- Claim + finalize proof fencing on the claimable orphan.
-- ---------------------------------------------------------------------------
do $$
declare
  v_path text := '11111111-1111-4111-8111-111111111111/' || repeat('a', 64) || '/00000000-0000-4000-8000-000000000101.html';
  v_token uuid;
  v_claimed_at timestamptz;
  v_result jsonb;
  v_msg text;
  v_status text;
begin
  select source_storage_path, claim_token, claimed_at
    into v_path, v_token, v_claimed_at
  from public.explorer_claim_source_orphan(1);

  if not found then raise exception 'assert: first claim returned no row'; end if;
  if v_path is distinct from '11111111-1111-4111-8111-111111111111/' || repeat('a', 64) || '/00000000-0000-4000-8000-000000000101.html' then
    raise exception 'assert: first claim picked %', v_path;
  end if;
  if v_token is null or v_claimed_at is null then raise exception 'assert: claim missing token/claimed_at'; end if;

  -- Second claim in the same state must skip referenced/reserved/waiting/leased rows.
  perform count(*), 0 from public.explorer_claim_source_orphan(10);
  if exists (
    select 1 from public.explorer_claim_source_orphan(10) c
    where c.source_storage_path in (
      '11111111-1111-4111-8111-111111111111/' || repeat('a', 64) || '/00000000-0000-4000-8000-000000000101.html',
      '11111111-1111-4111-8111-111111111111/' || repeat('b', 64) || '/00000000-0000-4000-8000-000000000102.html',
      '11111111-1111-4111-8111-111111111111/' || repeat('c', 64) || '/00000000-0000-4000-8000-000000000103.html',
      '11111111-1111-4111-8111-111111111111/' || repeat('d', 64) || '/00000000-0000-4000-8000-000000000104.html'
    )
  ) then
    raise exception 'assert: referenced/reserved/waiting/leased orphan was claimed';
  end if;

  -- `deleted` without Storage proof is rejected.
  begin
    perform public.explorer_finalize_source_orphan(
      (select id from explorer_private.quran_source_orphans where source_storage_path = v_path),
      v_token, 'deleted', 'test_no_proof');
    raise exception 'assert: deleted without proof was accepted';
  exception when others then
    get stacked diagnostics v_msg = MESSAGE_TEXT;
    if v_msg <> 'storage_not_verified' then raise exception 'assert: expected storage_not_verified, got %', v_msg; end if;
  end;

  -- Proof recorded before this claim is stale and rejected.
  begin
    perform public.explorer_finalize_source_orphan(
      (select id from explorer_private.quran_source_orphans where source_storage_path = v_path),
      v_token, 'deleted', 'test_stale_proof',
      interval '5 minutes', true, v_claimed_at - interval '2 hours', 'head_404');
    raise exception 'assert: stale storage proof was accepted';
  exception when others then
    get stacked diagnostics v_msg = MESSAGE_TEXT;
    if v_msg <> 'storage_verification_stale' then raise exception 'assert: expected storage_verification_stale, got %', v_msg; end if;
  end;

  -- Valid post-claim proof finalizes exactly once with evidence retained.
  select public.explorer_finalize_source_orphan(
    (select id from explorer_private.quran_source_orphans where source_storage_path = v_path),
    v_token, 'deleted', 'test_verified',
    interval '5 minutes', true, now(), 'head_404') into v_result;
  if coalesce((v_result->>'ok')::boolean, false) is not true or v_result->>'status' <> 'deleted' then
    raise exception 'assert: valid deleted finalize failed: %', v_result;
  end if;

  select public.explorer_finalize_source_orphan(
    (select id from explorer_private.quran_source_orphans where source_storage_path = v_path),
    v_token, 'deleted', 'test_verified_again',
    interval '5 minutes', true, now(), 'head_404') into v_result;
  if coalesce((v_result->>'ok')::boolean, false) is not true or v_result->>'status' <> 'deleted' then
    raise exception 'assert: terminal deleted finalize not idempotent: %', v_result;
  end if;

  select status, storage_verified_method, claim_token into v_status, v_msg, v_token
  from explorer_private.quran_source_orphans where source_storage_path = v_path;
  if v_status <> 'deleted' or v_msg <> 'head_404' or v_token is not null then
    raise exception 'assert: deleted row evidence/claim state wrong: %/%/%', v_status, v_msg, v_token;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Lease expiry fencing: an old holder loses, the new holder controls finalize.
-- `referenced` without a corpus row degrades to `conflict`, never a lie.
-- ---------------------------------------------------------------------------
insert into explorer_private.quran_source_orphans
  (owner_id, source_storage_path, source_sha256, source_bytes, status, reason, not_before)
values
  ('11111111-1111-4111-8111-111111111111',
   '11111111-1111-4111-8111-111111111111/' || repeat('e', 64) || '/00000000-0000-4000-8000-000000000105.html',
   repeat('e', 64), 100, 'pending', 'fixture', now() - interval '1 day');

do $$
declare
  v_path text := '11111111-1111-4111-8111-111111111111/' || repeat('e', 64) || '/00000000-0000-4000-8000-000000000105.html';
  v_id uuid;
  v_old_token uuid;
  v_new_token uuid;
  v_seen_path text;
  v_result jsonb;
begin
  select source_storage_path, claim_token into v_seen_path, v_old_token
  from public.explorer_claim_source_orphan(1);
  if not found or v_seen_path <> v_path then raise exception 'assert: expiry fixture not claimed first: %', v_seen_path; end if;

  update explorer_private.quran_source_orphans
  set lease_until = clock_timestamp() - interval '1 minute'
  where source_storage_path = v_path;

  select claim_token into v_new_token from public.explorer_claim_source_orphan(1);
  if not found or v_new_token is null or v_new_token = v_old_token then
    raise exception 'assert: expired lease was not reclaimed with a new token';
  end if;

  select id into v_id from explorer_private.quran_source_orphans where source_storage_path = v_path;

  select public.explorer_finalize_source_orphan(
    v_id, v_old_token, 'deleted', 'old_holder',
    interval '5 minutes', true, now(), 'head_404') into v_result;
  if coalesce((v_result->>'ok')::boolean, false) is true or v_result->>'status' <> 'claim_mismatch' then
    raise exception 'assert: old holder finalized after reclaim: %', v_result;
  end if;

  select public.explorer_finalize_source_orphan(
    v_id, v_new_token, 'delete_failed', 'new_holder_retry',
    interval '5 minutes', false, null, null) into v_result;
  if coalesce((v_result->>'ok')::boolean, false) is not true or v_result->>'status' <> 'delete_failed' then
    raise exception 'assert: new holder delete_failed finalize failed: %', v_result;
  end if;

  update explorer_private.quran_source_orphans
  set claim_token = gen_random_uuid(), claimed_at = now(),
      lease_until = now() + interval '5 minutes', not_before = now() - interval '1 minute'
  where id = v_id
  returning claim_token into v_new_token;

  select public.explorer_finalize_source_orphan(
    v_id, v_new_token, 'referenced', 'no_corpus_row',
    interval '5 minutes', false, null, null) into v_result;
  if v_result->>'status' <> 'conflict' then
    raise exception 'assert: referenced without corpus must be conflict: %', v_result;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Reconcile guards: referenced clears its claim; waiting and in-flight rows
-- can never delete; an in-flight reservation defeats a `deleted` finalize.
-- ---------------------------------------------------------------------------
do $$
declare
  v_ref_path text := '11111111-1111-4111-8111-111111111111/' || repeat('b', 64) || '/00000000-0000-4000-8000-000000000102.html';
  v_wait_path text := '11111111-1111-4111-8111-111111111111/' || repeat('d', 64) || '/00000000-0000-4000-8000-000000000104.html';
  v_res_path text := '11111111-1111-4111-8111-111111111111/' || repeat('c', 64) || '/00000000-0000-4000-8000-000000000103.html';
  v_token uuid;
  v_result jsonb;
  v_status text;
begin
  update explorer_private.quran_source_orphans
  set claim_token = gen_random_uuid(), claimed_at = now(), lease_until = now() + interval '5 minutes'
  where source_storage_path = v_ref_path
  returning claim_token into v_token;
  select public.explorer_reconcile_source_orphan(v_ref_path, v_token) into v_result;
  if coalesce((v_result->>'can_delete')::boolean, false) is true or v_result->>'status' <> 'referenced' then
    raise exception 'assert: referenced reconcile wrong: %', v_result;
  end if;
  select status, claim_token into v_status, v_token from explorer_private.quran_source_orphans where source_storage_path = v_ref_path;
  if v_status <> 'referenced' or v_token is not null then
    raise exception 'assert: referenced reconcile did not clear claim: %/%', v_status, v_token;
  end if;

  update explorer_private.quran_source_orphans
  set claim_token = gen_random_uuid(), claimed_at = now(), lease_until = now() + interval '5 minutes'
  where source_storage_path = v_wait_path
  returning claim_token into v_token;
  select public.explorer_reconcile_source_orphan(v_wait_path, v_token) into v_result;
  if coalesce((v_result->>'can_delete')::boolean, false) is true or v_result->>'status' <> 'waiting' then
    raise exception 'assert: waiting reconcile wrong: %', v_result;
  end if;

  update explorer_private.quran_source_orphans
  set claim_token = gen_random_uuid(), claimed_at = now(), lease_until = now() + interval '5 minutes',
      not_before = now() - interval '1 minute'
  where source_storage_path = v_res_path
  returning claim_token into v_token;
  select public.explorer_reconcile_source_orphan(v_res_path, v_token) into v_result;
  if coalesce((v_result->>'can_delete')::boolean, false) is true or v_result->>'status' <> 'in_flight' then
    raise exception 'assert: in-flight reconcile wrong: %', v_result;
  end if;

  select public.explorer_finalize_source_orphan(
    (select id from explorer_private.quran_source_orphans where source_storage_path = v_res_path),
    v_token, 'deleted', 'proof_but_in_flight',
    interval '5 minutes', true, now(), 'head_404') into v_result;
  if v_result->>'status' <> 'delete_failed' then
    raise exception 'assert: in-flight deleted finalize must degrade to delete_failed: %', v_result;
  end if;
  select storage_verified_method into v_status from explorer_private.quran_source_orphans where source_storage_path = v_res_path;
  if v_status is not null then raise exception 'assert: degraded finalize retained storage proof'; end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Corpus immutability: validated identity/reference/status cannot move, and
-- even draft identity/reference cannot be repointed after insert.
-- ---------------------------------------------------------------------------
insert into explorer_private.quran_source_orphans
  (owner_id, source_storage_path, source_sha256, source_bytes, status, reason, not_before)
values
  ('22222222-2222-4222-8222-222222222222',
   '22222222-2222-4222-8222-222222222222/' || repeat('a', 64) || '/00000000-0000-4000-8000-000000000108.html',
   repeat('a', 64), 100, 'pending', 'fixture', now() + interval '1 day');

insert into explorer_private.quran_corpora
  (owner_id, source_file_name, source_sha256, source_bytes, source_storage_path, status)
values
  ('22222222-2222-4222-8222-222222222222', 'quran.html', repeat('a', 64), 100,
   '22222222-2222-4222-8222-222222222222/' || repeat('a', 64) || '/00000000-0000-4000-8000-000000000108.html',
   'draft');

do $$
declare
  v_ref_path text := '11111111-1111-4111-8111-111111111111/' || repeat('b', 64) || '/00000000-0000-4000-8000-000000000102.html';
  v_draft_path text := '22222222-2222-4222-8222-222222222222/' || repeat('a', 64) || '/00000000-0000-4000-8000-000000000108.html';
  v_msg text;
begin
  begin
    update explorer_private.quran_corpora set owner_id = '22222222-2222-4222-8222-222222222222' where source_storage_path = v_ref_path;
    raise exception 'assert: validated owner change accepted';
  exception when others then
    get stacked diagnostics v_msg = MESSAGE_TEXT;
    if v_msg <> 'quran_corpus_immutable' then raise exception 'assert: owner change error %', v_msg; end if;
  end;

  begin
    update explorer_private.quran_corpora set source_sha256 = repeat('9', 64) where source_storage_path = v_ref_path;
    raise exception 'assert: validated sha change accepted';
  exception when others then
    get stacked diagnostics v_msg = MESSAGE_TEXT;
    if v_msg <> 'quran_corpus_immutable' then raise exception 'assert: sha change error %', v_msg; end if;
  end;

  begin
    update explorer_private.quran_corpora
    set source_storage_path = '11111111-1111-4111-8111-111111111111/' || repeat('b', 64) || '/00000000-0000-4000-8000-000000000999.html'
    where source_storage_path = v_ref_path;
    raise exception 'assert: validated path change accepted';
  exception when others then
    get stacked diagnostics v_msg = MESSAGE_TEXT;
    if v_msg <> 'quran_corpus_immutable' then raise exception 'assert: path change error %', v_msg; end if;
  end;

  begin
    update explorer_private.quran_corpora set status = 'draft' where source_storage_path = v_ref_path;
    raise exception 'assert: validated->draft accepted';
  exception when others then
    get stacked diagnostics v_msg = MESSAGE_TEXT;
    if v_msg <> 'quran_corpus_immutable' then raise exception 'assert: status change error %', v_msg; end if;
  end;

  begin
    update explorer_private.quran_corpora
    set source_storage_path = '22222222-2222-4222-8222-222222222222/' || repeat('a', 64) || '/00000000-0000-4000-8000-000000000109.html'
    where source_storage_path = v_draft_path;
    raise exception 'assert: draft path repoint accepted';
  exception when others then
    get stacked diagnostics v_msg = MESSAGE_TEXT;
    if v_msg <> 'quran_corpus_immutable' then raise exception 'assert: draft repoint error %', v_msg; end if;
  end;
end
$$;

update explorer_private.quran_corpora
set status = 'validated'
where source_storage_path =
  '22222222-2222-4222-8222-222222222222/' || repeat('a', 64) || '/00000000-0000-4000-8000-000000000108.html';

-- ---------------------------------------------------------------------------
-- Reservation fencing: one active import per user, token/lease/TTL checks,
-- stale release, and validated finish requires a real corpus row.
-- ---------------------------------------------------------------------------
do $$
declare
  v_owner uuid := '22222222-2222-4222-8222-222222222222';
  v_draft_path text := '22222222-2222-4222-8222-222222222222/' || repeat('a', 64) || '/00000000-0000-4000-8000-000000000108.html';
  v_result jsonb;
  v_attempt uuid;
  v_token uuid;
  v_attempt2 uuid;
  v_attempt3 uuid;
  v_status text;
  v_msg text;
begin
  select public.explorer_reserve_quran_import(
    v_owner, repeat('b', 64), 100,
    '22222222-2222-4222-8222-222222222222/' || repeat('b', 64) || '/00000000-0000-4000-8000-000000000201.html') into v_result;
  if coalesce((v_result->>'ok')::boolean, false) is not true then raise exception 'assert: first reserve failed: %', v_result; end if;
  v_attempt := (v_result->>'attempt_id')::uuid;
  v_token := (v_result->>'reservation_token')::uuid;

  select public.explorer_reserve_quran_import(
    v_owner, repeat('c', 64), 100,
    '22222222-2222-4222-8222-222222222222/' || repeat('c', 64) || '/00000000-0000-4000-8000-000000000202.html') into v_result;
  if v_result->>'status' <> 'rate_limited' then raise exception 'assert: concurrent reserve not rate limited: %', v_result; end if;

  begin
    perform public.explorer_finish_quran_import(v_attempt, v_owner, gen_random_uuid(), 'failed', null);
    raise exception 'assert: wrong reservation token accepted';
  exception when others then
    get stacked diagnostics v_msg = MESSAGE_TEXT;
    if v_msg <> 'attempt_not_reserved' then raise exception 'assert: wrong token error %', v_msg; end if;
  end;

  begin
    -- Referenced path whose SHA segment is not this attempt's SHA: rejected
    -- by shape validation before any corpus lookup.
    perform public.explorer_finish_quran_import(v_attempt, v_owner, v_token, 'validated', v_draft_path);
    raise exception 'assert: validated finish with mismatched referenced path accepted';
  exception when others then
    get stacked diagnostics v_msg = MESSAGE_TEXT;
    if v_msg <> 'invalid_referenced_source' then raise exception 'assert: finish validation error %', v_msg; end if;
  end;

  begin
    -- Correctly shaped referenced path with no validated corpus row behind it.
    perform public.explorer_finish_quran_import(
      v_attempt, v_owner, v_token, 'validated',
      '22222222-2222-4222-8222-222222222222/' || repeat('b', 64) || '/00000000-0000-4000-8000-000000000299.html');
    raise exception 'assert: validated finish without matching corpus accepted';
  exception when others then
    get stacked diagnostics v_msg = MESSAGE_TEXT;
    if v_msg <> 'successful_import_not_verified' then raise exception 'assert: finish validation error %', v_msg; end if;
  end;

  select public.explorer_finish_quran_import(v_attempt, v_owner, v_token, 'failed', null) into v_result;
  if coalesce((v_result->>'ok')::boolean, false) is not true then raise exception 'assert: finish failed failed: %', v_result; end if;

  select public.explorer_reserve_quran_import(
    v_owner, repeat('c', 64), 100,
    '22222222-2222-4222-8222-222222222222/' || repeat('c', 64) || '/00000000-0000-4000-8000-000000000202.html') into v_result;
  v_attempt2 := (v_result->>'attempt_id')::uuid;
  if v_attempt2 is null then raise exception 'assert: reserve after finish failed: %', v_result; end if;

  update explorer_private.quran_import_attempts
  set lease_until = now() - interval '1 minute'
  where id = v_attempt2;

  select public.explorer_reserve_quran_import(
    v_owner, repeat('d', 64), 100,
    '22222222-2222-4222-8222-222222222222/' || repeat('d', 64) || '/00000000-0000-4000-8000-000000000203.html') into v_result;
  v_attempt3 := (v_result->>'attempt_id')::uuid;
  if v_attempt3 is null then raise exception 'assert: stale reservation was not released: %', v_result; end if;

  select status into v_status from explorer_private.quran_import_attempts where id = v_attempt2;
  if v_status <> 'released' then raise exception 'assert: stale attempt status %', v_status; end if;

  select public.explorer_finish_quran_import(
    v_attempt3, v_owner, (v_result->>'reservation_token')::uuid, 'failed', null) into v_result;
  if coalesce((v_result->>'ok')::boolean, false) is not true then raise exception 'assert: third finish failed: %', v_result; end if;
end
$$;

-- Validated finish succeeds only with a real validated corpus reference.
insert into explorer_private.quran_source_orphans
  (owner_id, source_storage_path, source_sha256, source_bytes, status, reason, not_before)
values
  ('33333333-3333-4333-8333-333333333333',
   '33333333-3333-4333-8333-333333333333/' || repeat('f', 64) || '/00000000-0000-4000-8000-000000000204.html',
   repeat('f', 64), 100, 'pending', 'fixture', now() + interval '1 day');

insert into explorer_private.quran_corpora
  (owner_id, source_file_name, source_sha256, source_bytes, source_storage_path, status)
values
  ('33333333-3333-4333-8333-333333333333', 'quran.html', repeat('f', 64), 100,
   '33333333-3333-4333-8333-333333333333/' || repeat('f', 64) || '/00000000-0000-4000-8000-000000000204.html',
   'draft');
update explorer_private.quran_corpora
set status = 'validated'
where source_storage_path =
  '33333333-3333-4333-8333-333333333333/' || repeat('f', 64) || '/00000000-0000-4000-8000-000000000204.html';

do $$
declare
  v_owner uuid := '33333333-3333-4333-8333-333333333333';
  v_path text := '33333333-3333-4333-8333-333333333333/' || repeat('f', 64) || '/00000000-0000-4000-8000-000000000204.html';
  v_result jsonb;
  v_attempt uuid;
  v_token uuid;
begin
  select public.explorer_reserve_quran_import(v_owner, repeat('f', 64), 100, v_path) into v_result;
  v_attempt := (v_result->>'attempt_id')::uuid;
  v_token := (v_result->>'reservation_token')::uuid;
  if v_attempt is null then raise exception 'assert: finish-success reserve failed: %', v_result; end if;
  select public.explorer_finish_quran_import(v_attempt, v_owner, v_token, 'validated', v_path) into v_result;
  if coalesce((v_result->>'ok')::boolean, false) is not true then raise exception 'assert: validated finish failed: %', v_result; end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 024 integration: pending orphan -> validated import; duplicate import
-- returns the original corpus and leaves the new path as a deletable orphan
-- candidate while the original reference stays untouched. A corpus insert
-- referencing an orphan_candidate is rejected by the guard.
-- Synthetic ayah text ('x') is structural test data only.
-- ---------------------------------------------------------------------------
do $$
declare
  v_owner uuid := '33333333-3333-4333-8333-333333333333';
  v_sha text := repeat('1', 64);
  v_path text := '33333333-3333-4333-8333-333333333333/' || repeat('1', 64) || '/00000000-0000-4000-8000-000000000301.html';
  v_path2 text := '33333333-3333-4333-8333-333333333333/' || repeat('1', 64) || '/00000000-0000-4000-8000-000000000302.html';
  v_counts integer[] := array[7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];
  v_payload jsonb := '[]'::jsonb;
  v_ayahs jsonb;
  v_i integer;
  v_j integer;
  v_result jsonb;
  v_corpus_id uuid;
  v_seen_path text;
  v_token uuid;
begin
  perform public.explorer_record_source_orphan(
    v_owner, 'explorer-quran-source', v_path, v_sha, 12345, 'pending', 'before_storage_upload',
    now() - interval '1 day');

  for v_i in 1..114 loop
    v_ayahs := '[]'::jsonb;
    for v_j in 1..v_counts[v_i] loop
      v_ayahs := v_ayahs || jsonb_build_object('number', v_j, 'text', 'x');
    end loop;
    v_payload := v_payload || jsonb_build_object(
      'number', v_i,
      'name', 'S' || v_i,
      'ayah_count', v_counts[v_i],
      'basmala_display', v_i not in (1, 9),
      'basmala_text', case when v_i not in (1, 9) then 'b' else null end,
      'ayahs', v_ayahs);
  end loop;

  select public.explorer_import_quran_corpus(v_owner, 'quran.html', v_sha, 12345, v_path, v_payload) into v_result;
  if v_result->>'status' <> 'validated' then raise exception 'assert: 024 import not validated: %', v_result; end if;
  v_corpus_id := (v_result->>'corpus_id')::uuid;

  perform public.explorer_record_source_orphan(
    v_owner, 'explorer-quran-source', v_path2, v_sha, 12345, 'pending', 'before_storage_upload',
    now() - interval '1 day');
  select public.explorer_import_quran_corpus(v_owner, 'quran.html', v_sha, 12345, v_path2, v_payload) into v_result;
  if v_result->>'status' <> 'already_imported' or (v_result->>'corpus_id')::uuid <> v_corpus_id then
    raise exception 'assert: duplicate import wrong result: %', v_result;
  end if;

  select source_storage_path into v_seen_path from explorer_private.quran_corpora where id = v_corpus_id;
  if v_seen_path <> v_path then raise exception 'assert: original path moved to %', v_seen_path; end if;

  select public.explorer_mark_source_orphan_status(v_path2, 'orphan_candidate', 'already_imported', now() - interval '1 day') into v_result;
  if v_result->>'status' <> 'orphan_candidate' then raise exception 'assert: duplicate path not candidate: %', v_result; end if;

  update explorer_private.quran_source_orphans
  set claim_token = gen_random_uuid(), claimed_at = now(), lease_until = now() + interval '5 minutes'
  where source_storage_path = v_path2
  returning claim_token into v_token;
  select public.explorer_reconcile_source_orphan(v_path2, v_token) into v_result;
  if coalesce((v_result->>'can_delete')::boolean, false) is not true then
    raise exception 'assert: duplicate path must be deletable: %', v_result;
  end if;

  select source_storage_path into v_seen_path from explorer_private.quran_corpora where id = v_corpus_id;
  if v_seen_path <> v_path then raise exception 'assert: original path changed after reconcile: %', v_seen_path; end if;
end
$$;

do $$
declare
  v_owner uuid := '33333333-3333-4333-8333-333333333333';
  v_sha text := repeat('2', 64);
  v_path text := '33333333-3333-4333-8333-333333333333/' || repeat('2', 64) || '/00000000-0000-4000-8000-000000000303.html';
  v_result jsonb;
  v_msg text;
begin
  perform public.explorer_record_source_orphan(
    v_owner, 'explorer-quran-source', v_path, v_sha, 100, 'pending', 'before_storage_upload',
    now() - interval '1 day');
  select public.explorer_mark_source_orphan_status(v_path, 'orphan_candidate', 'test', now() - interval '1 day') into v_result;

  begin
    insert into explorer_private.quran_corpora
      (owner_id, source_file_name, source_sha256, source_bytes, source_storage_path, status)
    values (v_owner, 'quran.html', v_sha, 100, v_path, 'draft');
    raise exception 'assert: corpus referencing orphan_candidate accepted';
  exception when others then
    get stacked diagnostics v_msg = MESSAGE_TEXT;
    if v_msg <> 'source_orphan_not_accepting_reference' then
      raise exception 'assert: guard candidate error %', v_msg;
    end if;
  end;
end
$$;

select 'PASS explorer_quran_reconciliation_pg' as result;
