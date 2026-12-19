/* ============================================================================
   MDM1 AI Office — public configuration (safe to publish)
   ----------------------------------------------------------------------------
   Nothing secret belongs in this file. External provider tokens live ONLY in
   server-side secrets; this public configuration contains no credentials.
   ========================================================================== */
window.OFFICE_CONFIG = {
  officeName: 'مستكشف Explorer',
  /* Local brand image copied into office/ (public, no secrets). */
  brandImage: 'explorer-card.jpg?v=20261209image3',

  /* Private page gate. The passphrase itself is never stored — only its hash. */
  /* No office password/PIN screen: data stays in this browser (and the encrypted key vault),
     Google sign-in is optional and only used for sync. */
  requireUnlock: false,
  passphraseSalt: 'mufassir',
  passphraseHash: '',

  /* Browser-local model (the same WebGPU assistant already used on mdm1.org).
     No local service, bridge, or password is needed — weights run in the tab. */
  webllm: { moduleUrl: 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm/+esm' },

  /* Optional Supabase state sync. Endpoint and secret are entered by the user
     in the connection panel; nothing is hardcoded here. */
  sync: { url: '', enabled: false },

  /* Public Supabase Auth settings. The publishable key is safe in a static
     page; it is not a service-role key. Google/email sign-in is an extra
     identity layer for cloud sync and protected relay calls. Local research
     data remains available without signing in; no passphrase gate is enabled. */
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

  /* Provider endpoints. Keys are entered by the user and live only in the
     encrypted browser vault — never in localStorage plaintext or this file. */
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

  /* Official connectors (Phase 2). Only public channel names and handles are
     stored here; tokens remain in Supabase Edge Function secrets. */
  connectors: {
    channels: ['facebook', 'instagram'],
    handles: [],
    note: 'الموصلات الرسمية فقط؛ الرموز أسرار خادمية لا تصل المتصفح أو النموذج.'
  },

  storageKey: 'mdm1_mufassir_v1'
};
