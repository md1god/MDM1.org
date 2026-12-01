-- Model/provider API keys linked to the signed-in Google account, so keys are
-- entered once and follow the account to any device. Service-role only: the
-- browser never reads this table directly, only through office-relay with the
-- user's Google JWT (keys_get / keys_put).
create table if not exists public.office_user_keys (
  user_id uuid primary key references auth.users(id) on delete cascade,
  keys jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.office_user_keys enable row level security;
revoke all on public.office_user_keys from anon, authenticated;
grant all on public.office_user_keys to service_role;
