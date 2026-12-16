'use strict';
/* GitHub is a daily-promo channel: the publish button copies the post text
   and opens the repo Pull Requests page, where the owner pastes it into the
   daily promo PR. The pack generator must carry a github text too. */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const ROOT = path.join(__dirname, '..');
const promo = fs.readFileSync(path.join(ROOT, 'office/standalone-promo.part.js'), 'utf8');
const generator = fs.readFileSync(path.join(ROOT, 'scripts/daily_promo.py'), 'utf8');

test('the promo panel lists GitHub Pull Requests as a daily channel', () => {
  assert.match(promo, /\{ id: 'github', name: 'GitHub — Pull Requests', icon: '🐙' \}/);
  assert.match(promo, /if \(id === 'github'\) return 'https:\/\/github\.com\/md1god\/MDM1\.org\/pulls';/);
});

test('GitHub promo text falls back to the LinkedIn/Facebook copy', () => {
  assert.match(promo, /id === 'devto' \|\| id === 'github' \|\| id === 'pinterest'/);
});

test('the daily pack generator requires and appends links to a github text', () => {
  assert.match(generator, /REQUIRED = \["x", "linkedin", "facebook", "telegram", "instagram", "github", "reddit", "offer", "outreach"\]/);
  assert.match(generator, /"github": "%s\\n\\n%s\\n\\nجرّبه مجاناً على mdm1\.org\." % \(t, d\)/);
  assert.match(generator, /for k in \("linkedin", "facebook", "telegram", "instagram", "github", "reddit"\):/);
});
