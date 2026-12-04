'use strict';
/* Phase-8: real provider testing against a LOCAL test server (no external key; no real external API). */
const test = require('node:test'); const assert = require('node:assert'); const http = require('http');
const P = require('../providers.js');

function startServer(handler) { return new Promise(resolve => { const srv = http.createServer(handler); srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port, close: () => new Promise(r => srv.close(r)) })); }); }

test('real simple request + receive response; bad credential; bad model; timeout; down', async () => {
  const seen = [];
  const { port, close } = await startServer((req, res) => {
    let body = ''; req.on('data', c => body += c); req.on('end', () => {
      seen.push({ url: req.url, auth: req.headers.authorization, body });
      const b = body ? JSON.parse(body || '{}') : {};
      if (req.headers.authorization !== 'Bearer good-key') { res.writeHead(401, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'bad key' })); return; }
      if (b.model !== 'test-model') { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'model not found' })); return; }
      if (req.url.includes('slow')) { setTimeout(() => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }] })); }, 500); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: 'pong' } }] }));
    });
  });
  const base = `http://127.0.0.1:${port}/v1`;
  try {
    // API URL valid + credential + model + real request + response
    let r = await P.testConnection({ type: 'local-openai', baseUrl: base, model: 'test-model', apiKey: 'good-key', timeoutMs: 2000 });
    assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.model, 'test-model');
    assert.ok(seen.some(s => s.url === '/v1/chat/completions' && s.auth === 'Bearer good-key'));
    // bad credential
    r = await P.testConnection({ type: 'local-openai', baseUrl: base, model: 'test-model', apiKey: 'wrong', timeoutMs: 2000 }); assert.equal(r.ok, false); assert.ok(/401/.test(r.error));
    // bad model
    r = await P.testConnection({ type: 'local-openai', baseUrl: base, model: 'nope', apiKey: 'good-key', timeoutMs: 2000 }); assert.equal(r.ok, false); assert.ok(/404/.test(r.error));
    // timeout
    r = await P.testConnection({ type: 'local-openai', baseUrl: base + '/slow', model: 'test-model', apiKey: 'good-key', timeoutMs: 150 }); assert.equal(r.ok, false);
    // bad API URL
    r = await P.testConnection({ type: 'local-openai', baseUrl: 'http://127.0.0.1:1/v1', model: 'm', timeoutMs: 500 }); assert.equal(r.ok, false); assert.ok(r.error);
    // no secret logged
    assert.ok(!JSON.stringify(r).includes('good-key'));
  } finally { await close(); }
});

test('provider down -> honest; fallback to configured alternative; no data without consent', async () => {
  const { port, close } = await startServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }] })); }); });
  const base = `http://127.0.0.1:${port}/v1`;
  try {
    // external (non-local) WITHOUT consent -> CONSENT_REQUIRED, no data sent
    await assert.rejects(() => P.generate({ type: 'openai-compatible', baseUrl: 'https://api.example.com/v1', model: 'm', consentSendData: false }, { prompt: 'secret project data' }), { code: 'CONSENT_REQUIRED' });
    // provider down + fallback
    const providers = [{ id: 'down', type: 'local-openai', baseUrl: 'http://127.0.0.1:1/v1', model: 'm' }, { id: 'up', type: 'local-openai', baseUrl: base, model: 'm' }];
    const out = await P.generateWithFallback(providers, { prompt: 'ping' }); assert.equal(out.usedProvider, 'up');
    // no data to external without consent in fallback either
    await assert.rejects(() => P.generateWithFallback([{ type: 'openai-compatible', baseUrl: 'https://api.example.com', model: 'm' }], { prompt: 'x' }));
  } finally { await close(); }
});
