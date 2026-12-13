'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
function read(rel){ return fs.readFileSync(path.join(__dirname,'..',rel),'utf8'); }

test('orchestrator bounded plan API and state exist', () => {
  const domain = read('office/standalone-domain.part.js');
  const api = read('office/standalone-api.part.js');
  const core = read('office/standalone-core.part.js');
  assert.match(core, /orchestrator:\s*\{\s*plans:\s*\[\]/);
  assert.match(domain, /function createOrchestratorPlan/);
  assert.match(domain, /maxModelCalls/);
  assert.match(domain, /budgetUsd/);
  assert.ok(api.includes('/api/orchestrator/plan'));
  assert.ok(api.includes('/cancel'));
  assert.ok(api.includes('/tick'));
});
