-- Community report review and topic reactions.
drop policy if exists reports_moderator_read on public.community_reports;
create policy reports_moderator_read on public.community_reports for select to authenticated using(private.community_is_moderator(community_id));
create or replace function public.community_resolve_report(p_report_id uuid,p_status text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_community uuid;
begin
 if auth.uid() is null then raise exception 'authentication_required'; end if;
 if p_status not in ('reviewed','dismissed','actioned') then raise exception 'invalid_report_status'; end if;
 select community_id into v_community from public.community_reports where id=p_report_id;
 if v_community is null then raise exception 'report_not_found'; end if;
 if not private.community_is_moderator(v_community) then raise exception 'not_community_moderator'; end if;
 update public.community_reports set status=p_status where id=p_report_id;
end; $$;
revoke all on function public.community_resolve_report(uuid,text) from public,anon;
grant execute on function public.community_resolve_report(uuid,text) to authenticated;

create table if not exists public.community_topic_reactions (
 topic_id uuid not null references public.community_topics(id) on delete cascade,
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 reaction text not null default 'like' check(reaction in ('like')),
 created_at timestamptz not null default now(),
 primary key(topic_id,user_id,reaction)
);
alter table public.community_topic_reactions enable row level security;
revoke all on public.community_topic_reactions from public,anon,authenticated;
grant select on public.community_topic_reactions to anon,authenticated;
grant insert,delete on public.community_topic_reactions to authenticated;
drop policy if exists topic_reactions_read on public.community_topic_reactions;
create policy topic_reactions_read on public.community_topic_reactions for select to anon,authenticated
using(exists(select 1 from public.community_topics t join public.communities c on c.id=t.community_id where t.id=topic_id and t.status='visible' and (c.visibility in('public','unlisted') or private.community_is_member(c.id))));
drop policy if exists topic_reactions_insert on public.community_topic_reactions;
create policy topic_reactions_insert on public.community_topic_reactions for insert to authenticated
with check(user_id=(select auth.uid()) and exists(select 1 from public.community_topics t join public.communities c on c.id=t.community_id where t.id=topic_id and t.status='visible' and (c.visibility in('public','unlisted') or private.community_is_member(c.id))));
drop policy if exists topic_reactions_delete on public.community_topic_reactions;
create policy topic_reactions_delete on public.community_topic_reactions for delete to authenticated using(user_id=(select auth.uid()));
