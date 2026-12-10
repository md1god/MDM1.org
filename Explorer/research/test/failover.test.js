const test = require('node:test');
const assert = require('node:assert');
const P = require('../providers.js');
const mk = (id, model, models) => ({ id, type: 'openrouter', model, models, enabled: true });

test('failover: an unreachable provider is skipped without trying its other models', async () => {
  const calls = [];
  const r = await P.generateResilient([mk('A', 'a1', ['a1', 'a2', 'a3']), mk('B', 'b1', ['b1'])], { prompt: 'x' }, {
    call: async (c) => { calls.push(c.id + '/' + c.model); if (c.id === 'A') throw new Error('Failed to fetch'); return { text: 'ok' }; }
  });
  assert.equal(r.text, 'ok'); assert.deepEqual(calls, ['A/a1', 'B/b1']);
});

test('failover: a model-specific failure moves on to the provider\'s next model', async () => {
  const calls = [];
  const r = await P.generateResilient([mk('A', 'a1:free', ['a1:free', 'a2:free', 'a3:free'])], { prompt: 'x' }, {
    call: async (c) => { calls.push(c.model); if (c.model !== 'a3:free') throw new Error('HTTP 429 limit'); return { text: 'ok' }; }
  });
  assert.equal(r.usedModel, 'a3:free'); assert.equal(r.attempts, 3);
});

test('failover: when everything fails the error lists plain-Arabic reasons', async () => {
  await assert.rejects(() => P.generateResilient([mk('A', 'a1', ['a1'])], {}, { call: async () => { throw new Error('Failed to fetch'); } }), (e) => {
    assert.equal(e.code, 'ALL_PROVIDERS_FAILED'); assert.match(e.errors[0].friendly, /تعذّر الاتصال/); return true;
  });
});
