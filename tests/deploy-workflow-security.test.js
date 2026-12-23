'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'deploy.yml'), 'utf8');

test('GitHub Pages never publishes Atlas private workspace metadata', () => {
  assert.match(workflow, /--exclude='\/atlas\/\.grok\//);
});

test('GitHub Pages deployment is gated by Explorer build, dependency audit, and browser tests', () => {
  assert.match(workflow, /working-directory: Explorer[\s\S]*?npm ci[\s\S]*?npm audit --audit-level=moderate[\s\S]*?npm run test:all[\s\S]*?npm run test:ui/);
  assert.ok(workflow.indexOf('Gate publishing on Explorer checks') < workflow.indexOf('Build a clean static artifact'));
});
