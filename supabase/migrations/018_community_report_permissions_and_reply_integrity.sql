-- Complete read permissions for moderator report inbox and enforce same-topic reply threading.
grant select on public.community_reports to authenticated;
create or replace function private.community_validate_reply_parent()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_parent_topic uuid;
begin
 if new.parent_id is not null then
  select topic_id into v_parent_topic from public.community_replies where id=new.parent_id;
  if v_parent_topic is null or v_parent_topic<>new.topic_id then raise exception 'reply_parent_must_belong_to_same_topic'; end if;
 end if;
 return new;
end; $$;
revoke all on function private.community_validate_reply_parent() from public,anon,authenticated;
drop trigger if exists community_reply_parent_guard on public.community_replies;
create trigger community_reply_parent_guard before insert or update of parent_id,topic_id on public.community_replies for each row execute function private.community_validate_reply_parent();
