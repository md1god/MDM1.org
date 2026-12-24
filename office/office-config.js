/* ============================================================================
   MDM1 AI Office — public configuration (safe to publish)
   ----------------------------------------------------------------------------
   Nothing secret belongs in this file. The Telegram bot token and the ECDSA
   private key live ONLY in GitHub Actions secrets / the bot runner.
   ========================================================================== */
window.OFFICE_CONFIG = {
  officeName: 'Core CEO',
  /* Local brand image copied into office/ (public, no secrets). */
  brandImage: 'app-logo.webp?v=20261224pwa211',

  /* Private page gate. The passphrase itself is never stored — only its hash. */
  /* No office password/PIN screen: data stays in this browser (and the encrypted key vault),
     Google sign-in is optional and only used for sync. */
  requireUnlock: false,
  passphraseSalt: 'mdm1-office-v1',
  passphraseHash: '7c5834f40beea2e6f5ac436904499a9d1e9d65431fe0cb0e4e229c3941c1d9f9',

  /* Public half of the key the Telegram bot signs secret tokens with.
     The private half (d) must stay in the bot secret store. */
  publicKeyJwk: {
    kty: 'EC',
    crv: 'P-256',
    x: 'a964y_u4EP3GQmGwd1yx45WYtVAYfDbIl2CbSG7brmg',
    y: 'zr8aQFDHSgMQCQkcp6Ca5grJN3ktsXRJrUAImza_uNE'
  },
  /* Rotated 2026-11-27. Tokens must be short-lived and carry a chat id. */
  tokenTtlHours: 6,
  maxTokenTtlHours: 6,

  /* Browser-local model (the same WebGPU assistant already used on mdm1.org).
     No local service, bridge, or password is needed — weights run in the tab. */
  webllm: { moduleUrl: 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm/+esm' },

  /* Cloudflare Worker relay (office-relay-worker/), deployed 2026-12-15.
     sync.relayUrl is the shipped default relay endpoint: fresh devices get it
     from here, and saved settings with an empty relayUrl adopt it on load
     (see standalone-core.part.js). The deleted 2026-12-06 Supabase default is
     cleared on load and never shipped. */
  sync: { url: '', relayUrl: 'https://office-relay.dido599999.workers.dev', enabled: false },

  /* Vault device-recall: after the first unlock on a device, the vault key
     (a non-extractable CryptoKey in IndexedDB, never plaintext) is remembered
     so updates/reloads do not ask for the vault password and provider keys
     again. The owner can turn this off anytime from the connection panel
     (تذكّر الخزنة على هذا الجهاز). */
  vault: { rememberDevice: true },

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

  /* Outbound messaging + account actions go through the same Cloudflare
     Worker relay as state sync (office-auth.js reads messaging.relayUrl).
     Tokens stay in Worker secrets; only the public worker URL is stored here.
     The old Supabase Edge relay was deleted 2026-12-06; office-auth.js clears
     that exact dead URL if a stale config still carries it. */
  messaging: {
    relayUrl: 'https://office-relay.dido599999.workers.dev',
    /* Public anon JWT: required by the Supabase function gateway, not a secret.
       It only grants the anon role; model keys stay in Edge Function secrets. */
    anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZrc2psdHl0ZXZjbXBqeHphbWhwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIxMTgxMTEsImV4cCI6MjA5NzY5NDExMX0.nSgcMvEI4fjtKArc-1y7DkX_04kvclg8LCm3PahsiII'
  },

  /* Provider endpoints. Keys are entered by the user and live only in the
     encrypted browser vault — never in localStorage plaintext or this file. */
  zen: { baseUrl: 'https://opencode.ai/zen/v1' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1' },
  openai: { baseUrl: 'https://api.openai.com/v1' },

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

  storageKey: 'mdm1_office_v2'
};
