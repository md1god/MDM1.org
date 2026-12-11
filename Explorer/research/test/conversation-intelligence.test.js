'use strict';
/* Regression: fetchMdm1SiteResearch() used to throw "ReferenceError: root is not defined" synchronously
   (the factory never received `root`), so the caller's .catch() was never attached and the chat turn failed. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FILE = path.join(__dirname, '..', '..', 'conversation-intelligence.js');
const SOURCE = fs.readFileSync(FILE, 'utf8');

test('without a browser root the site research resolves with a readable error instead of throwing', async () => {
  const api = require(FILE);
  let pending;
  assert.doesNotThrow(() => { pending = api.fetchMdm1SiteResearch(); });
  assert.ok(pending && typeof pending.then === 'function', 'must return a promise');
  const out = await pending;
  assert.ok(out && typeof out.context === 'string');
});

test('with a browser-like root it fetches the three site pages and returns context', async () => {
  const requested = [];
  const doc = { body: { innerText: '', textContent: '' }, querySelectorAll() { return []; }, querySelector() { return null; } };
  const fakeWindow = {
    location: { origin: 'https://mdm1.org' },
    fetch(url) { requested.push(url); return Promise.resolve({ ok: true, text: () => Promise.resolve('<html></html>') }); },
    DOMParser: function () { this.parseFromString = () => doc; }
  };
  const context = vm.createContext({ window: fakeWindow, console });
  vm.runInContext(SOURCE, context);
  const api = fakeWindow.MDM1ConversationIntelligence;
  assert.ok(api && typeof api.fetchMdm1SiteResearch === 'function');
  const out = await api.fetchMdm1SiteResearch();
  assert.deepStrictEqual(requested.sort(), ['/apps/index.html', '/pages/hub-services.html', '/projects/index.html']);
  assert.ok(out && typeof out.context === 'string');
});
