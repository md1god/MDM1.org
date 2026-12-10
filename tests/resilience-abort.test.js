'use strict';
/* Regression: a caller-initiated cancel must reject, not resolve as a fake 504. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

function loadResilience() {
  const originalFetch = async () => ({ ok: true, status: 200, text: async () => '{}' });
  const windowObject = {
    fetch: originalFetch,
    location: { href: 'http://127.0.0.1:8787/explorer/', origin: 'http://127.0.0.1:8787' },
    addEventListener() {}
  };
  const documentObject = {
    readyState: 'complete',
    getElementById: () => null,
    querySelector: () => null,
    createElement: () => ({ className: '', style: {}, insertBefore() {}, appendChild() {} }),
    body: { insertBefore() {}, firstChild: null },
    addEventListener() {},
    documentElement: {}
  };
  const previous = { window: global.window, document: global.document };
  global.window = windowObject;
  global.document = documentObject;
  const file = path.join(__dirname, '..', 'Explorer', 'resilience.js');
  delete require.cache[require.resolve(file)];
  require(file);
  return {
    window: windowObject,
    restore() {
      delete require.cache[require.resolve(file)];
      if (previous.window === undefined) delete global.window; else global.window = previous.window;
      if (previous.document === undefined) delete global.document; else global.document = previous.document;
    }
  };
}

test('already-aborted caller signal rejects with AbortError instead of resolving a fake 504', async () => {
  const env = loadResilience();
  try {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      () => env.window.fetch('/api/bootstrap', { signal: controller.signal }),
      (error) => error && error.name === 'AbortError'
    );
  } finally {
    env.restore();
  }
});

test('non-aborted API requests keep working through the wrapper', async () => {
  const env = loadResilience();
  try {
    const response = await env.window.fetch('/api/bootstrap');
    assert.equal(response.status, 200);
    assert.equal(await response.text(), '{}');
  } finally {
    env.restore();
  }
});
