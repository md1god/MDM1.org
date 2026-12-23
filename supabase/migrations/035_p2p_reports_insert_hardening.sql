-- Restrict P2P report creation to open reports on exactly one valid target.
-- Report status is moderation-owned data and must never be client-selectable.
drop policy if exists p2p_reports_owner_insert on public.p2p_reports;
create policy p2p_reports_owner_insert
on public.p2p_reports
for insert
to authenticated
with check (
  reporter_id = (select auth.uid())
  and status = 'open'
  and (
    (
      listing_id is not null
      and order_id is null
      and exists (
        select 1
        from public.p2p_listings l
        where l.id = listing_id
      )
    )
    or
    (
      listing_id is null
      and order_id is not null
      and exists (
        select 1
        from public.p2p_orders o
        where o.id = order_id
          and (select auth.uid()) in (o.buyer_id, o.seller_id)
      )
    )
  )
);

notify pgrst, 'reload schema';
