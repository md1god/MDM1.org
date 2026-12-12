'use strict';
/* Core Code (World) app icon: the installed-app icons must be the gold globe
 * logo the owner supplied, generated at real square sizes — not the old
 * minimal gold mark that used to sit in icon-192/icon-512/apple-touch. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const world = (rel) => path.join(ROOT, 'world', rel);
const read = (rel) => fs.readFileSync(world(rel), 'utf8');

function pngSize(rel) {
  const buf = fs.readFileSync(world(rel));
  assert.equal(buf.subarray(1, 4).toString(), 'PNG', rel + ' must be a PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('the World manifest installs only the new square PNG icons', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  const srcs = manifest.icons.map((i) => i.src);
  assert.deepEqual(srcs, [
    '/world/icon-192.png?v=2',
    '/world/icon-512.png?v=2',
    '/world/icon-maskable-192.png?v=2',
    '/world/icon-maskable-512.png?v=2'
  ]);
  assert.ok(manifest.icons.every((i) => i.type === 'image/png'));
  assert.ok(!srcs.some((s) => /logo\.svg|core-code-emblem|core-code-gold/.test(s)),
    'no legacy SVG/emblem/transparent entries may win the install icon');
  for (const icon of manifest.icons) {
    const [w, h] = icon.sizes.split('x').map(Number);
    const file = icon.src.split('?')[0].replace('/world/', '');
    assert.deepEqual(pngSize(file), { width: w, height: h }, file + ' must really be ' + icon.sizes);
  }
});

test('every shipped World icon file has its declared square dimensions', () => {
  assert.deepEqual(pngSize('icon-192.png'), { width: 192, height: 192 });
  assert.deepEqual(pngSize('icon-512.png'), { width: 512, height: 512 });
  assert.deepEqual(pngSize('icon-maskable-192.png'), { width: 192, height: 192 });
  assert.deepEqual(pngSize('icon-maskable-512.png'), { width: 512, height: 512 });
  assert.deepEqual(pngSize('apple-touch-icon.png'), { width: 180, height: 180 });
  assert.deepEqual(pngSize('favicon-32.png'), { width: 32, height: 32 });
  assert.deepEqual(pngSize('core-code-gold.png'), { width: 768, height: 768 });
});

test('the World page head points every icon slot at the new artwork', () => {
  const html = read('index.html');
  assert.match(html, /rel="manifest" href="\/world\/manifest\.webmanifest\?v=2"/);
  assert.match(html, /rel="icon" type="image\/png" sizes="32x32" href="\/world\/favicon-32\.png\?v=2"/);
  assert.match(html, /rel="apple-touch-icon" sizes="180x180" href="\/world\/apple-touch-icon\.png\?v=2"/);
  assert.match(html, /og:image" content="https:\/\/mdm1\.org\/world\/core-code-emblem\.jpg\?v=2"/);
  assert.doesNotMatch(html, /rel="icon"[^>]*core-code-emblem/);
});

test('SVG logo and share card embed the new logo instead of the old mark', () => {
  assert.match(read('logo.svg'), /data:image\/png;base64,/);
  const card = read('card.svg');
  assert.match(card, /data:image\/png;base64,/);
  assert.match(card, /mdm1\.org\/world/);
});

test('the service worker cache was bumped so installed apps refresh the icon', () => {
  const sw = read('sw.js');
  assert.match(sw, /20261212worldicon2/);
  assert.match(sw, /favicon-32\.png/);
});
