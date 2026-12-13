'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function read(rel){ return fs.readFileSync(path.join(__dirname,'..',rel),'utf8'); }

test('openai provider is wired in office config and runtime', () => {
  const cfg = read('office/office-config.js');
  const core = read('office/standalone-core.part.js');
  const model = read('office/standalone-model.part.js');
  const ui = read('office/standalone-ui.part.js');
  const html = read('office/index.html');
  assert.match(cfg, /openai:\s*\{\s*baseUrl:\s*'https:\/\/api\.openai\.com\/v1'\s*\}/);
  assert.match(core, /openaiKey:\s*''/);
  assert.match(core, /monthlyBudgetUsd/);
  assert.match(core, /maxRequestChars/);
  assert.match(model, /function listOpenAiModels/);
  assert.match(model, /monthly_budget_exhausted/);
  assert.match(model, /request_too_long/);
  assert.match(ui, /ocOpenaiKey/);
  assert.match(html, /https:\/\/api\.openai\.com/);
});

test('social AI center panel exists and is not a dead placeholder', () => {
  const html = read('office/index.html');
  const app = read('office/app.js');
  assert.match(html, /data-tab="ai"/);
  assert.match(html, /id="tab-ai"/);
  assert.match(html, /socialPublishBtn/);
  assert.match(app, /renderAiCenter/);
  assert.match(app, /connector_issue_approval_receipt/);
});
