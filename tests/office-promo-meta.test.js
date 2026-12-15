'use strict';
/* One Meta post per day: Instagram, Facebook and Threads share the same post,
   so after one is marked done the others must not offer to publish it again. */
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const src = fs.readFileSync('office/standalone-promo.part.js', 'utf8');
const a = src.indexOf('var PROMO_META_FAMILY');
const b = src.indexOf('function renderPromo');
assert.ok(a > 0 && b > a, 'Meta family source found');
const chunk = src.slice(a, b);

function sandbox() {
  const ctx = {
    esc: (s) => String(s == null ? '' : s),
    promoText: (item, id) => 'text for ' + id,
    JSON, Object, Array, String, Boolean
  };
  vm.createContext(ctx);
  vm.runInContext(chunk + '\nthis.api = { PROMO_META_FAMILY, promoMetaDoneFor, promoBoxes };', ctx);
  return ctx.api;
}

const platforms = [
  { id: 'x', name: 'X', icon: 'X' },
  { id: 'facebook', name: 'فيسبوك', icon: 'F' },
  { id: 'instagram', name: 'إنستجرام', icon: 'I' },
  { id: 'threads', name: 'Threads', icon: 'T' }
];

test('Instagram, Facebook and Threads are one Meta family', () => {
  const api = sandbox();
  assert.deepEqual([...api.PROMO_META_FAMILY], ['facebook', 'instagram', 'threads']);
});

test('before any Meta post every Meta box warns and offers all actions', () => {
  const api = sandbox();
  const html = api.promoBoxes({}, '2026-12-15', { done: {} }, platforms, '');
  assert.equal((html.match(/ميتا تشارك المنشور نفسه/g) || []).length, 3);
  assert.equal((html.match(/data-act="share"/g) || []).length, 4);
  assert.doesNotMatch(html, /منشور ميتا واحد فقط/);
});

test('after Instagram is done, Facebook and Threads cannot publish the same post again', () => {
  const api = sandbox();
  const ps = { done: { '2026-12-15|instagram': '2026-12-15T10:00:00Z' } };
  const html = api.promoBoxes({}, '2026-12-15', ps, platforms, '');
  assert.equal((html.match(/منشور ميتا واحد فقط: نُشر بالفعل على إنستجرام/g) || []).length, 2);
  const fb = html.split('data-p="facebook"')[1].split('data-p="instagram"')[0];
  const th = html.split('data-p="threads"')[1];
  for (const box of [fb, th]) {
    assert.doesNotMatch(box, /data-act="share"/);
    assert.doesNotMatch(box, /data-act="done"/);
    assert.match(box, /data-act="copy"/);
  }
  const x = html.split('data-p="x"')[1].split('data-p="facebook"')[0];
  assert.match(x, /data-act="share"/, 'non-Meta platforms are unaffected');
  assert.equal(api.promoMetaDoneFor(ps, '2026-12-15', '').join(','), 'instagram');
});

test('a Meta post on another day does not block today', () => {
  const api = sandbox();
  const ps = { done: { '2026-12-14|facebook': '2026-12-14T09:00:00Z' } };
  const html = api.promoBoxes({}, '2026-12-15', ps, platforms, '');
  assert.doesNotMatch(html, /منشور ميتا واحد فقط/);
});

test('the games key prefix keeps its own Meta history', () => {
  const api = sandbox();
  const ps = { done: { '2026-12-15|instagram': 'x', 'games-2026-12-15|threads': 'y' } };
  assert.equal(api.promoMetaDoneFor(ps, '2026-12-15', '').join(','), 'instagram');
  assert.equal(api.promoMetaDoneFor(ps, '2026-12-15', 'games-').join(','), 'threads');
});
