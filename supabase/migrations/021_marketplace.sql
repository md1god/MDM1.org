-- Migration 021: the free ads board becomes a marketplace (pages/ads.html).
-- Additive and idempotent: existing listings are kept and old clients keep working.

alter table public.ads add column if not exists seller_kind text not null default 'individual';
alter table public.ads add column if not exists seller_name text;
alter table public.ads add column if not exists price numeric(14,2);
alter table public.ads add column if not exists currency text;
alter table public.ads add column if not exists thumb text;
alter table public.ads add column if not exists image text;
alter table public.ads add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete cascade;

alter table public.ads drop constraint if exists ads_category_check;
alter table public.ads add constraint ads_category_check check (category in
  ('goods','electronics','vehicles','realestate','fashion','home','food','jobs','skills','services','companies','education','other'));
alter table public.ads drop constraint if exists ads_seller_kind_check;
alter table public.ads add constraint ads_seller_kind_check check (seller_kind in ('individual','company'));
alter table public.ads drop constraint if exists ads_seller_name_check;
alter table public.ads add constraint ads_seller_name_check check (char_length(seller_name) <= 80);
alter table public.ads drop constraint if exists ads_price_check;
alter table public.ads add constraint ads_price_check check (price >= 0);
alter table public.ads drop constraint if exists ads_currency_check;
alter table public.ads add constraint ads_currency_check check (currency ~ '^[A-Z]{3}$' and currency is not null or price is null);
-- Pictures are small data URLs made in the browser, and only a signed-in member can attach one.
alter table public.ads drop constraint if exists ads_picture_check;
alter table public.ads add constraint ads_picture_check check (
  (thumb is null and image is null) or (
    thumb is not null and image is not null and user_id is not null
    and char_length(thumb) <= 60000 and char_length(image) <= 260000
    and thumb ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$'
    and image ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$'));

create index if not exists ads_created_idx on public.ads (created_at desc);
create index if not exists ads_contact_idx on public.ads (contact, created_at desc);

grant select (seller_kind, seller_name, price, currency, thumb, image) on public.ads to anon, authenticated;
grant insert (seller_kind, seller_name, price, currency, thumb, image) on public.ads to anon, authenticated;

-- Flood protection (server side, cannot be skipped by the client).
create or replace function public.ads_flood_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.ads where contact = new.contact and title = new.title and created_at > now() - interval '1 day') then
    raise exception 'duplicate_listing';
  end if;
  if (select count(*) from public.ads where contact = new.contact and created_at > now() - interval '1 day') >= 15 then
    raise exception 'daily_limit';
  end if;
  if (select count(*) from public.ads where created_at > now() - interval '1 hour') >= 120 then
    raise exception 'busy_try_later';
  end if;
  new.created_at := now();
  new.expires_at := now() + interval '30 days';
  return new;
end $$;
revoke all on function public.ads_flood_guard() from public, anon, authenticated;
drop trigger if exists ads_flood_guard on public.ads;
create trigger ads_flood_guard before insert on public.ads for each row execute function public.ads_flood_guard();

-- A listing can be deleted with the secret kept in the poster's browser, or by the signed-in member who posted it.
create or replace function public.delete_my_ad(p_ad_id uuid, p_token text)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.ads
  where id = p_ad_id
    and (owner_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'utf8')), 'hex')
         or (auth.uid() is not null and user_id = auth.uid()));
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function public.delete_my_ad(uuid, text) from public;
grant execute on function public.delete_my_ad(uuid, text) to anon, authenticated;

create or replace function public.my_ad_ids()
returns setof uuid language sql security definer set search_path = public stable as $$
  select id from public.ads where auth.uid() is not null and user_id = auth.uid();
$$;
revoke all on function public.my_ad_ids() from public, anon;
grant execute on function public.my_ad_ids() to authenticated;

notify pgrst, 'reload schema';
