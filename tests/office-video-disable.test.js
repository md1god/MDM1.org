import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url);

test('promo video generation cannot run without explicit owner opt-in', () => {
  const script = readFileSync(new URL('scripts/promo_video.py', root), 'utf8');
  assert.match(script, /ALLOW_PROMO_VIDEO/);
  assert.match(script, /owner approval required/);
  const workflow = readFileSync(new URL('.github/workflows/promo-video.yml', root), 'utf8');
  assert.doesNotMatch(workflow, /^\s*schedule:/m, 'no scheduled video runs');
});

test('office promo copy carries no video script', () => {
  const copy = readFileSync(new URL('office/standalone-promo.part.js', root), 'utf8');
  assert.doesNotMatch(copy, /^\s*script:/m);
  assert.doesNotMatch(copy, /سكربت الفيديو/);
  const pack = readFileSync(new URL('scripts/daily_promo.py', root), 'utf8');
  assert.doesNotMatch(pack, /"script"\s*:/, 'the daily pack never generates a video script');
});
