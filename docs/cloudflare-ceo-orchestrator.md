# MD1 Office — Cloudflare CEO Orchestrator (Free tier)

> Status: **code + tests, not deployed.** Nothing in this document authorizes
> creating Cloudflare resources, applying migrations to production Supabase,
> or publishing a Worker. Deployment requires the owner's explicit approval
> after the separate checklist at the end of this file.

## 1. Verified account limits (read-only dashboard inspection, 2026-12-13)

Inspected in the owner's Cloudflare dashboard (Edge, signed in). No resources
were created during the inspection.

| Item | Verified value |
|---|---|
| Account | "Default account" (`Dido599999@gmail.com's Account`), ID in dashboard URL |
| Current Workers plan | **Free — $0 — "Current plan"** |
| Workers requests | 100,000 / day |
| Workers CPU time | 10 ms per request (max per invocation) |
| Subrequests per request | 50 |
| Number of Workers | 100 |
| **Cron Triggers per account** | **5** (this design uses 1) |
| Durable Objects (Free) | 100,000 requests/day, 13,000 GB-s/day, SQL 5M rows read/day, 100k rows written/day, 5 GB stored |
| Queues (Free) | Standard operations: 10,000 / day included (dashboard showed 0 used, no queues exist) |
| Existing Workers | `mdm1-security-headers` (route `mdm1.org/*`), `3`, `4`, `astro-blog-starter-template`, Pages project `mdm1-site` |
| Existing Queues / Durable Objects | None |

Classification:

- **Fully free within limits:** Workers requests (100k/day), Cron Triggers
  (5/account), Workers Builds (3,000 min/month).
- **Free within small daily caps (overage would error, not bill, on Free):**
  Durable Objects requests/SQL, Queues operations (10k/day).
- **Paid / not available on Free:** Containers, Logpush, KV-backend Durable
  Objects read/write units, Email Sending.
- **Decision:** use **Workers + Cron only**, with PostgreSQL (existing
  Supabase) as the durable queue. Cloudflare Queues would add a second queue
  system capped at 10k ops/day; Durable Objects are unnecessary because
  PostgreSQL `FOR UPDATE SKIP LOCKED` already provides atomic claims. One
  Cron trigger per minute = 1,440 invocations/day, far below the Free cap.
  The 10 ms Free CPU limit matters: the worker does only small JSON/RPC work
  between awaits (network waits are not CPU), processes at most
  `OFFICE_CEO_MAX_TASKS_PER_TICK` (default 3, max 5) steps sequentially, and
  fails closed into bounded retries if an invocation is ever CPU-killed.

## 2. Architecture

```
Browser (Office, local orchestrator MVP — unchanged)
  |  owner approves a plan once (future wiring: office_ceo_enqueue_plan RPC)
  v
Supabase PostgreSQL  (source of truth)
  office_ceo_plans / office_ceo_steps   <- durable CEO queue (migration 032)
  office_approval_requests              <- hash-bound, single-use approvals
  office_budget_* (030/031)             <- atomic budget ledger RPCs
  |  every minute
  v
Cloudflare Worker mdm1-office-ceo (cron "* * * * *")
  1. office_ceo_worker_heartbeat (upsert health row)
  2. office_ceo_recover_expired (expired leases -> queued or dead_letter)
  3. office_ceo_claim_steps (atomic lease, dependencies must be completed)
  4. per step: heartbeat -> approval gate -> office_reserve_budget_service
     -> provider call (server-side) -> office_settle_budget_service
     -> office_ceo_complete_step / office_ceo_fail_step (backoff or DLQ)
```

Separation of concerns: `office_ai_task_queue` + Supabase `office-worker`
continue to handle AI text drafts exactly as before. CEO plan steps live in
their own tables and never mix with draft tasks.

### Safety invariants (enforced in SQL/worker code, never by the model)

- Tenant is always derived server-side (`auth.uid()` for user RPCs,
  `service_role` check for worker RPCs) — never from step payloads.
- A step runs only when its plan is approved/queued/running and every
  dependency is `completed`.
- Sensitive steps (`requires_approval`) stop at `office_ceo_wait_approval`:
  an approval row is created with payload hash, nonce, target account,
  recipient and expiry. No budget is reserved and no provider is called.
- Approval consumption (`office_ceo_approve_step`) verifies owner, expiry,
  payload hash (approval **and** step), nonce and step binding, exactly
  once. Any content/account/recipient change invalidates the approval.
- Budget: reserve (atomic, migration 031 service RPC with request
  fingerprint) **before** the provider call; settle with actual usage cost
  when the provider/price config provides it, otherwise settle the declared
  estimate with `estimated: true` in metadata; release only on definite
  provider failure. Provider **timeouts keep the reservation** and
  dead-letter the step for human reconciliation (unknown outcome).
- Idempotency: enqueue key per tenant, deterministic reservation ID per
  step attempt (`ceo:<step>:attempt:<n>`), lease-matched complete/fail,
  unique step/plan IDs. Replays cannot double-execute a completed step.
- Recovery: expired leases are requeued (or dead-lettered when attempts are
  exhausted) by `office_ceo_recover_expired` at every tick; dead-lettered
  steps fail their plan instead of looping.
- The worker's `fetch` handler returns 404 for every path — there is no
  unauthenticated execution endpoint. Secrets live only as Cloudflare
  Secrets (`SUPABASE_SERVICE_ROLE_KEY`, `CEO_PROVIDER_API_KEY`) and are
  redacted from every error string the worker emits.

## 3. Local development and tests

```bash
# Worker logic (mocked Supabase RPCs + mock provider, no network/keys):
node --test tests/office-ceo-worker.test.js

# Queue SQL (requires PostgreSQL 17; in CI this runs in a service container):
psql -v ON_ERROR_STOP=1 -f tests/office-cloud-budget-ledger-setup.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/029_office_ai_control_plane.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/030_office_cloud_budget_ledger.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/031_office_cloud_budget_ledger_hardening.sql
psql -v ON_ERROR_STOP=1 -f supabase/migrations/032_office_ceo_cloud_queue.sql
psql -v ON_ERROR_STOP=1 -f tests/office-ceo-queue.integration.sql

# Worker locally (mock provider default; no secrets needed for mock RPCs):
npx wrangler dev --config edge/wrangler.ceo.toml
```

Configuration (non-secret `[vars]` in `edge/wrangler.ceo.toml`):
`SUPABASE_URL` (project ref `fksjltytevcmpjxzamhp`), `OFFICE_CEO_WORKER_ID`,
`OFFICE_CEO_PROVIDER_MODE` (`mock` default), `CEO_PROVIDER_BASE_URL`,
`CEO_PROVIDER_MODEL`, `CEO_ESTIMATE_USD_PER_CALL`, optional per-1K-token
prices for exact settlement. Secrets via `wrangler secret put` only.

## 4. Deployment checklist (requires explicit owner approval)

1. Apply migrations 029–032 to a **test** Supabase project; run the
   integration SQL; verify RLS/tenant isolation with two test users.
2. `npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY` and provider key.
3. Set `OFFICE_CEO_PROVIDER_MODE=openai-compatible` and provider vars.
4. `npx wrangler deploy --config edge/wrangler.ceo.toml` (creates the
   Worker + 1 Cron Trigger; no Queues, no Durable Objects, no routes).
5. Enqueue one test plan; close the browser; confirm completion in
   `office_ceo_steps` and budget rows in `office_budget_reservations`.
6. Rollback: `wrangler delete` the Worker (Postgres queue and ledger data
   remain untouched) or set the provider mode back to `mock`.

Monitoring: `office_ceo_workers.last_heartbeat`, step statuses
(`queued/running/waiting_approval/dead_letter`), Cloudflare Worker logs
(counts only — the worker never logs secrets or step payloads).

## 5. Known limitations / next steps

- The Office orchestrator now has a Local/Cloud mode selector in the AI
  center. Default remains **Local** (in-tab runner, unchanged behavior).
  In **Cloud** mode, approving a plan calls `office_ceo_enqueue_plan`
  (migration 032) with the signed-in user's JWT and limits taken from
  settings (`monthlyBudgetUsd`, `dailyBudgetUsd`, plan retry/step/call
  limits); the local runner then stays out of that plan's way. If cloud
  enqueue fails (signed out, offline, migrations not applied in the target
  environment yet), the plan records `cloudStatus=enqueue_failed` with the
  error and falls back to the local runner — visible in the plan card.
  Still pending: cloud approval consumption UI for sensitive steps and a
  test-environment deployment to prove browser-closed execution.
- Provider credentials in this worker are deployment-level secrets
  (single-owner mode). Per-tenant keys (`office_user_keys`, as used by the
  Supabase `office-worker`) require a separate reviewed design before any
  tenant's keys are readable from Cloudflare.
- External-effect steps (real publishing/sending) are intentionally not
  executed by this worker version; approval-gated connector execution stays
  with the existing official connectors after a consumed approval.
- Estimated settlement is used when a provider returns no cost; it is
  marked `estimated: true` and must not be presented as exact spend.
