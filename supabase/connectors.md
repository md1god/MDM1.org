# MDM1 Office — official campaign connectors

## Supported publishing destinations

- **Facebook Pages:** Meta OAuth; publishes Page feed text posts and optional image posts from public HTTPS URLs.
- **Instagram Professional accounts:** imported only when returned by a managed Facebook Page; publishes feed image + caption. A public HTTPS image URL is required.
- **Telegram channels/groups:** the configured Telegram bot must be an administrator in the destination; publishes text messages through the Bot API.
- **WhatsApp:** intentionally remains a messaging channel, not a public-post destination.

The initial rollout is restricted server-side to the single configured Office owner UID; it is not open to every signed-in user. The Relay lists accounts for that owner only. Tokens are encrypted at rest with AES-256-GCM. The encryption key and provider credentials remain in Supabase Edge Function secrets. Browser clients receive account labels and IDs only.

## Required Supabase Edge Function secrets

- `OFFICE_CONNECTOR_OWNER_USER_ID`: the exact Supabase Auth UID of the single authorized MDM1 Office owner (first rollout is owner-only; missing or mismatched values deny every connector action).
- `OFFICE_APPROVAL_SIGNING_SECRET`: a long random secret used only by the Relay to sign short-lived publish approvals.
- `OFFICE_CONNECTOR_ENCRYPTION_KEY_V1`: base64 encoding of exactly 32 cryptographically random bytes for version 1.
- `OFFICE_CONNECTOR_ENCRYPTION_KEY_V<N>`: the next versioned 32-byte key, provisioned before rotation.
- `OFFICE_CONNECTOR_ENCRYPTION_KEY_CURRENT_VERSION`: integer key version used for new writes; keep it at `1` until the next key is deployed and verified.
- `OFFICE_CONNECTOR_ENCRYPTION_KEY`: legacy version-1 fallback only; keep one stable `OFFICE_CONNECTOR_ENCRYPTION_KEY` while migrating legacy rows, and do not use it for new deployments.
- `META_APP_ID`, `META_APP_SECRET`.
- `OFFICE_META_REDIRECT_URI`: exact callback URL:
  `https://<project-ref>.supabase.co/functions/v1/office-relay/oauth/meta/callback`
- `META_GRAPH_API_VERSION`: optional, pinned Graph API version (default in code: `v27.0`).
- `OFFICE_APP_URL`: optional post-OAuth return URL (default `https://mdm1.org/office/`).
- `TELEGRAM_BOT_TOKEN` and `OFFICE_TELEGRAM_BOT_USER_ID` (numeric Telegram bot user ID).

Never put these values in `office-config.js`, browser storage, GitHub source, or chat.

## Meta developer setup

1. Create/configure a Meta app and enable the Facebook Login and Instagram Graph API products.
2. Add the exact Relay callback URL above to the Valid OAuth Redirect URIs.
3. Request the least privileges needed for the intended Pages and Instagram publishing workflow: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`.
4. Complete Meta app review / business verification and grant the app the required permissions before production use.
5. The signed-in Google user must match `OFFICE_CONNECTOR_OWNER_USER_ID` and must authorize the Meta account in the OAuth window. Do not remove this allowlist until multi-tenant ownership and billing controls are implemented and reviewed.

## Telegram setup

1. Add the bot to the target channel/group.
2. Promote the bot to administrator with permission to post messages.
3. Set the bot token and numeric bot user ID in Edge Function secrets.
4. In Office, enter the destination chat ID and choose **تحقق واربط قناة Telegram**. The Relay checks the bot's administrator status before saving it.

## Database and deployment

### Database migrations

The Office migration runner includes both:
- `008_office_ai_task_worker.sql` — durable AI task queue and owner-scoped claim/finish RPCs.
- `009_office_official_connectors.sql` — OAuth state, connected accounts, publication ledger, and atomic publish reservation.
- `013_office_connector_key_rotation.sql` — versioned encryption metadata and service-role-only rotation audit.

The migration workflow runs when migration files or the migration runner change. Its verification checks that RLS is enabled on the queue/connector tables, including the key-rotation audit table, that `anon` and `authenticated` have no direct table privileges, and that the required `SECURITY DEFINER` RPCs exist. A green verification is database evidence only; it does not prove that the Edge Function source has been deployed.

### Deploy the Relay Edge Function

The repository workflow `.github/workflows/deploy-office-relay.yml` deploys only `office-relay`; it does not deploy or prune unrelated functions. It applies and verifies migrations `005`, `006`, `008`, and `009` before deploying the Edge Function.

Configure these GitHub Actions repository secrets:

1. `SUPABASE_ACCESS_TOKEN` — Supabase Management access token used by the Supabase CLI. This is **not** the database connection string.
2. `SUPABASE_DB_URL` — the project's direct PostgreSQL connection URL. The migration runner needs it to apply and verify the schema. Keep it private.
3. `OFFICE_AI_OWNER_USER_ID` — the exact UID of the Google-authenticated Office owner. The deploy workflow copies this value into Supabase as `OFFICE_CONNECTOR_OWNER_USER_ID` without printing it.

### Where to create the two deployment secrets

- [Create a Supabase Personal Access Token](https://supabase.com/dashboard/account/tokens). Scope it to **only** the project `fksjltytevcmpjxzamhp`, set an expiry, and grant the minimum project-scoped permissions needed by this workflow: **Project settings (read only)**, **Edge Functions (read and write)**, and **Edge function secrets (read and write)**. Do not choose an account-wide legacy/full-access token. Supabase displays the token only when it is created; store it directly in GitHub and do not paste it into Office, source files, or chat. See the [Supabase PAT permission guide](https://supabase.com/docs/guides/platform/personal-access-tokens).
- [Open this repository's GitHub Actions secrets](https://github.com/md1god/MDM1.org/settings/secrets/actions). Under **New repository secret**, create the exact names above. GitHub's [repository-secret instructions](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets) show the same process.
- `SUPABASE_DB_URL` is the PostgreSQL connection string from the Supabase project's database connection settings. It is separate from the PAT and must not be sent to the frontend. The migration workflow uses it for `psql`; the PAT authenticates the Supabase CLI for Edge Function deployment and secret synchronization.
- `OFFICE_AI_OWNER_USER_ID` is already used by the AI worker. Keep its value identical to the Office owner UID; the deploy job synchronizes it to the Relay allowlist.

After saving the secrets, open [Deploy Office Supabase Relay](https://github.com/md1god/MDM1.org/actions/workflows/deploy-office-relay.yml) and choose **Run workflow**. A successful run must show all of these steps as successful: migration/RLS verification, owner allowlist and provider-secret synchronization, Edge Function deployment, and the public-route smoke test (when `SUPABASE_PUBLISHABLE_KEY` is configured). A green run that skipped deployment steps is not evidence that the Relay is live.

Optional GitHub Actions variables/secrets:
- `SUPABASE_PROJECT_REF`; otherwise the workflow derives it from `OFFICE_RELAY_URL`.
- `SUPABASE_PUBLISHABLE_KEY` (or `SUPABASE_ANON_KEY`) for the post-deploy public-route smoke test.
- `OFFICE_RELAY_URL` only when using a non-default Relay URL.

Then run **Deploy Office Supabase Relay** from GitHub Actions, or let a change to the Relay/config/migration workflow trigger it. The workflow deploys with gateway JWT verification disabled because the function itself performs route-specific user-JWT, worker-secret, owner-allowlist, and OAuth-state authentication.

The two deployment prerequisites are checked in order. If `SUPABASE_ACCESS_TOKEN` is missing, the workflow **fails before connecting to PostgreSQL**. If `SUPABASE_DB_URL` is missing, it **fails before applying any migration**. Neither failure is a successful deployment. After adding both secrets, rerun the workflow and verify its migration, deploy, and smoke-test steps.

### Provider credentials

The deployment workflow can synchronize non-empty connector secrets from GitHub Actions into Supabase. They can also be managed directly in Supabase Edge Function settings. The supported names are `OFFICE_APPROVAL_SIGNING_SECRET`, `OFFICE_CONNECTOR_ENCRYPTION_KEY_V1`, `OFFICE_CONNECTOR_ENCRYPTION_KEY_V<N>`, `OFFICE_CONNECTOR_ENCRYPTION_KEY_CURRENT_VERSION`, the legacy `OFFICE_CONNECTOR_ENCRYPTION_KEY`, `META_APP_ID`, `META_APP_SECRET`, `OFFICE_META_REDIRECT_URI`, optional `META_GRAPH_API_VERSION`, `TELEGRAM_BOT_TOKEN`, `OFFICE_TELEGRAM_BOT_USER_ID`, and optional `OFFICE_APP_URL`. Meta and Telegram credentials are optional until their corresponding provider is configured; the active encryption key and approval signing secret are required for production publishing. For rotation, add the new versioned key first, deploy it, then change `OFFICE_CONNECTOR_ENCRYPTION_KEY_CURRENT_VERSION`; successful publishing decrypts old envelopes and re-encrypts them with the current version. Never overwrite an old key until all account rows have been migrated and a rollback window has passed. Verify the deployed callback URL and test first with a private test Page/channel. Never put provider secrets in browser config, frontend code, or chat.

## Approval and safety

Each publishing request requires the authenticated user's final confirmation and an `approved: true` flag. The browser then requests a short-lived HMAC `approval_receipt`; the Relay binds it to the authenticated user, provider, account, intent, and content hash, and rejects direct or altered sends. `approved: true` alone is insufficient. The Relay enforces account ownership, supported provider types, content limits, and a unique `intentId` per attempt. An atomic database reservation enforces a rolling 24-hour cap of 10 posts per Facebook/Instagram account and 20 Telegram messages per linked destination. A server-side audit row stores the content hash and provider result, not the campaign body or access token. Reusing an intent ID is rejected. Failed/ambiguous provider outcomes must be checked in the destination before creating a new intent, to avoid duplicate posts.

## Scope limits

This implementation does not claim universal publishing access to every social network. LinkedIn, X, TikTok, YouTube, Pinterest, and other providers require their own official developer apps, permissions, review, and provider-specific publishing flows. They must be added as separate adapters; credentials must never be shared or scraped from browser sessions.
