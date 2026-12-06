-- MDM1 community forums: public/unlisted/private communities, membership, topics, threaded replies and reports.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

create table if not exists public.communities (
 id uuid primary key default gen_random_uuid(),
 slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,48}$'),
 title text not null check (char_length(btrim(title)) between 3 and 80),
 description text not null default '' check (char_length(description) <= 1200),
 visibility text not null default 'public' check (visibility in ('public','unlisted','private')),
 owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists communities_discovery_idx on public.communities(created_at desc) where visibility='public';

create table if not exists public.community_members (
 community_id uuid not null references public.communities(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 role text not null default 'member' check(role in ('owner','moderator','member')),
 joined_at timestamptz not null default now(), primary key(community_id,user_id)
);
create index if not exists community_members_user_idx on public.community_members(user_id,joined_at desc);

create table if not exists public.community_topics (
 id uuid primary key default gen_random_uuid(),
 community_id uuid not null references public.communities(id) on delete cascade,
 author_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 title text not null check(char_length(btrim(title)) between 3 and 180),
 body text not null check(char_length(btrim(body)) between 1 and 20000),
 status text not null default 'visible' check(status in ('visible','hidden')),
 is_pinned boolean not null default false, is_locked boolean not null default false,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists community_topics_feed_idx on public.community_topics(community_id,is_pinned desc,created_at desc) where status='visible';

create table if not exists public.community_replies (
 id uuid primary key default gen_random_uuid(),
 topic_id uuid not null references public.community_topics(id) on delete cascade,
 parent_id uuid references public.community_replies(id) on delete cascade,
 author_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 body text not null check(char_length(btrim(body)) between 1 and 10000),
 status text not null default 'visible' check(status in ('visible','hidden')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists community_replies_topic_idx on public.community_replies(topic_id,created_at asc) where status='visible';

create table if not exists public.community_reports (
 id uuid primary key default gen_random_uuid(),
 community_id uuid not null references public.communities(id) on delete cascade,
 topic_id uuid references public.community_topics(id) on delete cascade,
 reply_id uuid references public.community_replies(id) on delete cascade,
 reporter_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 reason text not null check(char_length(btrim(reason)) between 3 and 1000),
 status text not null default 'open' check(status in ('open','reviewed','dismissed','actioned')),
 created_at timestamptz not null default now(), check(num_nonnulls(topic_id,reply_id)=1)
);
create index if not exists community_reports_open_idx on public.community_reports(created_at desc) where status='open';

create or replace function private.community_is_member(cid uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.community_members m where m.community_id=cid and m.user_id=(select auth.uid())); $$;
create or replace function private.community_is_moderator(cid uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.community_members m where m.community_id=cid and m.user_id=(select auth.uid()) and m.role in ('owner','moderator')); $$;
revoke all on function private.community_is_member(uuid) from public;
revoke all on function private.community_is_moderator(uuid) from public;
grant execute on function private.community_is_member(uuid) to anon,authenticated;
grant execute on function private.community_is_moderator(uuid) to authenticated;

create or replace function public.community_add_owner()
returns trigger language plpgsql security definer set search_path=''
as $$ begin
 insert into public.community_members(community_id,user_id,role) values(new.id,new.owner_id,'owner')
 on conflict(community_id,user_id) do update set role='owner';
 return new;
end; $$;
revoke all on function public.community_add_owner() from public,anon,authenticated;
drop trigger if exists community_add_owner_after_insert on public.communities;
create trigger community_add_owner_after_insert after insert on public.communities for each row execute function public.community_add_owner();

alter table public.communities enable row level security;
alter table public.community_members enable row level security;
alter table public.community_topics enable row level security;
alter table public.community_replies enable row level security;
alter table public.community_reports enable row level security;
revoke all on public.communities,public.community_members,public.community_topics,public.community_replies,public.community_reports from anon,authenticated;
grant select on public.communities,public.community_topics,public.community_replies to anon,authenticated;
grant select,insert,delete on public.community_members to authenticated;
grant insert,update,delete on public.communities,public.community_topics,public.community_replies to authenticated;
grant insert on public.community_reports to authenticated;

drop policy if exists communities_select on public.communities;
create policy communities_select on public.communities for select to anon,authenticated
using(visibility in('public','unlisted') or owner_id=(select auth.uid()) or private.community_is_member(id));
drop policy if exists communities_insert on public.communities;
create policy communities_insert on public.communities for insert to authenticated with check(owner_id=(select auth.uid()));
drop policy if exists communities_update on public.communities;
create policy communities_update on public.communities for update to authenticated using(owner_id=(select auth.uid())) with check(owner_id=(select auth.uid()));
drop policy if exists communities_delete on public.communities;
create policy communities_delete on public.communities for delete to authenticated using(owner_id=(select auth.uid()));

drop policy if exists members_select on public.community_members;
create policy members_select on public.community_members for select to authenticated using(user_id=(select auth.uid()) or private.community_is_moderator(community_id));
drop policy if exists members_join on public.community_members;
create policy members_join on public.community_members for insert to authenticated
with check(user_id=(select auth.uid()) and role='member' and exists(select 1 from public.communities c where c.id=community_id and c.visibility in('public','unlisted')));
drop policy if exists members_leave on public.community_members;
create policy members_leave on public.community_members for delete to authenticated using(user_id=(select auth.uid()) and role<>'owner');

drop policy if exists topics_select on public.community_topics;
create policy topics_select on public.community_topics for select to anon,authenticated
using((status='visible' and exists(select 1 from public.communities c where c.id=community_id and (c.visibility in('public','unlisted') or private.community_is_member(c.id)))) or private.community_is_moderator(community_id));
drop policy if exists topics_insert on public.community_topics;
create policy topics_insert on public.community_topics for insert to authenticated
with check(author_id=(select auth.uid()) and exists(select 1 from public.communities c where c.id=community_id and (c.visibility in('public','unlisted') or private.community_is_member(c.id))));
drop policy if exists topics_update on public.community_topics;
create policy topics_update on public.community_topics for update to authenticated using(author_id=(select auth.uid()) or private.community_is_moderator(community_id)) with check(author_id=(select auth.uid()) or private.community_is_moderator(community_id));
drop policy if exists topics_delete on public.community_topics;
create policy topics_delete on public.community_topics for delete to authenticated using(author_id=(select auth.uid()) or private.community_is_moderator(community_id));

drop policy if exists replies_select on public.community_replies;
create policy replies_select on public.community_replies for select to anon,authenticated
using((status='visible' and exists(select 1 from public.community_topics t join public.communities c on c.id=t.community_id where t.id=topic_id and t.status='visible' and (c.visibility in('public','unlisted') or private.community_is_member(c.id)))) or exists(select 1 from public.community_topics t where t.id=topic_id and private.community_is_moderator(t.community_id)));
drop policy if exists replies_insert on public.community_replies;
create policy replies_insert on public.community_replies for insert to authenticated
with check(author_id=(select auth.uid()) and exists(select 1 from public.community_topics t join public.communities c on c.id=t.community_id where t.id=topic_id and t.status='visible' and t.is_locked=false and (c.visibility in('public','unlisted') or private.community_is_member(c.id))));
drop policy if exists replies_update on public.community_replies;
create policy replies_update on public.community_replies for update to authenticated using(author_id=(select auth.uid()) or exists(select 1 from public.community_topics t where t.id=topic_id and private.community_is_moderator(t.community_id))) with check(author_id=(select auth.uid()) or exists(select 1 from public.community_topics t where t.id=topic_id and private.community_is_moderator(t.community_id)));
drop policy if exists replies_delete on public.community_replies;
create policy replies_delete on public.community_replies for delete to authenticated using(author_id=(select auth.uid()) or exists(select 1 from public.community_topics t where t.id=topic_id and private.community_is_moderator(t.community_id)));

drop policy if exists reports_insert on public.community_reports;
create policy reports_insert on public.community_reports for insert to authenticated
with check(reporter_id=(select auth.uid()) and exists(select 1 from public.communities c where c.id=community_id and (c.visibility in('public','unlisted') or private.community_is_member(c.id))));
