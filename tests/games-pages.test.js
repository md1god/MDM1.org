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

test('the games portal has no privacy-consent gate blocking direct play', () => {
  assert.doesNotMatch(portal, /thirdPartyGamesConsent|manageGamePrivacy|requireThirdPartyGames/);
  assert.doesNotMatch(portal, /حماية الخصوصية/);
  assert.match(portal, /function openGame\(game\) \{\s*\n\s*if \(!game \|\| !game\.url\) return;/);
});
