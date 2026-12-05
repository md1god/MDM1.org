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

    // A local provider with a blocked endpoint must report failure, never fake success.
    await page.click('[data-section="settings"]');
    await page.waitForSelector('#testConn');
    await page.selectOption('#provType', 'local-openai');
    await page.fill('#provBase', 'http://127.0.0.1:9/v1');
    await page.fill('#provModel', 'offline-test-model');
    await page.route('http://127.0.0.1:9/**', (route) => route.abort('failed'));
    await page.click('#testConn');
    await page.waitForSelector('#provResult pre');
    const providerResult = await page.textContent('#provResult pre');
    assert.match(providerResult, /"ok"\s*:\s*false/);
    assert.match(providerResult, /error|فشل|Failed|fetch|شبكة|network/i);
    assert.equal(await page.locator('#testConn').isDisabled(), false);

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
