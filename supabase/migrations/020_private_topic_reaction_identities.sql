-- Hide individual reaction identities; expose only aggregate counts to the community UI.
drop policy if exists topic_reactions_read on public.community_topic_reactions;
create policy topic_reactions_read_own
on public.community_topic_reactions
for select
to authenticated
using (user_id = (select auth.uid()));

create or replace function public.community_topic_reaction_summary(p_topic_ids uuid[])
returns table(topic_id uuid, reaction_count bigint, reacted_by_me boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id,
         count(r.topic_id)::bigint,
         coalesce(bool_or(r.user_id = (select auth.uid())), false)
  from public.community_topics t
  join public.communities c on c.id = t.community_id
  left join public.community_topic_reactions r on r.topic_id = t.id
  where t.id = any(coalesce(p_topic_ids, array[]::uuid[]))
    and t.status = 'visible'
    and (c.visibility in ('public','unlisted') or private.community_is_member(c.id))
  group by t.id;
$$;

revoke all on function public.community_topic_reaction_summary(uuid[]) from public;
grant execute on function public.community_topic_reaction_summary(uuid[]) to anon, authenticated;
