/* ============================================================================
   MDM1 AI Office — public configuration (safe to publish)
   ----------------------------------------------------------------------------
   Nothing secret belongs in this file. The Telegram bot token and the ECDSA
   private key live ONLY in GitHub Actions secrets / the bot runner.
   ========================================================================== */
window.OFFICE_CONFIG = {
  officeName: 'مستكشف Explorer',
  /* Local brand image copied into office/ (public, no secrets). */
  brandImage: 'explorer-card.jpg?v=20261205image1',

  /* Private page gate. The passphrase itself is never stored — only its hash. */
  /* No office password/PIN screen: data stays in this browser (and the encrypted key vault),
     Google sign-in is optional and only used for sync. */
  requireUnlock: false,
  passphraseSalt: 'mufassir',
  passphraseHash: '',

  /* Public half of the key the Telegram bot signs secret tokens with.
     The private half (d) must stay in the bot secret store. */
  publicKeyJwk: {},
  /* Rotated 2026-11-27. Tokens must be short-lived and carry a chat id. */
  tokenTtlHours: 6,
  maxTokenTtlHours: 6,

  /* Browser-local model (the same WebGPU assistant already used on mdm1.org).
     No local service, bridge, or password is needed — weights run in the tab. */
  webllm: { moduleUrl: 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm/+esm' },

  /* Optional Supabase state sync. Endpoint and secret are entered by the user
     in the connection panel; nothing is hardcoded here. */
  sync: { url: '', enabled: false },

  /* Public Supabase Auth settings. The publishable key is safe in a static
     page; it is not a service-role key. Google/email sign-in is an extra
     identity layer for messaging/sync — the office passphrase is still
     required to open the page. */
  auth: {
    enabled: true,
    supabaseUrl: 'https://fksjltytevcmpjxzamhp.supabase.co',
    publishableKey: 'sb_publishable_fFnLwsu5bB3w-WRSsYoPWw_M3iLhDS-',
    redirectTo: ''
  },

  /* Optional outbound messaging through the Supabase Edge relay. Tokens stay
     in Edge Function secrets; only the public function URL is stored here. */
  messaging: {
    relayUrl: '',
    /* Public anon JWT: required by the Supabase function gateway, not a secret.
       It only grants the anon role; model keys stay in Edge Function secrets. */
    anonKey: ''
  },

  /* Explorer secure relay — staging Edge Function. Publishable key is public;
     provider API keys belong only in Supabase Edge Function secrets. */
  explorerRelay: {
    enabled: true,
    url: 'https://jiehqdwohhxsmanxzvat.supabase.co/functions/v1/explorer-relay',
    publishableKey: 'sb_publishable_tBPPHf2SP_CroOKguIVeyw_V0gmEERW'
  },

  /* Provider endpoints. With Explorer relay enabled, supported provider keys
     live in Supabase Edge Function secrets, never in this public config. */
  zen: { baseUrl: 'https://opencode.ai/zen/v1' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1' },

  /* Model lab + quality governance. No secrets live in this file. */
  quality: {
    enabled: true,
    threshold: 70,
    maxRetries: 2,
    note: 'Models are benchmarked and prompt-calibrated before assignment; every proposal is reviewed by a department monitor, auditor and corrector.'
  },

  /* Telegram deep links. Set botUsername once the bot exists (@Name without @). */
  telegram: {
    botUsername: '',
    relayUrl: ''
  },

  /* Official connectors (Phase 2). Only public channel names and handles are
     stored here; tokens remain in Supabase Edge Function secrets. */
  connectors: {
    channels: ['telegram', 'whatsapp', 'facebook', 'instagram'],
    handles: [],
    note: 'الموصلات الرسمية فقط؛ الرموز أسرار خادمية لا تصل المتصفح أو النموذج.'
  },

  storageKey: 'mdm1_mufassir_v1'
};
