-- Explorer evidence foundation: immutable, versioned Quran corpus and source snapshots.
-- This migration is intentionally schema-only. The owner-supplied corpus is NOT seeded
-- until its source/license/revision is reviewed and a validated import is performed.

begin;

create schema if not exists explorer_private;
revoke all on schema explorer_private from public, anon, authenticated;
grant usage on schema explorer_private to service_role;

create or replace function explorer_private.normalize_arabic_search(p_text text)
returns text
language sql
immutable
strict
parallel safe
set search_path = pg_catalog
as $$
  select translate(
    regexp_replace(p_text, '[ًٌٍَُِّْٰـ]', '', 'g'),
    'أإآٱىئؤ',
    'ااااييو'
  );
$$;

create table if not exists explorer_private.quran_corpora (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  source_file_name text not null,
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  source_bytes bigint not null check (source_bytes > 0),
  surah_count integer not null default 114 check (surah_count = 114),
  ayah_count integer not null default 6236 check (ayah_count = 6236),
  basmala_marker_count integer not null default 112 check (basmala_marker_count = 112),
  script_label text not null default 'unspecified',
  riwayah_label text not null default 'unverified',
  license_status text not null default 'unverified'
    check (license_status in ('unverified','verified','restricted','unknown')),
  status text not null default 'draft'
    check (status in ('draft','validated','retired')),
  validation_report jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  validated_at timestamptz,
  unique (owner_id, source_sha256)
);

create table if not exists explorer_private.quran_surahs (
  corpus_id uuid not null references explorer_private.quran_corpora(id) on delete cascade,
  surah_no smallint not null check (surah_no between 1 and 114),
  surah_name text not null check (length(btrim(surah_name)) > 0),
  expected_ayah_count smallint not null check (expected_ayah_count between 1 and 286),
  basmala_display boolean not null default false,
  basmala_text text,
  primary key (corpus_id, surah_no)
);

create table if not exists explorer_private.quran_verses (
  corpus_id uuid not null,
  surah_no smallint not null,
  ayah_no smallint not null check (ayah_no between 1 and 286),
  text_original text not null check (length(btrim(text_original)) > 0),
  text_search text not null,
  text_sha256 text not null check (text_sha256 ~ '^[0-9a-f]{64}$'),
  primary key (corpus_id, surah_no, ayah_no),
  foreign key (corpus_id, surah_no)
    references explorer_private.quran_surahs(corpus_id, surah_no) on delete cascade
);

create index if not exists quran_verses_search_idx
  on explorer_private.quran_verses using gin (to_tsvector('simple', text_search));

create table if not exists explorer_private.source_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  source_kind text not null check (
    source_kind in ('tafsir','hadith','language','history','academic','web','user_file','opinion')
  ),
  title text not null check (length(btrim(title)) > 0),
  author text,
  editor text,
  publisher text,
  edition text,
  volume text,
  page_or_section text,
  published_year integer,
  source_url text,
  license_label text not null default 'unknown',
  trust_tier smallint not null default 5 check (trust_tier between 1 and 5),
  snapshot_text text,
  snapshot_sha256 text,
  fetched_at timestamptz,
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified','snapshot_verified','bibliography_verified','rejected')),
  created_at timestamptz not null default now(),
  check (snapshot_sha256 is null or snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  check (
    (source_kind <> 'web')
    or (source_url is not null and fetched_at is not null and snapshot_text is not null and snapshot_sha256 is not null)
  ),
  check (
    (snapshot_text is null and snapshot_sha256 is null)
    or (snapshot_text is not null and snapshot_sha256 is not null)
  )
);

create table if not exists explorer_private.source_chunks (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references explorer_private.source_documents(id) on delete cascade,
  chunk_no integer not null check (chunk_no >= 0),
  chunk_text text not null check (length(btrim(chunk_text)) > 0),
  chunk_sha256 text not null check (chunk_sha256 ~ '^[0-9a-f]{64}$'),
  page_or_section text,
  created_at timestamptz not null default now(),
  unique (source_id, chunk_no)
);

create table if not exists explorer_private.source_ayah_links (
  source_chunk_id uuid not null references explorer_private.source_chunks(id) on delete cascade,
  corpus_id uuid not null,
  surah_no smallint not null,
  ayah_no smallint not null,
  link_kind text not null default 'explicit'
    check (link_kind in ('explicit','contextual','inferred')),
  primary key (source_chunk_id, corpus_id, surah_no, ayah_no),
  foreign key (corpus_id, surah_no, ayah_no)
    references explorer_private.quran_verses(corpus_id, surah_no, ayah_no) on delete restrict
);

create index if not exists source_documents_owner_kind_idx
  on explorer_private.source_documents(owner_id, source_kind, trust_tier);
create index if not exists source_chunks_source_idx
  on explorer_private.source_chunks(source_id, chunk_no);

create or replace function explorer_private.derive_source_hashes()
returns trigger
language plpgsql
set search_path = pg_catalog, extensions
as $$
begin
  if tg_table_name = 'source_documents' then
    if new.snapshot_text is null then
      new.snapshot_sha256 := null;
    else
      new.snapshot_sha256 := encode(extensions.digest(convert_to(new.snapshot_text, 'UTF8'), 'sha256'), 'hex');
    end if;
  elsif tg_table_name = 'source_chunks' then
    new.chunk_sha256 := encode(extensions.digest(convert_to(new.chunk_text, 'UTF8'), 'sha256'), 'hex');
  end if;
  return new;
end;
$$;

drop trigger if exists source_document_hash on explorer_private.source_documents;
create trigger source_document_hash
before insert or update of snapshot_text on explorer_private.source_documents
for each row execute function explorer_private.derive_source_hashes();

drop trigger if exists source_chunk_hash on explorer_private.source_chunks;
create trigger source_chunk_hash
before insert or update of chunk_text on explorer_private.source_chunks
for each row execute function explorer_private.derive_source_hashes();

create or replace function explorer_private.verify_source_quote(p_source_id uuid, p_quote text)
returns jsonb
language plpgsql
stable
set search_path = pg_catalog, explorer_private, extensions
as $$
declare
  v_text text;
  v_hash text;
  v_status text;
  v_actual_hash text;
begin
  select snapshot_text, snapshot_sha256, verification_status
    into v_text, v_hash, v_status
  from explorer_private.source_documents
  where id = p_source_id;

  if not found or v_text is null then
    return jsonb_build_object('ok', false, 'status', 'snapshot_missing');
  end if;
  v_actual_hash := encode(extensions.digest(convert_to(v_text, 'UTF8'), 'sha256'), 'hex');
  if v_hash is distinct from v_actual_hash then
    return jsonb_build_object('ok', false, 'status', 'snapshot_hash_mismatch');
  end if;
  if p_quote is null or p_quote = '' then
    return jsonb_build_object('ok', false, 'status', 'empty_quote');
  end if;
  return jsonb_build_object(
    'ok', strpos(v_text, p_quote) > 0,
    'status', case when strpos(v_text, p_quote) > 0 then 'exact_substring' else 'quote_rejected' end,
    'snapshot_status', v_status,
    'snapshot_sha256', v_actual_hash
  );
end;
$$;

create index if not exists source_ayah_links_ayah_idx
  on explorer_private.source_ayah_links(corpus_id, surah_no, ayah_no);

create or replace function explorer_private.derive_quran_verse_fields()
returns trigger
language plpgsql
set search_path = pg_catalog, explorer_private, extensions
as $$
begin
  new.text_search := explorer_private.normalize_arabic_search(new.text_original);
  new.text_sha256 := encode(extensions.digest(convert_to(new.text_original, 'UTF8'), 'sha256'), 'hex');
  return new;
end;
$$;

drop trigger if exists quran_verse_derive_fields on explorer_private.quran_verses;
create trigger quran_verse_derive_fields
before insert or update of text_original on explorer_private.quran_verses
for each row execute function explorer_private.derive_quran_verse_fields();

create or replace function explorer_private.guard_quran_corpus_immutability()
returns trigger
language plpgsql
set search_path = pg_catalog, explorer_private
as $$
declare
  v_status text;
  v_corpus_id uuid;
begin
  v_corpus_id := case when tg_op = 'DELETE' then old.corpus_id else new.corpus_id end;
  select status into v_status from explorer_private.quran_corpora where id = v_corpus_id;
  if v_status is distinct from 'draft' then
    raise exception 'Quran corpus is immutable unless its status is draft';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists quran_verse_immutable on explorer_private.quran_verses;
create trigger quran_verse_immutable
before insert or update or delete on explorer_private.quran_verses
for each row execute function explorer_private.guard_quran_corpus_immutability();

drop trigger if exists quran_surah_immutable on explorer_private.quran_surahs;
create trigger quran_surah_immutable
before insert or update or delete on explorer_private.quran_surahs
for each row execute function explorer_private.guard_quran_corpus_immutability();

create or replace function explorer_private.finalize_quran_corpus(p_corpus_id uuid)
returns jsonb
language plpgsql
set search_path = pg_catalog, explorer_private
as $$
declare
  v_corpus explorer_private.quran_corpora%rowtype;
  v_surah_count integer;
  v_ayah_count integer;
  v_basmala_count integer;
  v_bad_surahs integer;
  v_expected_counts integer[] := array[7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];
  v_report jsonb;
begin
  select * into v_corpus
  from explorer_private.quran_corpora
  where id = p_corpus_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'status', 'corpus_not_found');
  end if;
  if v_corpus.status <> 'draft' then
    return jsonb_build_object('ok', false, 'status', 'corpus_not_draft');
  end if;

  select count(*), coalesce(sum(expected_ayah_count), 0),
         count(*) filter (where basmala_display)
    into v_surah_count, v_ayah_count, v_basmala_count
  from explorer_private.quran_surahs
  where corpus_id = p_corpus_id;

  select count(*) into v_ayah_count
  from explorer_private.quran_verses
  where corpus_id = p_corpus_id;

  select count(*) into v_bad_surahs
  from explorer_private.quran_surahs s
  left join lateral (
    select count(*) as n, min(ayah_no) as lo, max(ayah_no) as hi
    from explorer_private.quran_verses v
    where v.corpus_id = s.corpus_id and v.surah_no = s.surah_no
  ) a on true
  where s.corpus_id = p_corpus_id
    and (
      s.expected_ayah_count <> v_expected_counts[s.surah_no]
      or a.n <> s.expected_ayah_count
      or a.lo <> 1
      or a.hi <> s.expected_ayah_count
    );

  v_report := jsonb_build_object(
    'surah_count', v_surah_count,
    'ayah_count', v_ayah_count,
    'basmala_display_count', v_basmala_count,
    'surah_sequence_ok', (
      select count(*) = 114 and min(surah_no) = 1 and max(surah_no) = 114
      from explorer_private.quran_surahs where corpus_id = p_corpus_id
    ),
    'ayah_sequences_ok', v_bad_surahs = 0,
    'bad_surah_sequences', v_bad_surahs
  );

  if v_surah_count <> 114 or v_ayah_count <> 6236 or v_basmala_count <> 112
     or v_bad_surahs <> 0
     or not coalesce((v_report->>'surah_sequence_ok')::boolean, false) then
    update explorer_private.quran_corpora
      set validation_report = v_report
      where id = p_corpus_id;
    return jsonb_build_object('ok', false, 'status', 'validation_failed', 'report', v_report);
  end if;

  update explorer_private.quran_corpora
    set status = 'validated', validation_report = v_report, validated_at = now()
    where id = p_corpus_id;

  return jsonb_build_object('ok', true, 'status', 'validated', 'report', v_report);
end;
$$;

create or replace function explorer_private.verify_quran_verse_quote(
  p_corpus_id uuid, p_surah_no integer, p_ayah_no integer, p_quote text
)
returns jsonb
language plpgsql
stable
set search_path = pg_catalog, explorer_private, extensions
as $$
declare
  v_original text;
  v_status text;
begin
  select status into v_status
  from explorer_private.quran_corpora
  where id = p_corpus_id;

  if v_status is distinct from 'validated' then
    return jsonb_build_object('ok', false, 'status', 'corpus_not_validated');
  end if;

  select text_original into v_original
  from explorer_private.quran_verses
  where corpus_id = p_corpus_id and surah_no = p_surah_no and ayah_no = p_ayah_no;

  if not found then
    return jsonb_build_object('ok', false, 'status', 'invalid_reference');
  end if;

  if p_quote is null or p_quote = '' then
    return jsonb_build_object('ok', false, 'status', 'empty_quote');
  end if;

  return jsonb_build_object(
    'ok', p_quote = v_original,
    'status', case when p_quote = v_original then 'exact_match' else 'quote_rejected' end,
    'surah_no', p_surah_no,
    'ayah_no', p_ayah_no,
    'expected_sha256', encode(extensions.digest(convert_to(v_original, 'UTF8'), 'sha256'), 'hex')
  );
end;
$$;

create or replace function explorer_private.search_quran_refs(
  p_corpus_id uuid, p_query text, p_limit integer default 20
)
returns table (surah_no smallint, surah_name text, ayah_no smallint)
language sql
stable
set search_path = pg_catalog, explorer_private
as $$
  select v.surah_no, s.surah_name, v.ayah_no
  from explorer_private.quran_verses v
  join explorer_private.quran_surahs s
    on s.corpus_id = v.corpus_id and s.surah_no = v.surah_no
  join explorer_private.quran_corpora c on c.id = v.corpus_id
  where v.corpus_id = p_corpus_id
    and c.status = 'validated'
    and length(btrim(coalesce(p_query, ''))) > 0
    and v.text_search like '%' || explorer_private.normalize_arabic_search(btrim(p_query)) || '%'
  order by v.surah_no, v.ayah_no
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;


-- Atomic import entry point. Call only from a trusted Edge Function using service_role.
-- The caller must hash the exact uploaded source bytes before invoking this function.
create or replace function explorer_private.import_quran_corpus(
  p_owner_id uuid,
  p_source_file_name text,
  p_source_sha256 text,
  p_source_bytes bigint,
  p_surahs jsonb,
  p_script_label text default 'unspecified',
  p_riwayah_label text default 'unverified'
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, explorer_private, extensions
as $
declare
  v_counts integer[] := array[7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];
  v_corpus_id uuid;
  v_surah jsonb;
  v_ayah jsonb;
  v_surah_no integer;
  v_ayah_no integer;
  v_expected integer;
  v_final jsonb;
begin
  if p_owner_id is null or p_source_file_name is null or length(btrim(p_source_file_name)) = 0
     or p_source_sha256 !~ '^[0-9a-f]{64} No browser role
-- receives schema usage, table privileges, or RPC execution rights.
alter table explorer_private.quran_corpora enable row level security;
alter table explorer_private.quran_surahs enable row level security;
alter table explorer_private.quran_verses enable row level security;
alter table explorer_private.source_documents enable row level security;
alter table explorer_private.source_chunks enable row level security;
alter table explorer_private.source_ayah_links enable row level security;

revoke all on all tables in schema explorer_private from public, anon, authenticated;
revoke all on all sequences in schema explorer_private from public, anon, authenticated;
revoke all on all functions in schema explorer_private from public, anon, authenticated;
grant all on all tables in schema explorer_private to service_role;
grant all on all sequences in schema explorer_private to service_role;
grant execute on all functions in schema explorer_private to service_role;

commit;
 or coalesce(p_source_bytes, 0) <= 0
     or jsonb_typeof(p_surahs) <> 'array' or jsonb_array_length(p_surahs) <> 114 then
    raise exception 'invalid_import_metadata';
  end if;

  insert into explorer_private.quran_corpora (
    owner_id, source_file_name, source_sha256, source_bytes,
    script_label, riwayah_label, status
  ) values (
    p_owner_id, p_source_file_name, p_source_sha256, p_source_bytes,
    coalesce(nullif(p_script_label, ''), 'unspecified'),
    coalesce(nullif(p_riwayah_label, ''), 'unverified'),
    'draft'
  ) returning id into v_corpus_id;

  for v_surah in select value from jsonb_array_elements(p_surahs) loop
    v_surah_no := (v_surah->>'number')::integer;
    if v_surah_no < 1 or v_surah_no > 114 then
      raise exception 'invalid_surah_number';
    end if;
    v_expected := v_counts[v_surah_no];
    if v_surah_no <> (select count(*) + 1 from explorer_private.quran_surahs where corpus_id = v_corpus_id)
       or (v_surah->>'ayah_count')::integer <> v_expected
       or jsonb_typeof(v_surah->'ayahs') <> 'array'
       or jsonb_array_length(v_surah->'ayahs') <> v_expected
       or coalesce(v_surah->>'name', '') = '' then
      raise exception 'invalid_surah_payload:%', v_surah_no;
    end if;

    insert into explorer_private.quran_surahs (
      corpus_id, surah_no, surah_name, expected_ayah_count,
      basmala_display, basmala_text
    ) values (
      v_corpus_id, v_surah_no, v_surah->>'name', v_expected,
      coalesce((v_surah->>'basmala_display')::boolean, false),
      nullif(v_surah->>'basmala_text', '')
    );

    for v_ayah in select value from jsonb_array_elements(v_surah->'ayahs') loop
      v_ayah_no := (v_ayah->>'number')::integer;
      if v_ayah_no < 1 or v_ayah_no > v_expected
         or coalesce(v_ayah->>'text', '') = ''
         or v_ayah_no <> (select count(*) + 1 from explorer_private.quran_verses where corpus_id = v_corpus_id and surah_no = v_surah_no) then
        raise exception 'invalid_ayah_payload:%:%', v_surah_no, v_ayah_no;
      end if;
      insert into explorer_private.quran_verses(corpus_id, surah_no, ayah_no, text_original, text_search, text_sha256)
      values (v_corpus_id, v_surah_no, v_ayah_no, v_ayah->>'text', '', repeat('0',64));
    end loop;
  end loop;

  v_final := explorer_private.finalize_quran_corpus(v_corpus_id);
  if coalesce((v_final->>'ok')::boolean, false) is not true then
    raise exception 'quran_validation_failed:%', v_final;
  end if;
  return jsonb_build_object('ok', true, 'corpus_id', v_corpus_id, 'status', 'validated', 'validation', v_final->'report');
exception when others then
  raise;
end;
$;

-- The backend Edge Function is the only intended access path. No browser role
-- receives schema usage, table privileges, or RPC execution rights.
alter table explorer_private.quran_corpora enable row level security;
alter table explorer_private.quran_surahs enable row level security;
alter table explorer_private.quran_verses enable row level security;
alter table explorer_private.source_documents enable row level security;
alter table explorer_private.source_chunks enable row level security;
alter table explorer_private.source_ayah_links enable row level security;

revoke all on all tables in schema explorer_private from public, anon, authenticated;
revoke all on all sequences in schema explorer_private from public, anon, authenticated;
revoke all on all functions in schema explorer_private from public, anon, authenticated;
grant all on all tables in schema explorer_private to service_role;
grant all on all sequences in schema explorer_private to service_role;
grant execute on all functions in schema explorer_private to service_role;

commit;
