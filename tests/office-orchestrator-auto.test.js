'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const path=require('path');
function read(rel){ return fs.readFileSync(path.join(__dirname,'..',rel),'utf8'); }
test('orchestrator has local autonomous runner hooks', () => {
  const api = read('office/standalone-api.part.js');
  const domain = read('office/standalone-domain.part.js');
  assert.match(api, /function scheduleOrchestratorRun/);
  assert.match(api, /runOrchestratorAutonomously/);
  assert.match(api, /pollOrchestratorPlans/);
  assert.match(domain, /autoRun/);
  assert.match(api, /scheduleOrchestratorRun\(_p\.id/);
});
