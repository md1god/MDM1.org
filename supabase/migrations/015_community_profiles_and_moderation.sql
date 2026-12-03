-- Optional public pseudonyms and moderator-only moderation actions.
create table if not exists public.community_profiles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null check(char_length(btrim(display_name)) between 2 and 32),
 updated_at timestamptz not null default now()
);
alter table public.community_profiles enable row level security;
revoke all on public.community_profiles from public,anon,authenticated;
grant select on public.community_profiles to anon,authenticated;
grant insert,update on public.community_profiles to authenticated;
drop policy if exists community_profiles_read on public.community_profiles;
create policy community_profiles_read on public.community_profiles for select to anon,authenticated using(true);
drop policy if exists community_profiles_insert_self on public.community_profiles;
create policy community_profiles_insert_self on public.community_profiles for insert to authenticated with check(user_id=(select auth.uid()));
drop policy if exists community_profiles_update_self on public.community_profiles;
create policy community_profiles_update_self on public.community_profiles for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));

create or replace function public.community_moderate_topic(p_topic_id uuid,p_action text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_community uuid;
begin
 if auth.uid() is null then raise exception 'authentication_required'; end if;
 select community_id into v_community from public.community_topics where id=p_topic_id;
 if v_community is null then raise exception 'topic_not_found'; end if;
 if not private.community_is_moderator(v_community) then raise exception 'not_community_moderator'; end if;
 if p_action='pin' then update public.community_topics set is_pinned=not is_pinned,updated_at=now() where id=p_topic_id;
 elsif p_action='lock' then update public.community_topics set is_locked=not is_locked,updated_at=now() where id=p_topic_id;
 elsif p_action='hide' then update public.community_topics set status='hidden',updated_at=now() where id=p_topic_id;
 elsif p_action='restore' then update public.community_topics set status='visible',updated_at=now() where id=p_topic_id;
 else raise exception 'invalid_action'; end if;
end; $$;
revoke all on function public.community_moderate_topic(uuid,text) from public,anon;
grant execute on function public.community_moderate_topic(uuid,text) to authenticated;

create or replace function public.community_moderate_reply(p_reply_id uuid,p_action text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_community uuid;
begin
 if auth.uid() is null then raise exception 'authentication_required'; end if;
 select t.community_id into v_community from public.community_replies r join public.community_topics t on t.id=r.topic_id where r.id=p_reply_id;
 if v_community is null then raise exception 'reply_not_found'; end if;
 if not private.community_is_moderator(v_community) then raise exception 'not_community_moderator'; end if;
 if p_action='hide' then update public.community_replies set status='hidden',updated_at=now() where id=p_reply_id;
 elsif p_action='restore' then update public.community_replies set status='visible',updated_at=now() where id=p_reply_id;
 else raise exception 'invalid_action'; end if;
end; $$;
revoke all on function public.community_moderate_reply(uuid,text) from public,anon;
grant execute on function public.community_moderate_reply(uuid,text) to authenticated;
