-- Explorer Quran source import: private raw-source archive + atomic validated corpus import.
-- The Edge Function authenticates the caller, hashes/parses the uploaded HTML,
-- then invokes this service-role-only RPC. No browser role can call the RPC.

begin;

alter table explorer_private.quran_corpora
  add column if not exists source_storage_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'explorer-quran-source',
  'explorer-quran-source',
  false,
  15728640,
  array['text/html', 'application/xhtml+xml']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.explorer_import_quran_corpus(
  p_owner_id uuid,
  p_source_file_name text,
  p_source_sha256 text,
  p_source_bytes bigint,
  p_source_storage_path text,
  p_surahs jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, explorer_private, extensions
as $$
declare
  v_expected_counts integer[] := array[7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];
  v_existing_id uuid;
  v_existing_status text;
  v_corpus_id uuid;
  v_surah jsonb;
  v_ayah jsonb;
  v_surah_no integer;
  v_ayah_no integer;
  v_surah_index integer := 0;
  v_total_ayahs integer := 0;
  v_basmala_count integer := 0;
  v_expected integer;
  v_final jsonb;
begin
  if p_owner_id is null
     or p_source_sha256 is null
     or p_source_storage_path is null
     or p_source_file_name is null
     or length(btrim(p_source_file_name)) = 0
     or p_source_sha256 !~ '^[0-9a-f]{64}$'
     or coalesce(p_source_bytes, 0) <= 0
     or p_source_storage_path !~ ('^' || p_owner_id::text || '/[0-9a-f]{64}/[0-9a-f-]+[.]html$')
     or jsonb_typeof(p_surahs) <> 'array'
     or jsonb_array_length(p_surahs) <> 114 then
    raise exception 'invalid_import_metadata';
  end if;

  select id, status into v_existing_id, v_existing_status
  from explorer_private.quran_corpora
  where owner_id = p_owner_id and source_sha256 = p_source_sha256;

  if found then
    return jsonb_build_object(
      'ok', true, 'status', 'already_imported',
      'corpus_id', v_existing_id, 'corpus_status', v_existing_status
    );
  end if;

  insert into explorer_private.quran_corpora (
    owner_id, source_file_name, source_sha256, source_bytes,
    source_storage_path, script_label, riwayah_label, license_status, status
  ) values (
    p_owner_id, p_source_file_name, p_source_sha256, p_source_bytes,
    p_source_storage_path, 'unspecified', 'unverified', 'unverified', 'draft'
  ) returning id into v_corpus_id;

  for v_surah in select value from jsonb_array_elements(p_surahs) loop
    v_surah_index := v_surah_index + 1;
    v_surah_no := (v_surah->>'number')::integer;
    v_expected := v_expected_counts[v_surah_index];

    if v_surah_no <> v_surah_index
       or (v_surah->>'ayah_count')::integer <> v_expected
       or jsonb_typeof(v_surah->'ayahs') <> 'array'
       or jsonb_array_length(v_surah->'ayahs') <> v_expected
       or coalesce(v_surah->>'name', '') = '' then
      raise exception 'invalid_surah_payload:%', v_surah_index;
    end if;

    if coalesce((v_surah->>'basmala_display')::boolean, false) then
      v_basmala_count := v_basmala_count + 1;
    end if;

    insert into explorer_private.quran_surahs (
      corpus_id, surah_no, surah_name, expected_ayah_count,
      basmala_display, basmala_text
    ) values (
      v_corpus_id, v_surah_no, v_surah->>'name', v_expected,
      coalesce((v_surah->>'basmala_display')::boolean, false),
      nullif(v_surah->>'basmala_text', '')
    );

    v_ayah_no := 0;
    for v_ayah in select value from jsonb_array_elements(v_surah->'ayahs') loop
      v_ayah_no := v_ayah_no + 1;
      if (v_ayah->>'number')::integer <> v_ayah_no
         or length(btrim(coalesce(v_ayah->>'text', ''))) = 0 then
        raise exception 'invalid_ayah_payload:%:%', v_surah_no, v_ayah_no;
      end if;

      insert into explorer_private.quran_verses (
        corpus_id, surah_no, ayah_no, text_original, text_search, text_sha256
      ) values (
        v_corpus_id, v_surah_no, v_ayah_no, v_ayah->>'text', '', repeat('0', 64)
      );
      v_total_ayahs := v_total_ayahs + 1;
    end loop;
  end loop;

  if v_surah_index <> 114 or v_total_ayahs <> 6236 or v_basmala_count <> 112 then
    raise exception 'corpus_totals_invalid:surahs=%:ayahs=%:basmalas=%',
      v_surah_index, v_total_ayahs, v_basmala_count;
  end if;

  v_final := explorer_private.finalize_quran_corpus(v_corpus_id);
  if coalesce((v_final->>'ok')::boolean, false) is not true then
    raise exception 'quran_validation_failed:%', v_final;
  end if;

  return jsonb_build_object(
    'ok', true, 'status', 'validated', 'corpus_id', v_corpus_id,
    'source_sha256', p_source_sha256, 'validation', v_final->'report'
  );
end;
$$;

revoke all on function public.explorer_import_quran_corpus(
  uuid, text, text, bigint, text, jsonb
) from public, anon, authenticated;
grant execute on function public.explorer_import_quran_corpus(
  uuid, text, text, bigint, text, jsonb
) to service_role;

comment on function public.explorer_import_quran_corpus(
  uuid, text, text, bigint, text, jsonb
) is 'Service-role-only atomic import. Caller must authenticate the owner and compute the SHA-256 of the exact original HTML bytes.';

commit;
