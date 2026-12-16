-- Migration 033: ad reports are identified by a trustworthy identity, never by
-- a client-chosen name. Non-destructive: one function replacement + one index.
--
-- Why: 006 already deduplicated per (ad_id, reporter_id) and never hid an ad, but
-- p_reporter was a client string (a per-tab id): anyone could send several reports
-- for the same ad under different names and inflate the moderation queue.
--
-- Identity now:
--   * signed-in user  -> 'u:<auth.uid()>' (the client value is ignored completely)
--   * visitor         -> 'v:<sha256(ip|user-agent) cut to 48 hex>'
--     ip + user-agent are the values the request actually arrived with
--     (PostgREST request headers), so renaming or reopening a tab no longer
--     creates a new reporter. The client token is only used when the platform
--     exposes no headers at all (SQL editor, old client): 'v:t:<sha256(token)>',
--     exactly as strong as the previous scheme - never weaker.
--     Kept deliberately: the client keeps its per-tab token (no persistent
--     fingerprint is stored on the device), see tests/privacy-fingerprint.test.js.
--
-- Rate limit without a new table (free plan): counts this identity's own stored
-- reports (5/hour, 20/day). A report never changes ad visibility: moderation only.
-- Grants and the admin review workflow are unchanged.
--
-- Apply after 032. Idempotent (create or replace / if not exists).

create index if not exists ad_reports_reporter_time_idx
  on public.ad_reports (reporter_id, created_at desc);

create or replace function public.report_ad(p_ad_id uuid, p_reporter text, p_reason text default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  inserted_count integer;
  uid uuid := auth.uid();
  token text := left(regexp_replace(lower(trim(coalesce(p_reporter, ''))), '[^a-z0-9_-]', '', 'g'), 64);
  hdrs jsonb := '{}'::jsonb;
  ip text;
  ua text;
  identity text;
  hour_count integer;
  day_count integer;
begin
  if p_ad_id is null then
    return false;
  end if;

  if uid is not null then
    -- Signed-in: the server-side identity wins; p_reporter is not read.
    identity := 'u:' || uid::text;
  else
    begin
      hdrs := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
    exception when others then
      hdrs := '{}'::jsonb;
    end;
    ip := left(trim(split_part(coalesce(hdrs ->> 'x-forwarded-for', ''), ',', 1)), 60);
    ua := left(coalesce(hdrs ->> 'user-agent', ''), 200);
    if ip <> '' or ua <> '' then
      -- Server-observed request identity: a client-chosen name cannot change it.
      identity := 'v:' || left(encode(sha256(convert_to(ip || '|' || ua, 'utf8')), 'hex'), 48);
    elsif char_length(token) >= 8 then
      -- No headers available: keep the previous de-duplication strength.
      identity := 'v:t:' || left(encode(sha256(convert_to(token, 'utf8')), 'hex'), 44);
    else
      return false;
    end if;
  end if;

  -- Abuse limit from this identity's own stored reports (no extra table/storage).
  select count(*) into hour_count from public.ad_reports
    where reporter_id = identity and created_at > now() - interval '1 hour';
  if hour_count >= 5 then
    return false;
  end if;
  select count(*) into day_count from public.ad_reports
    where reporter_id = identity and created_at > now() - interval '1 day';
  if day_count >= 20 then
    return false;
  end if;

  insert into public.ad_reports(ad_id, reporter_id, reason)
  select p_ad_id, identity, left(nullif(trim(p_reason), ''), 200)
  where exists (
    select 1 from public.ads
    where id = p_ad_id and status = 'active' and expires_at > now()
  )
  on conflict (ad_id, reporter_id) do nothing;

  get diagnostics inserted_count = row_count;
  -- Deliberately no UPDATE of public.ads here. Visibility changes require moderation.
  return inserted_count > 0;
end
$$;

revoke all on function public.report_ad(uuid, text, text) from public;
grant execute on function public.report_ad(uuid, text, text) to anon, authenticated;

-- Keep the report table write-only for visitors (no direct reads).
revoke all on public.ad_reports from anon, authenticated;
