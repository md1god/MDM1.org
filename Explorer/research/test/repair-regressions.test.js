'use strict';
/* Regression guards for the audit repairs: dead return, duplicated boot I/O, unlabeled controls. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

function bootBody(source) {
  const start = source.indexOf('async function boot()');
  assert.ok(start !== -1, 'boot() must exist');
  const end = source.indexOf('\n    } catch (error) {', start);
  assert.ok(end > start, 'boot() must have a closing error handler');
  return source.slice(start, end);
}

test('embedder factory has no unreachable dead return', () => {
  const source = read('embed.js');
  assert.doesNotMatch(source, /^\s*return api;\s*$/m, 'dead return must stay removed');
  assert.match(source, /var api = factory\(util\);/);
});

test('boot restores the workspace and saved provider exactly once before the first paint', () => {
  const boot = bootBody(read('mufassir.js'));
  assert.equal((boot.match(/await restoreWorkspace\(\);/g) || []).length, 1, 'duplicate workspace restore reintroduced');
  assert.equal((boot.match(/store\.get\('kv', 'mufassir\.provider'\)/g) || []).length, 1, 'duplicate provider read reintroduced');
  assert.match(boot, /store\.get\('kv', 'mufassir\.providers'\)/, 'provider list restore must remain');
});

test('research question and external-service key inputs keep accessible names', () => {
  const source = read('mufassir.js');
  assert.match(source, /<textarea id="q"[^>]*aria-label="/, 'research textarea must keep an accessible name');
  assert.match(source, /aria-label="مفتاح ' \+ esc\(sv\.label\)/, 'service key inputs must keep an accessible name');
});

test('sources search, source filter, and project import/restore controls keep accessible names', () => {
  const source = read('mufassir.js');
  assert.match(source, /<input id="kbQ"[^>]*aria-label="[^"]+"/, 'sources search input must have an accessible name');
  assert.match(source, /<select id="kbMode"[^>]*aria-label="[^"]+"/, 'sources search filter must have an accessible name');
  assert.match(source, /<input type="file" id="importFile"[^>]*aria-label="[^"]+"/, 'project import file input must have an accessible name');
  assert.match(source, /<input type="file" id="restoreFile"[^>]*aria-label="[^"]+"/, 'restore-all file input must have an accessible name');
});

test('financial aggregation uses a prototype-free map for user-controlled project names', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'app.js'), 'utf8');
  assert.match(source, /const projects\s*=\s*Object\.create\(null\)/);
  assert.match(source, /esc\(String\(inc\.triggeredAt\|\|''\)\.slice\(0,16\)\)/);
  const researchSource = fs.readFileSync(path.join(__dirname, '..', 'mufassir.js'), 'utf8');
  assert.match(researchSource, /esc\(String\(s\.number\)\)/);
  assert.match(researchSource, /esc\(String\(corpus\.surah_count\)\)/);
});
