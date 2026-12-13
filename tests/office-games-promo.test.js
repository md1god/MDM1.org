'use strict';
/* Office-owned fourth daily post: the games portal pack is built by the
 * office itself (rotating daily hook), independent of the three automated
 * packs in data/daily-promo.json, with its own done-tracking keys. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const promo = fs.readFileSync(path.join(ROOT, 'office/standalone-promo.part.js'), 'utf8');
const shift = fs.readFileSync(path.join(ROOT, 'office/standalone-shift.part.js'), 'utf8');

test('the office builds a daily games pack for the games portal', () => {
  assert.match(promo, /var GAMES_PROMO_URL = 'https:\/\/mdm1\.org\/games\.html';/);
  assert.match(promo, /function gamesPromoItem\(dateStr\)/);
  assert.match(promo, /source: 'office-games'/);
  assert.match(promo, /x: h\.x \+ ' ' \+ GAMES_PROMO_URL/);
  assert.match(promo, /facebook: h\.facebook \+ '\\n\\n' \+ GAMES_PROMO_URL/);
  assert.match(promo, /linkedin: h\.linkedin \+ '\\n\\n' \+ GAMES_PROMO_URL/);
  assert.match(promo, /telegram: h\.telegram \+ '\\n\\n' \+ GAMES_PROMO_URL/);
  assert.match(promo, /instagram: h\.instagram \+ '\\n\\n' \+ GAMES_PROMO_URL/);
});

test('the games copy rotates daily instead of repeating one post', () => {
  const hooksAt = promo.indexOf('var GAMES_PROMO_HOOKS');
  const hooks = promo.slice(hooksAt, promo.indexOf('function gamesPromoItem', hooksAt));
  const names = [...hooks.matchAll(/\{ name: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(names.length >= 7, 'expected at least 7 rotating hooks, got ' + names.length);
  assert.equal(new Set(names).size, names.length, 'hooks must all differ');
  assert.match(promo, /86400000/, 'the hook is chosen by rotating the day number');
});

test('the games pack joins the daily line-up without depending on the automated file', () => {
  assert.match(promo, /function withGamesPromo\(items\)/);
  assert.match(promo, /renderPromo\(m, withGamesPromo\(\(data && data\.items\) \|\| \[\]\), 0\)/);
  assert.match(promo, /renderPromo\(m, \[gamesPromoItem\(\)\], 0\)/);
});

test('games done-tracking never collides with the automated packs', () => {
  assert.match(promo, /item\.source === 'office-games' \? 'games-' : ''/);
  assert.match(promo, /key = \(keyPrefix \|\| ''\) \+ day \+ '\|' \+ pl\.id/);
  assert.match(promo, /key = keyPrefix \+ day \+ '\|' \+ id/);
  assert.match(promo, /منشور الألعاب اليومي من المكتب — مستقل عن الحزم المؤتمتة الثلاث/);
});

test('the shift reminder covers the games post separately', () => {
  assert.match(shift, /postedGames/);
  assert.match(shift, /promo-games/);
  assert.match(shift, /منشور الألعاب الرابع/);
});
