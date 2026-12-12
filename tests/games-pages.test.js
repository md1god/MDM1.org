'use strict';
/* Generated per-game pages (/games/<id>-<slug>.html) must play directly
 * inside mdm1.org: the game iframe is emitted in the page HTML, with no
 * click-to-play button and no privacy-consent gate (owner decision,
 * 2026-12-12, same as the games.html portal). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const gen = fs.readFileSync(path.join(ROOT, 'scripts/build_game_pages.py'), 'utf8');
const portal = fs.readFileSync(path.join(ROOT, 'games.html'), 'utf8');

test('generated game pages embed the game iframe directly, with no play gate', () => {
  assert.doesNotMatch(gen, /getElementById\('pl'\)\.onclick/);
  assert.doesNotMatch(gen, /class="play"/);
  assert.doesNotMatch(gen, /\.gm \.play/);
  assert.match(gen, /<iframe src="\{E\(g\["url"\]\)\}"/);
  assert.match(gen, /sandbox="allow-scripts allow-same-origin/);
});

test('site entry assets predecessors left broken are present and valid', () => {
  // Browsers default-request /favicon.ico; it must exist at the root.
  const ico = fs.readFileSync(path.join(ROOT, 'favicon.ico'));
  assert.equal(ico.subarray(0, 4).toString('hex'), '00000100');
  // games.html fetches i18n/<lang>.json on every load; the files must exist
  // (they 404'd while the code silently fell back to inline copies).
  for (const code of ['ar', 'en', 'fr']) {
    const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', code + '.json'), 'utf8'));
    for (const need of ['dir', 'lang_flag', 'lang_name', 'portal_title']) assert.ok(need in j, code + '.json missing ' + need);
  }
  // /contact/ (trailing slash) returned the 404 page; a noindex stub now
  // forwards it to the real contact page.
  const stub = fs.readFileSync(path.join(ROOT, 'contact/index.html'), 'utf8');
  assert.match(stub, /http-equiv="refresh" content="0; url=\/contact\.html"/);
  assert.match(stub, /name="robots" content="noindex/);
});

test('the games portal has no privacy-consent gate blocking direct play', () => {
  assert.doesNotMatch(portal, /thirdPartyGamesConsent|manageGamePrivacy|requireThirdPartyGames/);
  assert.doesNotMatch(portal, /حماية الخصوصية/);
  assert.match(portal, /function openGame\(game\) \{\s*\n\s*if \(!game \|\| !game\.url\) return;/);
});
