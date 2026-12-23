-- Migration 037: serialize anonymous ad-report rate-limit checks.
--
-- The previous 5/hour and 20/day counters were correct in sequential use,
-- but concurrent requests from one identity could all observe the same count
-- and pass before any of them inserted. A transaction-scoped advisory lock
-- keyed by the derived reporter identity makes the check-and-insert atomic
-- per identity without adding a table or changing report visibility.
--
-- Existing grants are preserved by CREATE OR REPLACE FUNCTION.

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

  -- Serialize requests sharing this identity before reading the counters.
  perform pg_advisory_xact_lock(hashtextextended(identity, 0));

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
