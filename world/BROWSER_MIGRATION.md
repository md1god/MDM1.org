# MDM1 World PWA browser — incremental implementation

The primary product is the installable web application in `world/`. The Windows WebView2 project is optional and is not the primary browser runtime.

## Implemented

- Browser toolbar inside the existing viewer: home, back, forward, reload, address/search, new tab, copy current URL, and open current URL in a separate browser context.
- Address bar accepts HTTPS URLs and sends ordinary search terms to DuckDuckGo.
- Multi-word search phrases are accepted; control characters are rejected before URL construction.
- URL validation reuses the portal's HTTPS/private-host policy; credentials in URLs and private/local destinations are rejected. The portal's explicitly allow-listed onion destinations retain their existing special handling.
- Internal tab metadata and per-tab address-bar history are saved in local storage and restored after a reload or PWA restart. URLs containing authentication or secret-like query/fragment parameters (for example tokens, authorization codes, session IDs, API keys, or passwords) are excluded from browser-tab history, favorites, recent links, and custom-link storage. Existing local entries are filtered and rewritten at startup so older sensitive URLs are scrubbed from these stores.
- Tab count and per-tab history are bounded (12 tabs, 50 history entries per tab).
- Opening a service from the catalogue creates or reuses a browser tab instead of bypassing the tab model.
- The current tab can be added to or removed from the portal's existing local favorites list.
- The portal blocks loopback, RFC1918, link-local, and unique-local IPv6 destinations in its shared URL validator; the browser toolbar reuses that validator.
- A per-tab history panel lists address-bar navigations newest-first and lets the user reopen a prior entry or clear that tab's history while keeping its current page. Escape closes the panel. The panel can also clear history across all tabs while retaining each open page.
- Tabs expose tab semantics and support keyboard navigation with Left/Right arrows and Home/End. Tab-close controls are separate keyboard-focusable buttons, and arrow-key order follows the RTL layout.
- The service worker requires the core World entry, `browser.js`, `pwa.js`, and manifest during installation. It caches optional icons/styles best-effort, limits runtime caching to known shell assets and the World entry navigation, and only serves the HTML shell as an offline fallback for navigation requests. Missing script/style assets return an explicit 503 text response rather than HTML. It does not intercept third-party origins or cache arbitrary same-origin pages. Runtime responses with query strings are not cached, avoiding accidental persistence of token-bearing shell URLs.
- Existing catalogue, custom links, favorites, and recent links remain in the portal's existing local-storage implementation.

## Native browser navigation and limitations

- Third-party destinations are not embedded. Selecting a catalogue item opens its HTTPS URL in a separate top-level browser tab using native browser navigation, so ordinary site navigation and first-party authentication run outside an iframe.
- Back/forward tracks address-bar navigations; it cannot inspect or control the cross-origin page's own internal history.
- World is a web portal, not a Chromium browser engine. It cannot control native browser tabs, profiles, password manager, extensions, downloads, or sync; those are provided by the user's installed browser.
- The Google sign-in shortcut opens the official Google Accounts page in a top-level tab. It does not itself authenticate the user into MDM1; that requires a separately configured Google OAuth client and server-side callback.

## Validation status

- GitHub Actions successfully parses standalone and inline JavaScript, validates the manifest and icon files, checks the PWA shell assets, and asserts the offline fallback, history controls, and URL safety guards.
- Headless Chromium / Playwright smoke tests pass for multi-word address-bar search, opening the viewer through the World catalogue, tab switching and history navigation, state persistence across reloads, all-tab history clearing, bookmark persistence, sensitive query-parameter exclusion, and offline shell fallback without query-string caching.
- These are automated desktop Chromium tests against a local test server. They are not a full Lighthouse/installability audit or a real Android/iOS installation test; those remain release validation tasks.
