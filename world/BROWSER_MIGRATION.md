# MDM1 World PWA browser — incremental implementation

The primary product is the installable web application in `world/`. The Windows WebView2 project is optional and is not the primary browser runtime.

## Implemented

- Browser toolbar inside the existing viewer: home, back, forward, reload, address/search, new tab, copy current URL, and open current URL in a separate browser context.
- Address bar accepts HTTPS URLs and sends ordinary search terms to DuckDuckGo.
- URL validation reuses the portal's HTTPS/private-host policy; credentials in URLs and private/local destinations are rejected. The portal's explicitly allow-listed onion destinations retain their existing special handling.
- Internal tab metadata and per-tab address-bar history are saved in local storage and restored after a reload or PWA restart.
- Tab count and per-tab history are bounded (12 tabs, 50 history entries per tab).
- Opening a service from the catalogue creates or reuses a browser tab instead of bypassing the tab model.
- The current tab can be added to or removed from the portal's existing local favorites list.
- The service worker caches the public PWA shell, including `browser.js`, and limits runtime caching to known shell assets and the World entry navigation. It does not intercept third-party origins or cache arbitrary same-origin pages.
- Existing catalogue, custom links, favorites, and recent links remain in the portal's existing local-storage implementation.

## Important browser limitations

- The viewer is still a sandboxed cross-origin iframe, not a Chromium browser engine.
- Sites using `X-Frame-Options` or CSP `frame-ancestors` can refuse embedding. A PWA cannot override those site policies. Use **Open externally** or **Copy** when a site refuses to display.
- A cross-origin iframe does not expose reliable load-error or response-header information to the parent. The UI therefore must not claim it can reliably detect every blocked embed.
- Tabs preserve URL and address-bar history metadata only. They reuse one iframe, so switching tabs reloads content and does not preserve independent cookies/session state, form state, or media playback.
- Back/forward tracks address-bar navigations; it cannot inspect or control the cross-origin page's own internal history.
- Opening externally delegates to the installed browser/OS. It is not an independently managed PWA tab.
- No password manager, download manager, private profile/container, sync, extension support, or Chromium engine is provided. Do not describe this as a full Chrome/Edge/Brave replacement.

## Validation status

The implementation changes are statically reviewed at source level. A successful JavaScript parse, PWA installability audit, browser runtime test, and Android/iOS device test must still be recorded separately before release.
