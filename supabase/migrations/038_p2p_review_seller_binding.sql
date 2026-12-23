-- Migration 038: bind each P2P review to the seller on its completed order.
--
-- The prior policy accidentally compared the order seller to itself. That
-- allowed a buyer with any completed order to attach a review to another
-- seller's profile. The order row is authoritative for seller identity.

drop policy if exists p2p_reviews_buyer_insert on public.p2p_reviews;

create policy p2p_reviews_buyer_insert
on public.p2p_reviews
for insert
to authenticated
with check (
  reviewer_id = (select auth.uid())
  and exists (
    select 1
    from public.p2p_orders o
    where o.id = p2p_reviews.order_id
      and o.buyer_id = (select auth.uid())
      and o.seller_id = p2p_reviews.seller_id
      and o.status = 'completed'
  )
);
