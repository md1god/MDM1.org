'use strict';
/* Playwright UI regression tests for the Explorer research experience. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');

const APP = path.join(__dirname, '..', '..');

function canResolve(name) {
  try { require.resolve(name); return true; } catch (error) { return false; }
}

async function startServer() {
  const port = 25000 + Math.floor(Math.random() * 4000);
  const server = spawn(process.execPath, [path.join(APP, 'bridge', 'mufassir-bridge.js'), '--root', APP, '--port', String(port)], {
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  await new Promise((resolve) => {
    const done = () => resolve();
    server.stdout.on('data', (chunk) => { output += chunk.toString(); if (/X-Mufassir-Token:/.test(output)) done(); });
    server.stderr.on('data', (chunk) => { output += chunk.toString(); });
    setTimeout(done, 8000);
  });
  return { server, base: `http://127.0.0.1:${port}` };
}

test('Explorer UI: navigation, research controls, Quran entry, and mobile layout', { timeout: 90000 }, async (t) => {
  if (process.env.RUN_BROWSER_TESTS !== '1') { t.skip('run npm run test:ui for browser tests'); return; }
  if (!canResolve('playwright')) { t.skip('playwright is not installed; run npm install and npx playwright install chromium'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }

  let browser;
  try {
    browser = await chromium.launch({ headless: process.env.PW_HEADED !== '1', slowMo: process.env.PW_HEADED === '1' ? 80 : 0 });
  } catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const pageErrors = [];
    const browserContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await browserContext.newPage();
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error' && !/referrer-policy|Failed to load resource/i.test(message.text())) pageErrors.push(message.text()); });
    page.on('response', (response) => { if (response.status() >= 400 && !/\/quran\/quran-corpus\.json\.gz\.b64$/.test(response.url())) pageErrors.push(`${response.status()} ${response.url()}`); });

    await page.goto(base + '/research.html', { waitUntil: 'networkidle' });
    await page.waitForSelector('.mf-nav');
    assert.equal(await page.getAttribute('html', 'dir'), 'rtl');
    assert.equal(await page.getAttribute('html', 'lang'), 'ar');

    await page.click('[data-section="projects"]');
    await page.waitForSelector('#createForm');
    await page.fill('#pName', 'اختبار Playwright');
    await page.click('#createForm button[type="submit"]');
    await page.waitForSelector('#askForm');

    // Starter researcher team and MDM1 dark-and-gold design tokens.
    await page.click('[data-section="team"]');
    await page.waitForSelector('.mf-team-count');
    assert.equal(await page.locator('.mf-agent').count(), 17);
    assert.match(await page.textContent('.mf-team-count'), /17/);
    assert.equal(await page.locator(':root').evaluate((node) => getComputedStyle(node).getPropertyValue('--accent').trim()), '#c9a84c');
    assert.equal(await page.locator(':root').evaluate((node) => getComputedStyle(node).getPropertyValue('--bg').trim()), '#050403');
    await page.click('[data-section="research"]');
    await page.waitForSelector('#askForm');

    // Research controls: counter, clear, shortcut, and no accidental network submission.
    await page.fill('#q', 'سؤال اختبار واجهة');
    assert.match(await page.textContent('#researchCharCount'), /\d+ \/ 4000/);
    await page.click('#clearResearchBtn');
    assert.equal(await page.inputValue('#q'), '');
    assert.equal(await page.textContent('#researchCharCount'), '0 / 4000');
    await page.fill('#q', 'تشغيل بالاختصار');
    await page.locator('#q').press('Control+Enter');
    await page.waitForTimeout(150);
    assert.ok(await page.locator('#researchOut').count() === 1);

    // Quran entry remains available and clearly exposes the local-import state.
    await page.click('[data-section="quran"]');
    await page.waitForSelector('h2');
    assert.match(await page.locator('h2').textContent(), /القرآن|المصحف الشريف|Quran/);
    await page.waitForSelector('#quranImportFile');
    assert.equal(await page.locator('#quranImportFile').count(), 1);
    assert.equal(await page.locator('#quranImportFile').getAttribute('type'), 'file');

    // Language switch remains persistent and UI errors are absent.
    await page.click('#langToggle');
    assert.equal(await page.getAttribute('html', 'lang'), 'en');
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.getAttribute('html', 'lang'), 'en');
    assert.deepEqual(pageErrors, []);

    // Two tabs creating their first persistent secrets concurrently must share one
    // IndexedDB encryption key; otherwise one tab can make the other's secret unreadable.
    const secondTab = await browserContext.newPage();
    await secondTab.goto(base + '/research.html', { waitUntil: 'networkidle' });
    await Promise.all([
      page.evaluate(() => window.MufassirSecrets.setSecret('ci.concurrent.secret.a', 'secret-a')),
      secondTab.evaluate(() => window.MufassirSecrets.setSecret('ci.concurrent.secret.b', 'secret-b'))
    ]);
    assert.equal(await page.evaluate(() => window.MufassirSecrets.getSecret('ci.concurrent.secret.a')), 'secret-a');
    assert.equal(await secondTab.evaluate(() => window.MufassirSecrets.getSecret('ci.concurrent.secret.b')), 'secret-b');
    await page.evaluate(() => Promise.all([window.MufassirSecrets.removeSecret('ci.concurrent.secret.a'), window.MufassirSecrets.removeSecret('ci.concurrent.secret.b')]));
    await secondTab.close();

    // Replacing a persisted API key with a session-only key must not resurrect
    // the previous persisted value after the browser session ends.
    const sessionRotation = await page.evaluate(async () => {
      const name = 'ci.session.rotation';
      await window.MufassirSecrets.setSecret(name, 'persisted-value');
      await window.MufassirSecrets.setSecret(name, 'temporary-value', { sessionOnly: true });
      const duringSession = await window.MufassirSecrets.getSecret(name);
      window.MufassirSecrets.clearSession();
      const afterSession = await window.MufassirSecrets.getSecret(name);
      await window.MufassirSecrets.removeSecret(name);
      return { duringSession, afterSession };
    });
    assert.equal(sessionRotation.duringSession, 'temporary-value');
    assert.equal(sessionRotation.afterSession, null);

    await browserContext.close();

    // Mobile navigation is horizontal, usable, and has no document overflow.
    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobile = await mobileContext.newPage();
    await mobile.goto(base + '/research.html', { waitUntil: 'networkidle' });
    await mobile.waitForSelector('.mf-nav');
    assert.equal(await mobile.locator('.mf-nav').evaluate((node) => getComputedStyle(node).overflowX), 'auto');
    const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 2, `unexpected horizontal overflow: ${overflow}`);
    await mobileContext.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});

test('Explorer UI: provider connection failure and offline recovery remain explicit', { timeout: 90000 }, async (t) => {
  if (process.env.RUN_BROWSER_TESTS !== '1') { t.skip('run npm run test:ui for browser tests'); return; }
  if (!canResolve('playwright')) { t.skip('playwright is not installed; run npm install and npx playwright install chromium'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try {
    browser = await chromium.launch({ headless: process.env.PW_HEADED !== '1', slowMo: process.env.PW_HEADED === '1' ? 80 : 0 });
  } catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const fakeJwtForCi = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJjaS11c2VyIiwiYWFsIjoiYWFsMSJ9.signature';
    await page.addInitScript((token) => {
      localStorage.setItem('mdm1_office_v2_auth', JSON.stringify({
        access_token: token, refresh_token: 'ci-refresh', token_type: 'bearer',
        expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600
      }));
    }, fakeJwtForCi);
    const origin = new URL(base).origin;
    await page.route('https://fksjltytevcmpjxzamhp.supabase.co/auth/v1/**', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: {
        'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET,POST,OPTIONS',
        'access-control-allow-headers': 'apikey, authorization, content-type', 'access-control-max-age': '600'
      }});
      if (route.request().url().endsWith('/auth/v1/user')) return route.fulfill({ status: 200, contentType: 'application/json',
        headers: { 'access-control-allow-origin': origin },
        body: JSON.stringify({ id: 'ci-user', email: 'ci@example.com', email_confirmed_at: '2026-01-01T00:00:00Z',
          app_metadata: { provider: 'google', providers: ['google'] }, user_metadata: {} }) });
      return route.continue();
    });
    const relayRequests = [];
    await page.route('https://jiehqdwohhxsmanxzvat.supabase.co/functions/v1/explorer-relay', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: {
        'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST,OPTIONS',
        'access-control-allow-headers': 'apikey, content-type, x-office-jwt, authorization', 'access-control-max-age': '600'
      }});
      const body = route.request().postDataJSON();
      relayRequests.push({ body, headers: route.request().headers() });
      if (body.action === 'test_model_provider') return route.fulfill({ status: 200, contentType: 'application/json',
        headers: { 'access-control-allow-origin': origin },
        body: JSON.stringify({ ok: true, provider: body.provider, model: body.model, latencyMs: 17 }) });
      if (body.action === 'list_models') return route.fulfill({ status: 200, contentType: 'application/json',
        headers: { 'access-control-allow-origin': origin },
        body: JSON.stringify({ models: ['openrouter/active-one', 'openrouter/active-two'] }) });
      return route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': origin },
        body: JSON.stringify({ ok: false, error: 'unexpected relay action' }) });
    });
    await page.goto(base + '/research.html', { waitUntil: 'networkidle' });
    // Simulate a provider configured before a project was created. The API key is
    // deliberately absent from the browser because the server relay owns credentials.
    await page.evaluate(async () => {
      const store = await window.MufassirStore.open();
      await store.put('kv', { id: 'mufassir.provider', value: { id: 'provider:openrouter:global', presetId: 'openrouter', type: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'deepseek/deepseek-r1:free', consentSendData: true, enabled: true } });
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.click('[data-section="projects"]');
    await page.waitForSelector('#createForm');
    await page.fill('#pName', 'Provider key namespace regression');
    await page.click('#createForm button[type="submit"]');
    await page.waitForSelector('#askForm');

    // Server relay must receive only provider/model identifiers; browser API keys never leave the vault.
    await page.click('[data-section="settings"]');
    await page.waitForSelector('#testConn');
    await page.waitForFunction(() => document.querySelector('#provPreset').value === 'openrouter');
    await page.click('#testConn');
    await page.waitForSelector('#provResult pre');
    assert.match(await page.textContent('#provResult pre'), /"ok"\s*:\s*true/);
    assert.equal(relayRequests[0].body.action, 'test_model_provider');
    assert.equal(relayRequests[0].body.provider, 'openrouter');
    assert.equal(relayRequests[0].headers['x-office-jwt'], 'Bearer ' + fakeJwtForCi);
    assert.equal(Object.prototype.hasOwnProperty.call(relayRequests[0].body, 'apiKey'), false);
    assert.equal(relayRequests[0].headers.authorization, undefined);
    await page.click('#refreshModels');
    await page.waitForFunction(() => document.querySelector('#provResult').textContent.includes('اتصال ناجح'));
    assert.equal(await page.inputValue('#provModel'), '');
    assert.ok(await page.locator('#provModel option').evaluateAll(options => options.some(o => o.value === 'openrouter/active-one') && options.some(o => o.value === 'openrouter/active-two')));
    await page.waitForFunction(() => document.querySelector('#testConn').dataset.guardLock !== '1');

    // Provider switching must not retain another provider's model ID.
    await page.selectOption('#provPreset', 'groq');
    assert.equal(await page.inputValue('#provModel'), '');
    await page.selectOption('#provType', 'local-openai');
    await page.fill('#provBase', 'http://127.0.0.1:9/v1');
    await page.locator('#provModel').evaluate((select) => { const option = document.createElement('option'); option.value = 'offline-test-model'; option.textContent = option.value; select.appendChild(option); });
    await page.selectOption('#provModel', 'offline-test-model');
    assert.equal(await page.inputValue('#provType'), 'local-openai');
    assert.equal(await page.inputValue('#provBase'), 'http://127.0.0.1:9/v1');
    assert.equal(await page.inputValue('#provModel'), 'offline-test-model');
    await page.waitForFunction(() => !document.querySelector('#testConn').disabled && document.querySelector('#testConn').dataset.guardLock !== '1');
    await page.locator('#provResult').evaluate((el) => { el.textContent = ''; });
    await page.route('http://127.0.0.1:9/**', (route) => route.abort('failed'));
    await page.click('#testConn');
    await page.waitForSelector('#provResult pre');
    const providerResult = await page.textContent('#provResult pre');
    assert.match(providerResult, /"ok"\s*:\s*false/);
    assert.match(providerResult, /error|فشل|Failed|fetch|شبكة|network/i);
    assert.equal(await page.locator('#testConn').isDisabled(), false);

    const controlled = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return false;
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise((resolve) => {
          const timeout = setTimeout(resolve, 8000);
          navigator.serviceWorker.addEventListener('controllerchange', () => { clearTimeout(timeout); resolve(); }, { once: true });
        });
      }
      return !!navigator.serviceWorker.controller;
    });
    assert.equal(controlled, true, 'service worker must control the page before offline reload');
    // After a successful first load, the local shell remains usable when the network is offline.
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.mf-nav', { timeout: 15000 });
    assert.ok(await page.locator('.mf-nav').count() === 1);
    assert.ok(await page.locator('#langToggle').count() === 1);
    await context.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});

test('Explorer UI: QR pairing deep link opens the confirmation flow on mobile', { timeout: 90000 }, async (t) => {
  if (process.env.RUN_BROWSER_TESTS !== '1') { t.skip('run npm run test:ui for browser tests'); return; }
  if (!canResolve('playwright')) { t.skip('playwright is not installed; run npm install and npx playwright install chromium'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try {
    browser = await chromium.launch({ headless: process.env.PW_HEADED !== '1' });
  } catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const token = 'A'.repeat(43);
    await page.goto(base + '/research.html#pair=' + token, { waitUntil: 'networkidle' });
    await page.waitForSelector('#mufassirCloudSyncPanel');
    await page.waitForSelector('#mufassirCloudSyncPanel .mf-cloud-warning');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('mufassir.pendingPair')), token);
    assert.equal(await page.evaluate(() => location.hash), '');
    assert.equal(await page.locator('#mfSyncGoogle').count(), 1);
    await context.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});


test('Explorer home restores the full office interface and links to the research workspace', { timeout: 90000 }, async (t) => {
  if (process.env.RUN_BROWSER_TESTS !== '1') { t.skip('run npm run test:ui for browser tests'); return; }
  if (!canResolve('playwright')) { t.skip('playwright is not installed; run npm install and npx playwright install chromium'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try { browser = await chromium.launch({ headless: true }); } catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const page = await browser.newPage();
    await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.nav-list');
    assert.ok(await page.locator('.nav-item[data-tab]').count() >= 20);
    assert.equal(await page.locator('#quickApiBtn').count(), 1);
    assert.equal(await page.locator('#oneClickEverythingBtn').count(), 1);
    assert.equal(await page.locator('a[href="research.html"]').count(), 1);
    assert.equal(await page.locator('#tab-chat').count(), 1);
  } finally { await browser.close(); server.kill(); }
});


test('research workspace exposes the shared Office credential bridge without replacing its own UI', { timeout: 90000 }, async (t) => {
  if (process.env.RUN_BROWSER_TESTS !== '1') { t.skip('run npm run test:ui for browser tests'); return; }
  if (!canResolve('playwright')) { t.skip('playwright is not installed'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright unavailable: ' + error.message); return; }
  let browser;
  try { browser = await chromium.launch({ headless: true }); } catch (error) { t.skip('Chromium unavailable: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(base + '/research.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.MDM1Office && typeof window.MDM1Office.getProviderKey === 'function', { timeout: 30000 });
    const state = await page.evaluate(() => ({
      researchNav: !!document.querySelector('.mf-nav'),
      officeNav: !!document.querySelector('.nav-list'),
      emptyKey: window.MDM1Office.getProviderKey('groq')
    }));
    assert.equal(state.researchNav, true);
    assert.equal(state.officeNav, false);
    assert.equal(state.emptyKey, '');
    assert.deepEqual(pageErrors, []);
  } finally { await browser.close(); server.kill(); }
});
