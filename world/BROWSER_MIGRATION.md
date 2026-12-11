# MDM1 World PWA browser — incremental implementation

The primary product is the installable web application in `world/`. The Windows WebView2 project is optional and is not the primary browser runtime.

## Implemented

- The catalogue launches third-party services as top-level browser tabs; no iframe or embedded browser toolbar is used.
- Address bar accepts HTTPS URLs and sends ordinary search terms to DuckDuckGo.
- Multi-word search phrases are accepted; control characters are rejected before URL construction.
- URL validation reuses the portal's HTTPS/private-host policy; credentials in URLs and private/local destinations are rejected. The portal's explicitly allow-listed onion destinations retain their existing special handling.
- Each service uses the installed browser's native tab handling. The World page remains open while the destination opens separately.
- The current tab can be added to or removed from the portal's existing local favorites list.
- The portal blocks loopback, RFC1918, link-local, and unique-local IPv6 destinations in its shared URL validator; the browser toolbar reuses that validator.
- The service worker requires the core World entry, `pwa.js`, and manifest during installation. It caches optional icons/styles best-effort, limits runtime caching to known shell assets and the World entry navigation, and only serves the HTML shell as an offline fallback for navigation requests. Missing script/style assets return an explicit 503 text response rather than HTML. It does not intercept third-party origins or cache arbitrary same-origin pages. Runtime responses with query strings are not cached, avoiding accidental persistence of token-bearing shell URLs.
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
