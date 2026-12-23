-- Evaluate auth.uid() once per statement in RLS policies.
-- This preserves the existing row-access predicates while removing per-row init-plan work.
alter policy "Users can add their favorites" on public.favorites
  with check ((select auth.uid()) = user_id);
alter policy "Users can read their favorites" on public.favorites
  using ((select auth.uid()) = user_id);
alter policy "Users can remove their favorites" on public.favorites
  using ((select auth.uid()) = user_id);

alter policy "Add own pending contributions" on public.mecca_contrib
  with check (user_id = (select auth.uid()) and status = 'pending');
alter policy "Delete own pending contributions" on public.mecca_contrib
  using (user_id = (select auth.uid()) and status = 'pending');
alter policy "Read approved or own contributions" on public.mecca_contrib
  using (status = 'approved' or user_id = (select auth.uid()));

alter policy office_identity_select_own on public.office_identities
  using ((select auth.uid()) = user_id);
alter policy office_identity_update_own on public.office_identities
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
alter policy office_portal_select_own on public.office_portal_links
  using ((select auth.uid()) = created_by);
alter policy office_quota_select_own on public.office_quota_daily
  using ((select auth.uid()) = user_id);

alter policy office_task_delete_own on public.office_task_queue
  using ((select auth.uid()) = user_id);
alter policy office_task_insert_own on public.office_task_queue
  with check ((select auth.uid()) = user_id);
alter policy office_task_select_own on public.office_task_queue
  using ((select auth.uid()) = user_id);
alter policy office_task_update_own on public.office_task_queue
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter policy office_state_delete_own on public.office_user_state
  using ((select auth.uid()) = user_id);
alter policy office_state_insert_own on public.office_user_state
  with check ((select auth.uid()) = user_id);
alter policy office_state_select_own on public.office_user_state
  using ((select auth.uid()) = user_id);
alter policy office_state_update_own on public.office_user_state
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter policy "Users can insert their profile" on public.profiles
  with check ((select auth.uid()) = id);
alter policy "Users can read their profile" on public.profiles
  using ((select auth.uid()) = id);
alter policy "Users can update their profile" on public.profiles
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);
