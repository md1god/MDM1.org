'use strict';
/* Professional polish layer: deploy-time meta completion, the shared
 * accessibility script/style, an honest homepage header, and the 404 page. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const injector = read('scripts/inject_menu_and_card.py');
const polishJs = read('js/mdm1-pro-polish.js');
const polishCss = read('css/mdm1-pro-polish.css');
const home = read('index.html');
const menuJs = read('js/mdm1-menu.js');
const authJs = read('js/mdm1-auth-button.js');

test('the deploy injector completes social meta and injects the polish layer once', () => {
  assert.match(injector, /def social_meta\(/);
  assert.match(injector, /def fallback_description\(/);
  assert.match(injector, /def page_url\(/);
  assert.match(injector, /twitter:title/);
  assert.match(injector, /theme-color/);
  assert.match(injector, /apple-touch-icon/);
  assert.match(injector, /mdm1-pro-polish\.css\?v=\{polish_v\[0\]\}/);
  assert.match(injector, /mdm1-pro-polish\.js\?v=\{polish_v\[1\]\}/);
  assert.match(injector, /POLISH_SCRIPT_RE\.sub\(polish_js_tag/);
  assert.match(injector, /extension-mv3\//, 'the browser-extension popup is not a web page and is left alone');
});

test('canonical URLs follow the deploy-time path rewrites', () => {
  const fn = injector.slice(injector.indexOf('def page_url'), injector.indexOf('def fallback_description'));
  assert.match(fn, /languages\//);
  assert.match(fn, /Explorer\//);
  assert.match(fn, /explorer\//);
  assert.match(fn, /index\.html/);
});

test('the polish script adds a skip link and current-page markers without innerHTML', () => {
  assert.match(polishJs, /mdm1-skip-link/);
  assert.match(polishJs, /Skip to main content/);
  assert.match(polishJs, /aria-current/);
  assert.match(polishJs, /noopener/);
  assert.match(polishJs, /noreferrer/);
  assert.match(polishJs, /createElement\('footer'\)/);
  assert.doesNotMatch(polishJs, /innerHTML|eval\(|new Function\(/);
});

test('the currency scrub protects the MD1$ tab verbatim', () => {
  const strip = read('scripts/strip_currency_terms.py');
  assert.match(strip, /TOPCTA_RE/);
  assert.match(strip, /MDM1TOPCTA/);
});

test('the currency scrub drops unpublished sitemap URLs instead of duplicating them', () => {
  const strip = read('scripts/strip_currency_terms.py');
  assert.match(strip, /SITEMAP_URL_RE/);
  assert.match(strip, /SITEMAP_DROP_RE/);
  assert.match(strip, /pages\/\(\?:md1usd\|tokenomics\|ATM\)/);
  assert.match(strip, /text = clean_sitemap\(text\)/);
});

test('the MD1$ top-center tab is injected on every page and styled by the polish layer', () => {
  assert.match(injector, /TOPCTA_HTML = .*md1usd\.com/m);
  assert.match(injector, /TOPCTA_RE\.sub\(TOPCTA_HTML/);
  assert.match(polishCss, /\.mdm1-topcta \{[^}]*position: fixed;/);
  assert.match(polishCss, /\.mdm1-topcta \{[^}]*left: 50%;/);
  assert.match(polishCss, /\.mdm1-topcta,[^}]*mdm1-auth-host/);
});

test('the polish stylesheet covers focus, reduced motion and print', () => {
  assert.match(polishCss, /\.mdm1-skip-link/);
  assert.match(polishCss, /:focus-visible/);
  assert.match(polishCss, /prefers-reduced-motion/);
  assert.match(polishCss, /@media print/);
  assert.match(polishCss, /mdm1-auth-host/);
});

test('the homepage has a real site header, hero actions and no invalid placeholder tag', () => {
  assert.match(home, /class="mdm1-home-header"/);
  assert.match(home, /href="\/apps\/">التطبيقات</);
  assert.match(home, /href="\/academy\/">الأكاديمية</);
  assert.match(home, /class="hero-actions"/);
  assert.match(home, /استكشف التطبيقات/);
  assert.doesNotMatch(home, /<class>/);
  assert.match(home, /aria-controls="mdm1m-panel"/);
  assert.match(home, /id="mdm1m-btn"[^>]*>🏛️<\/button>/, 'menu button keeps its restored round orb shape');
  assert.match(home, /#mdm1m-btn\{[^}]*width:48px; height:48px;[^}]*border-radius:50%/);
});

test('the floating menu hides its panel from keyboard users while closed and marks the current page', () => {
  assert.match(menuJs, /panel\.inert = !open/);
  assert.match(menuJs, /aria-hidden/);
  assert.match(menuJs, /aria-current/);
  assert.match(home, /visibility:hidden/);
  assert.match(home, /min-height:44px/);
});

test('the sign-in button is a round 48px orb like the sound/lang buttons, with a focus ring', () => {
  assert.match(authJs, /\.fab\{[^}]*width:48px;height:48px;border-radius:50%/);
  assert.match(authJs, /\.fab-label\{display:none\}/, 'icon-only round button; the accessible name stays on aria-label');
  assert.match(authJs, /:focus-visible/);
  assert.match(authJs, /prefers-reduced-motion/);
});

test('every site page gets the homepage graphics core at deploy time', () => {
  assert.match(injector, /SITEBAR_HTML/);
  assert.match(injector, /mdm1-sitebar__eye/);
  assert.match(injector, /mdm1-coin/);
  assert.match(injector, /HAS_PARTICLES/);
  assert.match(injector, /\/css\/global\.css/);
  assert.match(injector, /\/css\/pages\.css/);
  assert.match(injector, /\/js\/global\.js/);
  assert.match(injector, /\/js\/pages\.js/);
  assert.match(injector, /core_page = bool\(page_key\) and page_key != "index\.html"/);
  const globalCss = read('css/global.css');
  assert.match(globalCss, /\.mdm1-sitebar\{/);
  assert.match(globalCss, /\.mdm1-coin\{/);
  assert.match(globalCss, /#particles\{/);
  assert.match(globalCss, /\.eye-sep\{/);
  const pagesCss = read('css/pages.css');
  assert.match(pagesCss, /\.card:hover, \.card:focus-within \{[^}]*perspective\(900px\)[^}]*rotateX\(2deg\)/);
  const globalJs = read('js/global.js');
  assert.match(globalJs, /host\.querySelector\('canvas'\)/, 'particles never double-init');
  assert.match(globalJs, /host\.childElementCount/, 'a page that already has its own particles keeps them');
  assert.match(globalJs, /document\.body\.appendChild\(host\)/, 'particles auto-host on pages without a container');
});

test('shared core CSS is injected before page styles and never duplicates a real navbar', () => {
  assert.match(injector, /def insert_early_head\(/);
  assert.match(injector, /def has_site_chrome\(/);
  // A bare <nav> (whitepaper.html) counts as site chrome; the floating menu does not.
  assert.match(injector, /"mdm1m-panel" not in m\.group\(0\)\.lower\(\)/);
  assert.match(injector, /if not has_site_chrome\(text\) and not body_is_app_shell\(text\):/);
  assert.doesNotMatch(injector, /HAS_SITE_HEADER/);
});

test('app-shell pages keep their own full-window layout instead of a site bar', () => {
  assert.match(injector, /def body_is_app_shell\(/);
  assert.match(injector, /not body_is_app_shell\(text\)/);
});

test('the site manifest is a valid homepage PWA manifest with real icon sizes', () => {
  const manifest = JSON.parse(read('site.webmanifest'));
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.ok(manifest.icons.some((i) => i.sizes === '192x192'));
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512'));
});

test('the root 404 page exists, is noindex, and links with absolute paths', () => {
  const page = read('404.html');
  assert.match(page, /<title>الصفحة غير موجودة/);
  assert.match(page, /name="robots" content="noindex,follow"/);
  assert.match(page, /href="\/apps\/"/);
  assert.match(page, /href="\/academy\/"/);
  assert.match(page, /href="\/directory\/"/);
});
