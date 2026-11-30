# MDM1 Office — official campaign connectors

## Supported publishing destinations

- **Facebook Pages:** Meta OAuth; publishes Page feed text posts and optional image posts from public HTTPS URLs.
- **Instagram Professional accounts:** imported only when returned by a managed Facebook Page; publishes feed image + caption. A public HTTPS image URL is required.
- **Telegram channels/groups:** the configured Telegram bot must be an administrator in the destination; publishes text messages through the Bot API.
- **WhatsApp:** intentionally remains a messaging channel, not a public-post destination.

The initial rollout is restricted server-side to the single configured Office owner UID; it is not open to every signed-in user. The Relay lists accounts for that owner only. Tokens are encrypted at rest with AES-256-GCM. The encryption key and provider credentials remain in Supabase Edge Function secrets. Browser clients receive account labels and IDs only.

## Required Supabase Edge Function secrets

- `OFFICE_CONNECTOR_OWNER_USER_ID`: the exact Supabase Auth UID of the single authorized MDM1 Office owner (first rollout is owner-only; missing or mismatched values deny every connector action).
- `OFFICE_CONNECTOR_ENCRYPTION_KEY`: base64 encoding of exactly 32 cryptographically random bytes.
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

The migration workflow runs when migration files or the migration runner change. Its verification checks that RLS is enabled on the four queue/connector tables, that `anon` and `authenticated` have no direct table privileges, and that the required `SECURITY DEFINER` RPCs exist. A green verification is database evidence only; it does not prove that the Edge Function source has been deployed.

### Deploy the Relay Edge Function

The repository workflow `.github/workflows/deploy-office-relay.yml` deploys only `office-relay`; it does not deploy or prune unrelated functions. To let it deploy:

1. Add the Supabase Management access token as the GitHub Actions repository secret `SUPABASE_ACCESS_TOKEN`. This is **not** the database connection string `SUPABASE_DB_URL`.
2. Keep `OFFICE_AI_OWNER_USER_ID` configured in GitHub Actions. The deploy workflow copies that exact owner UID into Supabase as `OFFICE_CONNECTOR_OWNER_USER_ID` without printing it.
3. Optionally configure `SUPABASE_PROJECT_REF`; otherwise the workflow derives it from `OFFICE_RELAY_URL`.
4. Run **Deploy Office Supabase Relay** from GitHub Actions, or let a change to the Relay/config workflow trigger it. The workflow deploys with gateway JWT verification disabled because the function itself performs route-specific user-JWT, worker-secret, and OAuth-state authentication. It performs a public-key smoke test when `SUPABASE_PUBLISHABLE_KEY` is configured.

If `SUPABASE_ACCESS_TOKEN` is absent, the workflow deliberately skips deployment and reports that prerequisite; a green workflow with the deploy step skipped is **not** evidence that the function was deployed.

### Provider credentials

The deployment workflow does not create Meta or Telegram credentials. Set the required provider secrets in the Supabase Edge Function settings before enabling a destination. Keep one stable `OFFICE_CONNECTOR_ENCRYPTION_KEY`; replacing it after tokens have been stored makes those tokens undecryptable. Verify the deployed callback URL and test first with a private test Page/channel.

## Approval and safety

Each publishing request requires the authenticated user's final confirmation and an `approved: true` flag. The Relay enforces account ownership, supported provider types, content limits, and a unique `intentId` per attempt. An atomic database reservation enforces a rolling 24-hour cap of 10 posts per Facebook/Instagram account and 20 Telegram messages per linked destination. A server-side audit row stores the content hash and provider result, not the campaign body or access token. Reusing an intent ID is rejected. Failed/ambiguous provider outcomes must be checked in the destination before creating a new intent, to avoid duplicate posts.

## Scope limits

This implementation does not claim universal publishing access to every social network. LinkedIn, X, TikTok, YouTube, Pinterest, and other providers require their own official developer apps, permissions, review, and provider-specific publishing flows. They must be added as separate adapters; credentials must never be shared or scraped from browser sessions.
