-- Owner-controlled member removal without exposing direct role writes.
create or replace function public.community_remove_member(p_community_id uuid,p_user_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null then raise exception 'authentication_required'; end if;
 if not exists(select 1 from public.communities c where c.id=p_community_id and c.owner_id=auth.uid()) then raise exception 'owner_only'; end if;
 if p_user_id=auth.uid() then raise exception 'cannot_remove_owner'; end if;
 delete from public.community_members where community_id=p_community_id and user_id=p_user_id and role<>'owner';
 if not found then raise exception 'member_not_found'; end if;
end; $$;
revoke all on function public.community_remove_member(uuid,uuid) from public,anon;
grant execute on function public.community_remove_member(uuid,uuid) to authenticated;
