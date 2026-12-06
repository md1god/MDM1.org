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

    await page.goto(base + '/', { waitUntil: 'networkidle' });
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
    assert.equal(await page.locator('.mf-agent').count(), 13);
    assert.match(await page.textContent('.mf-team-count'), /13/);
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
    await secondTab.goto(base + '/', { waitUntil: 'networkidle' });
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
    await mobile.goto(base + '/', { waitUntil: 'networkidle' });
    await mobile.waitForSelector('.mf-nav');
    assert.equal(await mobile.locator('.mf-nav').evaluate((node) => getComputedStyle(node).overflowX), 'auto');
    const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 2, `unexpected horizontal overflow: ${overflow}`);
    await mobileContext.close();

    // At the narrowest supported phone width, selecting a scrolled-to tab must keep it visible after render().
    const tinyContext = await browser.newContext({ viewport: { width: 320, height: 640 } });
    const tiny = await tinyContext.newPage();
    await tiny.goto(base + '/', { waitUntil: 'networkidle' });
    await tiny.waitForSelector('.mf-nav');
    await tiny.click('[data-section="projects"]');
    await tiny.waitForSelector('#createForm');
    await tiny.fill('#pName', 'مشروع شاشة صغيرة');
    await tiny.click('#createForm button[type="submit"]');
    await tiny.waitForSelector('#askForm');
    const teamTab = tiny.locator('[data-section="team"]');
    await teamTab.scrollIntoViewIfNeeded();
    const beforeScroll = await tiny.locator('.mf-nav').evaluate((node) => node.scrollLeft);
    assert.notEqual(beforeScroll, 0, 'team tab should require horizontal navigation at 320px');
    await teamTab.click();
    await tiny.waitForSelector('.mf-team-count');
    const actionButtons = tiny.locator('.mf-top-actions button');
    assert.equal(await actionButtons.count(), 3);
    for (let index = 0; index < await actionButtons.count(); index++) {
      const button = actionButtons.nth(index);
      assert.ok((await button.getAttribute('aria-label') || '').trim(), `top action ${index} needs an accessible name`);
      const targetSize = await button.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return Math.min(rect.width, rect.height);
      });
      assert.ok(targetSize >= 44, `top action ${index} target is smaller than 44px: ${targetSize}`);
    }
    assert.equal(await tiny.locator('.mf-action-label').first().evaluate((node) => getComputedStyle(node).display), 'none');
    assert.ok(await tiny.locator('.mf-nav-hint').isVisible());
    const hintDoesNotCoverNav = await tiny.locator('.mf-nav-hint').evaluate((hint) => {
      const nav = hint.previousElementSibling;
      return hint.getBoundingClientRect().top >= nav.getBoundingClientRect().bottom - 1;
    });
    assert.equal(hintDoesNotCoverNav, true, 'the swipe hint should sit below, not over, the navigation strip');
    const tinyOverflow = await tiny.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(tinyOverflow <= 2, `unexpected horizontal overflow at 320px: ${tinyOverflow}`);

    const firstAgent = tiny.locator('.mf-agent').first();
    const firstAgentSummary = firstAgent.locator('summary');
    assert.equal(await firstAgent.evaluate((node) => node.open), false, 'researcher details start collapsed');
    await firstAgentSummary.focus();
    assert.equal(await firstAgentSummary.evaluate((node) => document.activeElement === node), true, 'native summary should receive keyboard focus');
    await firstAgentSummary.press('Enter');
    assert.equal(await firstAgent.evaluate((node) => node.open), true, 'Enter should open researcher details');

    const afterScroll = await tiny.locator('.mf-nav').evaluate((node) => node.scrollLeft);
    assert.ok(Math.abs(afterScroll - beforeScroll) <= 1, `navigation scroll position changed: ${beforeScroll} -> ${afterScroll}`);
    const activeTabVisible = await tiny.locator('.mf-nav-item[aria-current="page"]').evaluate((button) => {
      const nav = button.closest('.mf-nav');
      const tab = button.getBoundingClientRect();
      const viewport = nav.getBoundingClientRect();
      return tab.left >= viewport.left - 1 && tab.right <= viewport.right + 1;
    });
    assert.equal(activeTabVisible, true, 'selected team tab should remain inside the visible navigation strip');
    await tiny.click('#langToggle');
    assert.equal((await tiny.locator('.mf-nav-hint').textContent()).trim(), 'Swipe horizontally to see more sections');
    await tiny.click('#langToggle');
    await tinyContext.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});

test('Explorer UI: provider connection failure and offline recovery remain explicit', { timeout: 90000 }, async (t) => {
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
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    // Simulate a provider configured before a project was created: its saved key ID
    // must remain the one used after a project becomes active.
    await page.evaluate(async () => {
      const store = await window.MufassirStore.open();
      await store.put('kv', { id: 'mufassir.provider', value: { id: 'provider:openrouter:global', presetId: 'openrouter', type: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'deepseek/deepseek-r1:free', consentSendData: true, enabled: true } });
      await window.MufassirSecrets.setSecret('providerKey:provider:openrouter:global', 'ci-openrouter-key');
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.click('[data-section="projects"]');
    await page.waitForSelector('#createForm');
    await page.fill('#pName', 'Provider key namespace regression');
    await page.click('#createForm button[type="submit"]');
    await page.waitForSelector('#askForm');

    // Saved key lookup must use the provider's saved ID, not silently rebind to this project.
    await page.click('[data-section="settings"]');
    await page.waitForSelector('#testConn');
    await page.waitForFunction(() => document.querySelector('#provPreset').value === 'openrouter');
    let capturedAuthorization = '';
    await page.route('https://openrouter.ai/api/v1/chat/completions', async (route) => {
      capturedAuthorization = route.request().headers().authorization || '';
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content: 'ok' } }] }) });
    });
    await page.click('#testConn');
    await page.waitForSelector('#provResult pre');
    assert.match(await page.textContent('#provResult pre'), /"ok"\s*:\s*true/);
    assert.equal(capturedAuthorization, 'Bearer ci-openrouter-key');
    await page.route('https://openrouter.ai/api/v1/models', async (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [{ id: 'openrouter/active-one' }, { id: 'openrouter/active-two' }] }) }));
    await page.click('#refreshModels');
    await page.waitForFunction(() => document.querySelector('#provResult').textContent.includes('تم جلب'));
    assert.equal(await page.inputValue('#provModel'), 'openrouter/active-one');
    await page.waitForFunction(() => document.querySelector('#testConn').dataset.guardLock !== '1');

    // Provider switching must not retain another provider's model ID.
    await page.selectOption('#provPreset', 'groq');
    assert.equal(await page.inputValue('#provModel'), 'openai/gpt-oss-20b');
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
      // Poll instead of a single fixed wait: precaching the full shell can take
      // longer than a few seconds under parallel test load, and a one-shot
      // controllerchange listener can miss the event if it fires early.
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline) {
        await navigator.serviceWorker.ready;
        if (navigator.serviceWorker.controller) return true;
        await new Promise((resolve) => setTimeout(resolve, 250));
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
    await page.goto(base + '/#pair=' + token, { waitUntil: 'networkidle' });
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
