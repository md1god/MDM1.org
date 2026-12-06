-- Make invite redemption idempotent for existing members and prevent exhausting uses on reload.
create or replace function public.community_redeem_invite(p_token uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_community uuid; v_existing boolean;
begin
 if auth.uid() is null then raise exception 'authentication_required'; end if;
 select community_id into v_community from public.community_invites
 where token=p_token and expires_at>now() and uses<max_uses for update;
 if v_community is null then
  select community_id into v_community from public.community_invites where token=p_token and expires_at>now();
  if v_community is null then raise exception 'invite_invalid_or_expired'; end if;
 end if;
 select exists(select 1 from public.community_members where community_id=v_community and user_id=auth.uid()) into v_existing;
 if not v_existing then
  update public.community_invites set uses=uses+1 where token=p_token and uses<max_uses;
  if not found then raise exception 'invite_invalid_or_expired'; end if;
  insert into public.community_members(community_id,user_id,role) values(v_community,auth.uid(),'member') on conflict(community_id,user_id) do nothing;
 end if;
 return v_community;
end; $$;
revoke all on function public.community_redeem_invite(uuid) from public,anon;
grant execute on function public.community_redeem_invite(uuid) to authenticated;
