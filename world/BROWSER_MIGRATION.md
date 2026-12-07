# MDM1 Browser — incremental conversion

This branch converts the existing World portal into the first browser-shell iteration while preserving the current World catalogue and Android/Windows projects.

## Implemented in this iteration

- Browser toolbar inside the existing viewer: home, back, forward, reload, address/search field, and new-tab action.
- Address bar accepts HTTPS URLs and sends plain search terms to DuckDuckGo.
- In-session tab strip with create, switch, close, and per-tab URL history for address-bar navigation.
- Website favicons are loaded from the site's domain using Google's public favicon endpoint, with the existing text label retained as fallback.
- Existing custom links, category browsing, local favourites, recent links, and edit/delete behavior remain in the World code.
- Browser chrome is loaded from `/world/browser.js`; the original World logic remains in `index.html`.

## Known limitations — not yet a full browser

- The web viewer is still based on the existing sandboxed iframe. Sites that send X-Frame-Options or CSP frame-ancestors may refuse to render. The existing Android and Windows shells already expose a native direct-WebView/WebView2 fallback button for sites that refuse iframe embedding. In that mode, the native shell owns the page; the embedded web toolbar is not overlaid on the native direct page yet.
- Tabs in this first web iteration track URL/history but reuse the single iframe, so switching tabs reloads a page and does not preserve independent cookies/session state, form state, or media playback. This is not equivalent to Chromium's multi-WebContents tab isolation.
- Back/forward currently tracks address-bar navigations and tab URL changes visible to the host page; it cannot inspect cross-origin page history.
- No password manager, download manager, private profile/container, sync, extension support, Chromium engine, or anti-fingerprinting claim is made.
- Favicon retrieval is a third-party request to Google's favicon service; it may fail or return generic icons. No user-entered credentials are stored.

## Validation

Static inspection only in this change. Run the repository's existing checks and test on Android and Windows before release. Do not describe this iteration as a production-ready or security-audited browser.
