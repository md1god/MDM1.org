-- Versioned connector encryption envelopes.
-- Existing raw AES-GCM ciphertext remains readable as version 1 through the
-- legacy OFFICE_CONNECTOR_ENCRYPTION_KEY fallback; new writes use the current
-- OFFICE_CONNECTOR_ENCRYPTION_KEY_V{N} secret and persist its version.
alter table public.office_connected_accounts
  add column if not exists encryption_key_version integer not null default 1
  check (encryption_key_version >= 1 and encryption_key_version <= 99);

comment on column public.office_connected_accounts.encryption_key_version is
  'Server-side key version for encrypted_token; rotation re-encrypts on successful use.';

create index if not exists office_connected_accounts_key_version_idx
  on public.office_connected_accounts(encryption_key_version);

create table if not exists public.office_connector_key_rotations (
  id uuid primary key default gen_random_uuid(),
  from_version integer not null check (from_version >= 1),
  to_version integer not null check (to_version > from_version),
  rotated_count integer not null default 0 check (rotated_count >= 0),
  actor text not null default 'office-relay',
  created_at timestamptz not null default now()
);
alter table public.office_connector_key_rotations enable row level security;
revoke all on public.office_connector_key_rotations from anon, authenticated;
grant all on public.office_connector_key_rotations to service_role;
