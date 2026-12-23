/**
 * Shared LIVE-PREVIEW OAuth client configuration (server-only).
 *
 * The sandbox serves each live preview on a dynamic `https://*.grok-sandbox.com`
 * URL. The broker exposes one shared preview client whose registered redirect
 * pattern is `https://*.grok-sandbox.com/api/auth/oauth2/callback/*`.
 *
 * The client ID is public. Its client secret MUST be injected into the preview
 * process as `GROK_PREVIEW_CLIENT_SECRET`; it is intentionally not stored here.
 * If the platform does not inject that secret, federated auth remains disabled
 * (fail-closed when a persistent database is configured).
 *
 * The broker-side secret must be rotated if it was ever committed to source
 * control. Never add a secret fallback or a literal secret to this file.
 */
export const PREVIEW_CLIENT_ID = "grok_preview";

/** The shared auth broker issuer (OIDC discovery lives under it). */
export const GROK_ISSUER_DEFAULT = "https://auth.grok.me";

/**
 * Host patterns whose callbacks the preview client accepts. Better Auth derives
 * the live preview's real origin from the request host and validates it against
 * this list (wildcard-matched), so the OAuth redirect URI uses the concrete
 * preview host and the broker's registered legacy callback path.
 */
export const PREVIEW_ALLOWED_HOSTS = ["*.grok-sandbox.com"] as const;
