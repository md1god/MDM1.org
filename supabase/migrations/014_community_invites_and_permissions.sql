-- Private-community invites, owner-managed moderator roles and safe editable columns.
revoke update on public.community_topics from authenticated;
grant update(title, body) on public.community_topics to authenticated;
revoke update on public.community_replies from authenticated;
grant update(body) on public.community_replies to authenticated;

create table if not exists public.community_invites (
 token uuid primary key default gen_random_uuid(),
 community_id uuid not null references public.communities(id) on delete cascade,
 created_by uuid not null references auth.users(id) on delete cascade,
 expires_at timestamptz not null default (now() + interval '7 days'),
 max_uses integer not null default 1 check (max_uses between 1 and 500),
 uses integer not null default 0 check (uses >= 0),
 created_at timestamptz not null default now()
);
alter table public.community_invites enable row level security;
revoke all on public.community_invites from public, anon, authenticated;

create or replace function public.community_create_invite(p_community_id uuid,p_hours integer default 168,p_max_uses integer default 1)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_token uuid;
begin
 if auth.uid() is null then raise exception 'authentication_required'; end if;
 if not private.community_is_moderator(p_community_id) then raise exception 'not_community_moderator'; end if;
 if p_hours < 1 or p_hours > 720 or p_max_uses < 1 or p_max_uses > 500 then raise exception 'invalid_invite_limits'; end if;
 insert into public.community_invites(community_id,created_by,expires_at,max_uses)
 values(p_community_id,auth.uid(),now()+make_interval(hours=>p_hours),p_max_uses)
 returning token into v_token;
 return v_token;
end; $$;
revoke all on function public.community_create_invite(uuid,integer,integer) from public,anon;
grant execute on function public.community_create_invite(uuid,integer,integer) to authenticated;

create or replace function public.community_redeem_invite(p_token uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_community uuid;
begin
 if auth.uid() is null then raise exception 'authentication_required'; end if;
 select community_id into v_community from public.community_invites
 where token=p_token and expires_at>now() and uses<max_uses for update;
 if v_community is null then raise exception 'invite_invalid_or_expired'; end if;
 insert into public.community_members(community_id,user_id,role)
 values(v_community,auth.uid(),'member') on conflict(community_id,user_id) do nothing;
 update public.community_invites set uses=uses+1 where token=p_token;
 return v_community;
end; $$;
revoke all on function public.community_redeem_invite(uuid) from public,anon;
grant execute on function public.community_redeem_invite(uuid) to authenticated;

create or replace function public.community_set_moderator(p_community_id uuid,p_user_id uuid,p_make_moderator boolean)
returns void language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null then raise exception 'authentication_required'; end if;
 if not exists(select 1 from public.communities c where c.id=p_community_id and c.owner_id=auth.uid()) then raise exception 'owner_only'; end if;
 if p_user_id=auth.uid() then raise exception 'cannot_change_owner_role'; end if;
 if p_make_moderator then
  update public.community_members set role='moderator' where community_id=p_community_id and user_id=p_user_id and role='member';
 else
  update public.community_members set role='member' where community_id=p_community_id and user_id=p_user_id and role='moderator';
 end if;
 if not found then raise exception 'member_not_found_or_role_unchanged'; end if;
end; $$;
revoke all on function public.community_set_moderator(uuid,uuid,boolean) from public,anon;
grant execute on function public.community_set_moderator(uuid,uuid,boolean) to authenticated;
