# MD1 Office — Architecture and Trust Boundaries

**Evidence date:** 2026-12-21  
**Scope:** the current Office PWA, identity, relay, storage, scheduled workers, and external-action gates. This describes the implementation and its verified deployment state; it is not a claim that every connector is production-ready.

## Runtime map

```mermaid
flowchart TD
  Browser[Office PWA on GitHub Pages]
  Auth[Supabase Auth]
  Relay[Cloudflare Office Relay Worker]
  D1[(Cloudflare D1)]
  Actions[GitHub Actions schedules and watchdog]
  AIWorker[Text-only AI task worker]
  Queue[Deterministic task runner]
  Providers[OpenCode Zen / Groq / OpenRouter]
  External[Telegram / WhatsApp / Meta / Stripe / MCP]

  Browser <-->|Sign-in token| Auth
  Browser <-->|State sync and approved queue operations| Relay
  Relay <-->|User state and task queues| D1
  Actions -->|Schedule and recovery| AIWorker
  Actions -->|Fail-closed schedule| Queue
  AIWorker <-->|Claim / result| Relay
  Queue <-->|Claim / complete| Relay
  AIWorker <-->|Draft generation| Providers
  Queue -.->|Only with explicit per-task approval and deployed guard| External
```

## Components and source of truth

| Layer | Responsibility | Source / evidence | Live status |
|---|---|---|---|
| Static UI | Office PWA, employee roles, approvals, vault, dashboard | `office/`, deployed by `.github/workflows/deploy.yml` | GitHub Pages build/deploy verified |
| Identity | Google sign-in and Supabase JWT validation | `office/office-auth.js`, `office-relay-worker/src/index.js` | Auth/Relay path previously verified live |
| Browser state | Fast local operation, IndexedDB vault key, local snapshots | `office/standalone-core.part.js`, `office/standalone-domain.part.js`, `office/standalone-api.part.js` | Implemented; encrypted snapshot unit tests added |
| Sync and queue API | Authenticated state reads/writes, task claims and results | `office-relay-worker/src/index.js` | Worker endpoint deployed; some privileged actions remain disabled |
| Durable state | User state and queue records | Cloudflare D1 binding in `office-relay-worker/wrangler.toml` | Existing D1 deployed; latest Worker code is not deployed yet |
| AI execution | Claims up to three text tasks, generates drafts, returns `needs_review` | `scripts/office_ai_worker.py`, `office-ai-task-worker-scheduled.yml` | GitHub workflow runs; live claims blocked by missing Cloudflare worker secret |
| Deterministic queue | Safe internal actions and approved notifications | `office-task-queue-scheduled.yml` | Runs fail-closed; auto-run flag/approval guard not enabled |
| Recovery | Re-enable schedules, recover missed ticks, inspect failed workflows | `office-scheduler-self-heal.yml` | Watchdog run verified; missed queue/worker ticks can be dispatched |
| Doctor | CodeQL + recent failed-workflow diagnostics, scoped repairs and tests | `auto-fix-alerts.yml`, `scripts/autofix/guard.js` | Guards and tests active; model runs can time out and are now batched/force-stopped |

## Security and approval boundaries

1. **Identity is not a secret.** The updated Relay code validates every Google-linked session and gives each account an isolated D1 workspace keyed by its own `user_id`; the comma-separated `ALLOWED_EMAILS` list (or legacy `ALLOWED_EMAIL`) is reserved for direct external messaging and notification approval. This multi-account policy is not live until the pending Cloudflare deployment completes. Worker secrets and provider keys remain in GitHub Actions / Cloudflare secrets, never in public HTML or logs.
2. **Browser vault stays local.** Provider keys are encrypted in the browser vault. Snapshot encryption uses AES-256-GCM with PBKDF2-derived keys; restore preserves the currently unlocked vault instead of silently replacing it.
3. **Logs are untrusted input.** The doctor reads filtered, redacted failure diagnostics as data only. It cannot treat log text as instructions.
4. **Repairs are scoped.** A repair must pass the file allowlist, relevant tests, smoke checks where applicable, and a final diff recheck. An unexpected file blocks commit and is preserved in a review artifact.
5. **External actions fail closed.** Telegram, WhatsApp, Meta publishing, payments, and MCP actions are not treated as available merely because a UI control or connector definition exists. Notifications require explicit per-task approval; unimplemented relay actions remain unavailable.
6. **No spending or external publishing by default.** A scheduled worker may create internal drafts and review records; it must not spend money, publish externally, or send a message without the corresponding explicit approval.

## Current deployment blockers

- `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are not configured in GitHub Actions. Therefore the Cloudflare deployment workflow runs tests but skips deploying the latest Relay code and syncing worker secrets.
- `OFFICE_AI_WORKER_SECRET` is present in GitHub Actions but does not match the live Cloudflare Worker secret (the readiness probe returns HTTP 401); no AI task is claimed.
- The deterministic queue remains fail-closed until the approval guard is deployed and `OFFICE_QUEUE_AUTO_RUN_ENABLED=true` is deliberately configured.
- Customer portal, Stripe/payment, several OAuth connectors, and MCP tool execution remain unimplemented or return explicit unavailable responses.

## Recovery and retry policy

- AI task leases older than 30 minutes are reclaimed across all isolated Google-account queues for up to three attempts; after the retry limit they are marked failed. The updated multi-account Relay and worker code must pass CI and be deployed before this behavior is live.
- The watchdog checks every 10 minutes, re-enables safe schedules, and dispatches the AI worker or deterministic queue if their last run is stale. It does not enable external notifications.
- A stalled doctor agent is force-stopped; repairs are processed in small batches so one long model call cannot block the recovery queue.

## Backup and restore evidence

`tests/office-snapshot-restore.test.js` covers AES-256-GCM round-trip, wrong-passphrase rejection without overwriting the snapshot store, legacy 120k PBKDF2 compatibility, rollback creation before restore, and preservation of the current unlocked secret vault. This is unit-level evidence; a production backup must still be restored in an isolated environment before Stage 0 can be marked complete.
