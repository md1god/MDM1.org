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

Apply `supabase/migrations/009_office_official_connectors.sql`, then deploy the updated `office-relay` Edge Function. Do not enable the UI in production until both steps succeed and the secrets are present. Verify the deployed callback URL and test first with a private test Page/channel.

## Approval and safety

Each publishing request requires the authenticated user's final confirmation and an `approved: true` flag. The Relay enforces account ownership, supported provider types, content limits, and a unique `intentId` per attempt. An atomic database reservation enforces a rolling 24-hour cap of 10 posts per Facebook/Instagram account and 20 Telegram messages per linked destination. A server-side audit row stores the content hash and provider result, not the campaign body or access token. Reusing an intent ID is rejected. Failed/ambiguous provider outcomes must be checked in the destination before creating a new intent, to avoid duplicate posts.

## Scope limits

This implementation does not claim universal publishing access to every social network. LinkedIn, X, TikTok, YouTube, Pinterest, and other providers require their own official developer apps, permissions, review, and provider-specific publishing flows. They must be added as separate adapters; credentials must never be shared or scraped from browser sessions.
