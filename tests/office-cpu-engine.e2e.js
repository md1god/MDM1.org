#!/usr/bin/env node
/* Real end-to-end check of the Office CPU engine: loads /office/ with WebGPU
 * removed, downloads the real model and asks questions through the real chat
 * API. Needs internet (jsDelivr + Hugging Face) and playwright.
 *   MODEL=qwen|smol node tests/office-cpu-engine.e2e.js
 */
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const MODEL = process.env.MODEL || 'qwen';
const MODEL_ID = MODEL === 'qwen' ? 'onnx-community/Qwen2.5-0.5B-Instruct' : 'HuggingFaceTB/SmolLM2-135M-Instruct';
const MODEL_DIR = path.join(ROOT, 'tests', '.models', ...MODEL_ID.split('/'));
if (!fs.existsSync(path.join(MODEL_DIR, 'config.json'))) throw new Error('Real model files missing: ' + MODEL_DIR + '. Run hf download before this test.');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

(async () => {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    const file = url.startsWith('/models/')
      ? path.join(ROOT, 'tests', '.models', url.slice('/models/'.length))
      : path.join(ROOT, url.endsWith('/') ? url + 'index.html' : url);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  }).listen(0, '127.0.0.1');
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 300)); });
  await page.addInitScript((model) => {
    Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined });
    Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 8 });
    window.__model = model;
    window.__MDM1_CPU_TEST_LOCAL_MODELS = true;
  }, MODEL);
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/office/`);
    await page.waitForFunction(() => window.MDM1Office, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    const started = Date.now();
    const loaded = await page.evaluate(async () => {
      window.MDM1Office.settings.cpuModel = window.__model;
      return window.MDM1Office.ensureBrowserEngine();
    });
    console.log('load:', JSON.stringify(loaded), `${Math.round((Date.now() - started) / 1000)}s`);
    assert.equal(loaded.ok, true);
    assert.equal(loaded.engine, 'cpu-wasm');
    const questions = MODEL === 'qwen'
      ? ['ما هي عاصمة مصر؟', 'What is 2 + 2?']
      : ['What is the capital of France?', 'Name one color.'];
    const replies = [];
    for (const question of questions) {
      const t = Date.now();
      const reply = await page.evaluate(async (message) => {
        window.MDM1Office.settings.mode = 'local';
        const res = await fetch('/api/chat/direct', { method: 'POST', body: JSON.stringify({ agentId: 'accountant', message }) });
        return (await res.json()).reply;
      }, question);
      console.log(`Q: ${question}\nA (${reply.mode}, ${reply.model}, ${Math.round((Date.now() - t) / 1000)}s): ${reply.text}\n`);
      assert.equal(reply.mode, 'live');
      assert.ok(reply.text.trim().length > 0);
      replies.push(reply.text);
    }
    assert.notEqual(replies[0], replies[1], 'different questions must produce different generated replies');
    console.log('CPU engine end-to-end passed for', MODEL);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
