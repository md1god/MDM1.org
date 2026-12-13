-- 029_office_ai_control_plane.sql
-- Additive control-plane tables for AI Office (agents, tasks, events, memory,
-- integrations, social accounts/posts/analytics, approvals, audit, model usage).
-- No secrets are stored here; provider tokens/keys stay in encrypted vault/Relay.
-- Existing office_* tables remain the source of truth for current runtime flows.

create table if not exists public.office_agents (
  id text primary key,
  tenant_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  name_en text,
  avatar text,
  department text,
  role_md text not null default '',
  skills_md text not null default '',
  allowed_tools jsonb not null default '[]'::jsonb,
  requires_approval_for jsonb not null default '[]'::jsonb,
  permissions jsonb not null default '{}'::jsonb,
  status text not null default 'available',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.office_tasks (
  id text primary key,
  tenant_id uuid not null references auth.users(id) on delete cascade,
  agent_id text not null,
  title text not null,
  description text not null default '',
  status text not null default 'queued',
  priority text not null default 'normal',
  source text not null default 'ui',
  requires_approval boolean not null default false,
  budget_usd numeric(12,6),
  result text,
  error text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.office_task_events (
  id bigserial primary key,
  tenant_id uuid not null references auth.users(id) on delete cascade,
  task_id text not null,
  agent_id text,
  event_type text not null,
  level text not null default 'info',
  message text not null default '',
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.office_agent_memory (
  id bigserial primary key,
  tenant_id uuid not null references auth.users(id) on delete cascade,
  agent_id text not null,
  kind text not null default 'note',
  content text not null,
  source text not null default 'runtime',
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.office_integrations (
  id bigserial primary key,
  tenant_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  status text not null default 'needs_setup',
  config jsonb not null default '{}'::jsonb, -- non-secret config only
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, provider)
);

create table if not exists public.office_social_accounts (
  id bigserial primary key,
  tenant_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  account_id text not null,
  account_name text not null default '',
  status text not null default 'needs_setup',
  scopes jsonb not null default '[]'::jsonb,
  meta jsonb not null default '{}'::jsonb, -- no access tokens
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, provider, account_id)
);

create table if not exists public.office_social_posts (
  id bigserial primary key,
  tenant_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  account_id text,
  title text not null default '',
  body text not null default '',
  media_url text,
  status text not null default 'draft', -- draft|scheduled|pending_approval|approved|published|failed|cancelled
  scheduled_at timestamptz,
  published_at timestamptz,
  approval_id text,
  provider_result jsonb not null default '{}'::jsonb,
  last_error text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.office_social_analytics (
  id bigserial primary key,
  tenant_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  account_id text,
  post_id bigint references public.office_social_posts(id) on delete set null,
  metric_date date not null default current_date,
  metrics jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (tenant_id, provider, account_id, post_id, metric_date)
);

create table if not exists public.office_approval_requests (
  id text primary key,
  tenant_id uuid not null references auth.users(id) on delete cascade,
  agent_id text,
  agent_name text,
  action_type text not null,
  title text not null,
  details text not null default '',
  payload jsonb not null default '{}'::jsonb,
  risk text not null default 'medium',
  status text not null default 'pending',
  decision_reason text,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.office_audit_logs (
  id bigserial primary key,
  tenant_id uuid not null references auth.users(id) on delete cascade,
  actor text not null default 'system',
  action text not null,
  target text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.office_model_usage (
  id bigserial primary key,
  tenant_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  model text not null,
  agent_id text,
  task_id text,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  total_tokens integer not null default 0,
  cost_usd numeric(12,6) not null default 0,
  status text not null default 'ok',
  error text,
  created_at timestamptz not null default now()
);

create index if not exists office_tasks_tenant_status_idx on public.office_tasks (tenant_id, status, created_at desc);
create index if not exists office_task_events_task_idx on public.office_task_events (tenant_id, task_id, created_at desc);
create index if not exists office_agent_memory_agent_idx on public.office_agent_memory (tenant_id, agent_id, created_at desc);
create index if not exists office_social_posts_status_idx on public.office_social_posts (tenant_id, status, scheduled_at);
create index if not exists office_approval_requests_status_idx on public.office_approval_requests (tenant_id, status, created_at desc);
create index if not exists office_audit_logs_tenant_idx on public.office_audit_logs (tenant_id, created_at desc);
create index if not exists office_model_usage_tenant_idx on public.office_model_usage (tenant_id, created_at desc);

alter table public.office_agents enable row level security;
alter table public.office_tasks enable row level security;
alter table public.office_task_events enable row level security;
alter table public.office_agent_memory enable row level security;
alter table public.office_integrations enable row level security;
alter table public.office_social_accounts enable row level security;
alter table public.office_social_posts enable row level security;
alter table public.office_social_analytics enable row level security;
alter table public.office_approval_requests enable row level security;
alter table public.office_audit_logs enable row level security;
alter table public.office_model_usage enable row level security;

-- Owner-only RLS: tenant_id must match authenticated user.
do $$
declare t text;
begin
  foreach t in array array[
    'office_agents','office_tasks','office_task_events','office_agent_memory',
    'office_integrations','office_social_accounts','office_social_posts','office_social_analytics',
    'office_approval_requests','office_audit_logs','office_model_usage'
  ] loop
    execute format('drop policy if exists %I_select_own on public.%I', t, t);
    execute format('drop policy if exists %I_insert_own on public.%I', t, t);
    execute format('drop policy if exists %I_update_own on public.%I', t, t);
    execute format('drop policy if exists %I_delete_own on public.%I', t, t);
    execute format('create policy %I_select_own on public.%I for select using (tenant_id = auth.uid())', t, t);
    execute format('create policy %I_insert_own on public.%I for insert with check (tenant_id = auth.uid())', t, t);
    execute format('create policy %I_update_own on public.%I for update using (tenant_id = auth.uid()) with check (tenant_id = auth.uid())', t, t);
    execute format('create policy %I_delete_own on public.%I for delete using (tenant_id = auth.uid())', t, t);
  end loop;
end $$;

comment on table public.office_integrations is 'Non-secret integration config only. Tokens/keys belong in encrypted vault or server-side connector tables.';
comment on table public.office_social_accounts is 'Connected social account metadata only. No access tokens.';
comment on table public.office_model_usage is 'Per-request model usage/cost audit. No prompts or secrets.';
