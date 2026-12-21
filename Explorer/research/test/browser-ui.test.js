'use strict';
/* Playwright UI regression tests for the Explorer research experience. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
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
  const ready = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 8000);
    const done = (ok) => { clearTimeout(timer); resolve(ok); };
    server.stdout.on('data', (chunk) => { output += chunk.toString(); if (/X-Mufassir-Token:/.test(output)) done(true); });
    server.stderr.on('data', (chunk) => { output += chunk.toString(); });
    server.on('exit', () => done(false));
  });
  if (!ready) { try { server.kill(); } catch (error) {} throw new Error('bridge did not start: ' + output.slice(0, 800)); }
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
    const browserContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'dark' });
    const page = await browserContext.newPage();
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error' && !/referrer-policy|Failed to load resource/i.test(message.text())) pageErrors.push(message.text()); });
    page.on('response', (response) => { if (response.status() >= 400 && !/\/quran\/quran-corpus\.json\.gz\.b64$/.test(response.url())) pageErrors.push(`${response.status()} ${response.url()}`); });

    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForSelector('.mf-nav');

    // The structural position test runs in the real browser UI and its saved plan replays deterministically.
    await page.addScriptTag({ url: base + '/research/text-observatory.js' });
    await page.addScriptTag({ url: base + '/research/text-observatory-ui.js' });
    await page.addScriptTag({ url: base + '/research/text-observatory-structural-test.js' });
    await page.addScriptTag({ url: base + '/research/text-observatory-experiments.js' });
    await page.addScriptTag({ url: base + '/research/text-observatory-experiment-ui.js' });
    await page.evaluate(() => {
      localStorage.clear();
      const corpus = { ayah_count: 200, surahs: [] };
      for (let surah = 1; surah <= 20; surah++) {
        const ayahs = [];
        const target = 0;
        for (let ayah = 0; ayah < 10; ayah++) {
          const unique = 'ك' + surah + 'ع' + ayah;
          ayahs.push({ number: ayah + 1, text: ayah === target ? 'نور فجر ' + unique : 'مفرد' + unique + ' خاص' + unique });
        }
        corpus.surahs.push({ number: surah, name: 'سورة ' + surah, ayahs });
      }
      const O = window.MufassirTextObservatory;
      const host = document.createElement('div');
      const discovery = document.createElement('div');
      host.id = 'structural-browser-test-host';
      discovery.id = 'structural-browser-test-discovery';
      host.appendChild(discovery);
      document.body.appendChild(host);
      const metrics = Object.assign(O.summary(corpus), { sourceSha256: 'a'.repeat(64) });
      const callbacks = window.MufassirExperimentUI.mount({
        host, Registry: window.MufassirExperimentRegistry, O, corpus, metrics,
        download: () => {}, toast: () => {},
        loadStructuralTest: async () => window.MufassirTextObservatoryStructuralTest
      });
      window.MufassirTextObservatoryUI.render(discovery, corpus, O, {
        onExperiment: callbacks.onExperiment,
        loadStructuralTest: async () => window.MufassirTextObservatoryStructuralTest
      });
    });
    await page.fill('#obsStructuralPermutations', '99');
    await page.click('#obsStructuralTest');
    await page.waitForFunction(() => (document.querySelector('#obsStructuralTestOut')?.textContent || '').includes('العبارات المختبرة'), null, { timeout: 30000 });
    assert.match(await page.textContent('#obsStructuralTestOut'), /نور فجر/);
    await page.waitForSelector('[data-exp-replay]', { timeout: 15000 });
    await page.click('[data-exp-replay]');
    await page.waitForFunction(() => {
      const status = document.querySelector('#obsExperimentStatus')?.textContent || '';
      return status.includes('اكتملت إعادة التشغيل') || status.includes('تعذرت إعادة التشغيل');
    }, null, { timeout: 30000 });
    const replayStatus = await page.textContent('#obsExperimentStatus');
    assert.match(replayStatus, /اكتملت إعادة التشغيل/, replayStatus);
    assert.match(replayStatus, /مطابقة للنتيجة المسجلة/);

    assert.equal(await page.getAttribute('html', 'dir'), 'rtl');
    assert.equal(await page.getAttribute('html', 'lang'), 'ar');

    // Sanitizer allowlists must fail closed for prototype-inherited names.
    const sanitized = await page.evaluate(() => window.MDM1Sanitize.sanitizeHtml('<constructor>x</constructor><p constructor="1" title="ok">y</p>'));
    assert.equal(sanitized, '<p title="ok">y</p>');

    await page.click('[data-section="projects"]');
    await page.waitForSelector('#createForm');
    await page.fill('#pName', 'اختبار Playwright');
    await page.click('#createForm button[type="submit"]');
    await page.waitForSelector('#askForm');

    // NOVA lab is available per project; receipts verify in-page and raw observations save without any server.
    await page.click('[data-section="nova"]');
    await page.waitForSelector('#novaReceipt');
    assert.equal(await page.locator('#novaEndpoint, #novaToken').count(), 0);
    await page.fill('#novaReceipt', '{"format":"nova.receipt/0.1"}');
    await page.click('#novaVerify');
    await page.waitForFunction(() => (document.querySelector('#novaStatus')?.textContent || '').includes('فشل التحقق'));
    await page.fill('#novaObservation', JSON.stringify({ signal: [0.12, 0.18, 0.09], unit: 'V', sampleRate: 1000 }));
    await page.click('#novaSaveObservation');
    await page.waitForFunction(() => (document.querySelector('#novaRecords')?.textContent || '').includes('ملاحظة إشارة خام'));
    assert.match(await page.textContent('#novaRecords'), /observation/);
    await page.click('[data-section="research"]');
    await page.waitForSelector('#askForm');

    // Starter researcher team and MDM1 dark-and-gold design tokens.
    await page.click('[data-section="team"]');
    await page.waitForSelector('.mf-team-count');
    assert.equal(await page.locator('.mf-agent').count(), 14);
    assert.match(await page.textContent('.mf-team-count'), /14/);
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
    assert.equal((await page.locator('#researchOut').textContent()).trim(), '', 'output starts empty');
    await page.locator('#q').press('Control+Enter');
    // The shortcut must actually run research: the static empty container existing proves nothing.
    await page.waitForFunction(() => (document.querySelector('#researchOut')?.textContent || '').trim().length > 0, null, { timeout: 15000 });

    await page.click('[data-section="team"]');
    await page.waitForSelector('.mf-team-count');
    assert.equal(await page.locator('.mf-team .mf-agent').count(), 14);
    assert.match(await page.locator('.mf-team-count').textContent(), /14/);

    // Quran entry remains available and clearly exposes the local-import state.
    await page.click('[data-section="quran"]');
    await page.waitForSelector('h2');
    assert.match(await page.locator('h2').textContent(), /القرآن|المصحف الشريف|Quran/);
    await page.waitForSelector('#quranImportFile');
    assert.equal(await page.locator('#quranImportFile').count(), 1);
    assert.equal(await page.locator('#quranImportFile').getAttribute('type'), 'file');

    // Language switch remains persistent and UI errors are absent.
    await page.click('[data-section="settings"]');
    await page.waitForSelector('#langToggle');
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
    // The sticky section bar must stay below the sticky header after scrolling,
    // even when the header wraps to two rows on a narrow screen.
    await mobile.evaluate(() => window.scrollTo(0, 500));
    await mobile.waitForTimeout(200);
    const stickyNav = await mobile.evaluate(() => {
      const bar = document.querySelector('.mf-topbar').getBoundingClientRect();
      const nav = document.querySelector('.mf-nav').getBoundingClientRect();
      const item = document.querySelector('.mf-nav-item');
      const box = item.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return { barBottom: bar.bottom, navTop: nav.top, inside: !!(hit && hit.closest('.mf-nav')) };
    });
    assert.ok(stickyNav.navTop >= stickyNav.barBottom - 1, `section bar overlaps header: nav ${stickyNav.navTop}, header ${stickyNav.barBottom}`);
    assert.equal(stickyNav.inside, true, 'section bar must be clickable after scrolling');
    await mobileContext.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});

test('Explorer UI: understanding layers all enabled by default and persistence survives reload', { timeout: 90000 }, async (t) => {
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
    await page.waitForSelector('.mf-nav');
    await page.click('[data-section="understanding"]');
    await page.waitForSelector('[data-layer]');
    assert.equal(await page.locator('[data-layer]').count(), 111, 'all understanding layers are shown');
    assert.equal(await page.locator('[data-layer]:checked').count(), 111, 'all layers enabled by default');
    await page.locator('[data-layer="literal"]').uncheck();
    assert.equal(await page.locator('[data-layer]:checked').count(), 110);
    await page.waitForTimeout(400);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.mf-nav');
    await page.click('[data-section="understanding"]');
    await page.waitForSelector('[data-layer]');
    assert.equal(await page.locator('[data-layer="literal"]').isChecked(), false, 'layer choice must persist across reload');
    assert.equal(await page.locator('[data-layer]:checked').count(), 110);
    await page.locator('[data-layer="literal"]').check();
    await page.waitForTimeout(400);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.mf-nav');
    await page.click('[data-section="understanding"]');
    await page.waitForSelector('[data-layer]');
    assert.equal(await page.locator('[data-layer]:checked').count(), 111, 're-enabled layer must persist across reload');
    await context.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});

test('Explorer UI: sync panel opens and Ctrl+K focuses research search', { timeout: 90000 }, async (t) => {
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
    await page.waitForSelector('.mf-nav');
    await page.click('[data-section="projects"]');
    await page.waitForSelector('#createForm');
    await page.fill('#pName', 'اختبار اختصار لوحة المفاتيح');
    await page.click('#createForm button[type="submit"]');
    await page.waitForSelector('#askForm');
    await page.click('[data-section="home"]');
    await page.waitForTimeout(300);
    await page.keyboard.press('Control+K');
    await page.waitForSelector('#q');
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'q', null, { timeout: 5000 });
    await page.click('[data-section="settings"]');
    await page.waitForSelector('#cloudSyncBtn');
    await page.click('#cloudSyncBtn');
    await page.waitForSelector('#mufassirCloudSyncPanel');
    const firstPanel = await page.$('#mufassirCloudSyncPanel');
    await page.locator('#cloudSyncBtn').dispatchEvent('click');
    const samePanel = await page.evaluate((el) => document.querySelector('#mufassirCloudSyncPanel') === el, firstPanel);
    assert.equal(samePanel, true, 'a second click inside the guard window must not reopen the panel');
    assert.equal(await page.locator('#mfSyncGoogle').count(), 1, 'fresh profile shows the Google account sign-in button');
    assert.equal(await page.locator('#mfSyncPass, #mfSyncStart, #mfPairStart').count(), 0, 'sync has no passphrase, start button, or QR pairing control');
    assert.match(await page.textContent('#mfCloudStatus'), /اربط حساب Google|متصل/);
    await page.click('#mfSyncClose');
    await page.waitForSelector('#mufassirCloudSyncPanel', { state: 'detached', timeout: 5000 });
    await context.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});

test('Explorer UI: light appearance follows the OS color scheme', { timeout: 90000 }, async (t) => {
  if (!canResolve('playwright')) { t.skip('playwright is not installed; run npm install and npx playwright install chromium'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try {
    browser = await chromium.launch({ headless: process.env.PW_HEADED !== '1', slowMo: process.env.PW_HEADED === '1' ? 80 : 0 });
  } catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' });
    const page = await context.newPage();
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForSelector('.mf-nav');
    const theme = await page.evaluate(() => ({
      bg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
      topbar: getComputedStyle(document.querySelector('.mf-topbar')).backgroundColor,
      scheme: matchMedia('(prefers-color-scheme: light)').matches
    }));
    assert.equal(theme.scheme, true);
    assert.equal(theme.bg, '#f7f1e3');
    assert.ok(theme.topbar.includes('255, 250, 240'), 'topbar must use the light surface: ' + theme.topbar);
    await context.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});

test('Explorer UI: skip link present and English understanding heading', { timeout: 90000 }, async (t) => {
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
    await page.waitForSelector('.mf-nav');
    assert.equal(await page.locator('.mf-skip-link').count(), 1);
    assert.equal(await page.locator('.mf-skip-link').getAttribute('href'), '#content');
    await page.click('[data-section="settings"]');
    await page.waitForSelector('#langToggle');
    await page.click('#langToggle');
    await page.waitForFunction(() => document.documentElement.lang === 'en');
    assert.match(await page.textContent('.mf-skip-link'), /Skip to main content/);
    await page.click('[data-section="understanding"]');
    await page.waitForSelector('[data-layer]');
    assert.equal((await page.locator('.mf-content h2').textContent()).trim(), 'Understanding layers');
    assert.equal(await page.evaluate(() => typeof window.MufassirPdf), 'undefined', 'PDF exporter must stay unloaded at boot');
    assert.equal(await page.evaluate(() => typeof window.MufassirDocx), 'undefined', 'DOCX exporter must stay unloaded at boot');
    const lazyDocx = await page.evaluate(async () => {
      const out = await window.MufassirReport.exportReport({ title: 'تقرير اختبار', researchQuestion: 'سؤال', created: new Date().toISOString(), references: [], quotes: [], objections: [], limitations: [], reviewLog: [], approvedSources: [], evidence: [] }, 'docx');
      return out.filename.endsWith('.docx') && out.data.length > 100;
    });
    assert.equal(lazyDocx, true, 'DOCX exporter must load lazily on first export');
    await page.click('[data-section="discovery"]');
    await page.waitForSelector('#discQ');
    assert.equal((await page.locator('.mf-content h2').first().textContent()).trim(), 'Independent discovery');
    await context.close();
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
    await page.click('[data-section="connectors"]');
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
    await page.click('[data-section="settings"]');
    await page.waitForSelector('#appAccountCard', { timeout: 15000 });
    assert.ok(await page.locator('#langToggle').count() === 1);
    await context.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});

test('Explorer UI: obsolete QR pairing links do not open a manual sync flow', { timeout: 90000 }, async (t) => {
  if (!canResolve('playwright')) { t.skip('playwright is not installed; run npm install and npx playwright install chromium'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try { browser = await chromium.launch({ headless: process.env.PW_HEADED !== '1' }); }
  catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const token = 'A'.repeat(43);
    await page.goto(base + '/#pair=' + token, { waitUntil: 'networkidle' });
    await page.waitForSelector('.mf-nav');
    assert.equal(await page.locator('#mufassirCloudSyncPanel').count(), 0, 'legacy QR links no longer launch pairing');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('mufassir.pendingPair')), null);
    assert.equal(await page.evaluate(() => location.hash), '#pair=' + token);
    await page.click('[data-section="settings"]');
    await page.click('#cloudSyncBtn');
    await page.waitForSelector('#mufassirCloudSyncPanel');
    assert.equal(await page.locator('#mfSyncPass, #mfSyncStart, #mfPairStart').count(), 0);
    await context.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});

test('Explorer UI: app controls live in settings and the account panel opens on screen', { timeout: 90000 }, async (t) => {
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
    await page.waitForSelector('.mf-nav');
    // The account/sync/language/install controls moved out of the top bar into settings.
    assert.equal(await page.locator('#mdm1AuthBtn').count(), 0, 'account control is not injected into the top bar');
    assert.equal(await page.locator('#cloudSyncBtn').count(), 0);
    assert.equal(await page.locator('#langToggle').count(), 0);
    await page.click('[data-section="settings"]');
    await page.waitForSelector('#mdm1AuthBtn', { timeout: 8000 });
    for (const section of ['team', 'home', 'projects', 'settings']) {
      await page.click(`[data-section="${section}"]`);
      if (section === 'settings') await page.waitForSelector('#mdm1AuthBtn', { timeout: 5000 });
      else assert.equal(await page.locator('#mdm1AuthBtn').count(), 0, 'account control lives only in settings');
    }
    // Either the sign-in modal opens (configured) or an explicit "not configured" dialog shows (never a silent no-op).
    let dialogText = '';
    page.once('dialog', async (d) => { dialogText = d.message(); await d.accept(); });
    await page.click('#mdm1AuthBtn');
    await page.waitForTimeout(600);
    const modal = await page.locator('#mdm1AuthModal').count();
    assert.ok(modal === 1 || /غير مهيّأ/.test(dialogText), 'account button must open the panel or explain why not');
    if (modal === 1) {
      const layout = await page.evaluate(() => {
        const wrap = document.getElementById('mdm1AuthModal');
        const card = wrap && wrap.querySelector('.office-modal-card');
        if (!card) return null;
        const r = card.getBoundingClientRect();
        return { position: getComputedStyle(wrap).position, top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height), viewport: innerHeight };
      });
      assert.equal(layout.position, 'fixed', 'auth panel must be a fixed overlay');
      assert.ok(layout.top >= 0 && layout.top < layout.viewport, 'auth panel must render inside the viewport, not at the end of the document: ' + JSON.stringify(layout));
    }
    await context.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});

test('Explorer UI: external researcher card adds, de-duplicates and removes imported analysts', { timeout: 90000 }, async (t) => {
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
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForSelector('.mf-nav');
    await page.click('[data-section="projects"]');
    await page.waitForSelector('#createForm');
    await page.fill('#pName', 'اختبار الباحث الخارجي');
    await page.click('#createForm button[type="submit"]');
    await page.waitForSelector('#askForm');
    await page.click('[data-section="discovery"]');
    await page.waitForSelector('#discImpAdd');
    // The prompt button needs a question and then shows/copies the analyst prompt.
    await page.fill('#discQ', 'ما معنى الرحمة في الفاتحة؟');
    await page.click('#discImpPrompt');
    await page.waitForFunction(() => /أنت محلل مستقل/.test((document.querySelector('#discOut textarea') || {}).value || ''), null, { timeout: 8000 });
    await page.fill('#discImpFamily', 'deepseek');
    await page.fill('#discImpModel', 'ds-x');
    await page.fill('#discImpText', '{"claims":[]}');
    await page.click('#discImpAdd');
    assert.equal(await page.locator('[data-imp-del]').count(), 1);
    await page.fill('#discImpFamily', 'DeepSeek');
    await page.fill('#discImpText', '{}');
    await page.click('#discImpAdd');
    assert.equal(await page.locator('[data-imp-del]').count(), 1, 'same family (case-insensitive) is not added twice');
    await page.click('[data-imp-del="0"]');
    assert.equal(await page.locator('[data-imp-del]').count(), 0);
    assert.deepEqual(pageErrors, []);
    await context.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});

test('Explorer UI: new-project form offers a folder picker and links the chosen folder as the workspace', { timeout: 90000 }, async (t) => {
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
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.addInitScript(() => {
      window.showDirectoryPicker = async () => ({ kind: 'directory', name: 'MyWorkspace', queryPermission: async () => 'granted', requestPermission: async () => 'granted',
        entries: async function* () {}, values: async function* () {}, keys: async function* () {}, getDirectoryHandle: async () => { throw new Error('nf'); }, getFileHandle: async () => { throw new Error('nf'); }, isSameEntry: async () => false });
    });
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForSelector('.mf-nav');
    await page.click('[data-section="projects"]');
    await page.waitForSelector('#pFolderPick');
    await page.click('#pFolderPick');
    await page.waitForFunction(() => /MyWorkspace/.test(document.querySelector('#pFolderName').textContent));
    await page.fill('#pName', 'مشروع بمجلد');
    await page.click('#createForm button[type="submit"]');
    await page.waitForSelector('#askForm');
    await page.click('[data-section="projects"]');
    await page.waitForSelector('.mf-project-row');
    assert.equal(await page.locator('.mf-project-row').first().getAttribute('data-workspace'), 'local');
    assert.match(await page.locator('.mf-project-row').first().innerText(), /مجلد محلي/);
    assert.deepEqual(pageErrors, []);
    await context.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});

test('providers live once in Connectors and a background sync never scrolls Settings back to the top', { timeout: 120000 }, async (t) => {
  if (!canResolve('playwright')) { t.skip('playwright is not installed'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 700 } });
    const page = await context.newPage();
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForSelector('.mf-nav');
    assert.equal(await page.locator('[data-section="pulls"]').count(), 0, 'the pull-requests tab was removed');
    await page.click('[data-section="settings"]');
    await page.waitForSelector('#cloudSyncBtn');
    assert.equal(await page.locator('#providerHub, #providerForm, #connList').count(), 0, 'settings no longer repeats the provider cards');
    await page.evaluate(() => window.scrollTo(0, 400));
    const scrollBefore = await page.evaluate(() => window.pageYOffset);
    await page.evaluate(() => window.MufassirRefreshAfterSync());
    await page.waitForTimeout(300);
    const scrollAfter = await page.evaluate(() => window.pageYOffset);
    assert.ok(Math.abs(scrollAfter - scrollBefore) <= 2, `sync keeps the scroll position (${scrollBefore} -> ${scrollAfter})`);
    await page.click('[data-section="connectors"]');
    await page.waitForSelector('#providerHub');
    assert.equal(await page.locator('#providerHub').count(), 1);
    assert.equal(await page.locator('#providerForm').count(), 1);
    assert.equal(await page.locator('.mf-connector').count(), 0, 'no placeholder app connectors are listed');
    await context.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});

test('recitation player survives section changes and keeps playing state', { timeout: 120000 }, async (t) => {
  if (!canResolve('playwright')) { t.skip('playwright is not installed'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try { browser = await chromium.launch({ headless: true }); } catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 800 } })).newPage();
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForSelector('.mf-nav');
    await page.click('[data-section="quran"]');
    await page.waitForSelector('#recSurah');
    await page.selectOption('#recSurah', '18');
    await page.waitForSelector('#mfRecBar:not([hidden])');
    await page.evaluate(() => { window.__aud = document.getElementById('mfRecAudio'); });
    await page.click('[data-section="settings"]');
    await page.waitForSelector('#cloudSyncBtn');
    await page.evaluate(() => window.MufassirRefreshAfterSync && window.MufassirRefreshAfterSync());
    const same = await page.evaluate(() => document.getElementById('mfRecAudio') === window.__aud && document.getElementById('mfRecBar') && !document.getElementById('mfRecBar').hidden);
    assert.equal(same, true, 'the same audio element stays alive and visible after navigating');
    assert.match(await page.evaluate(() => window.__aud.src), /018\.mp3$/);
    await page.click('#mfRecClose');
    assert.equal(await page.evaluate(() => document.getElementById('mfRecBar').hidden), true);
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});

test('sono analysis starts when captureStream exists but yields no audio tracks', { timeout: 120000 }, async (t) => {
  if (!canResolve('playwright')) { t.skip('playwright is not installed'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try { browser = await chromium.launch({ headless: true }); } catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForSelector('.mf-nav');
    await page.click('[data-section="quran"]');
    await page.waitForSelector('#recSurah');
    await page.selectOption('#recSurah', '18');   // sets crossOrigin=anonymous and the audio src synchronously
    await page.waitForSelector('#mfRecBar:not([hidden])');
    /* Mobile-like conditions: media reports playing, and captureStream exists but has no audio tracks. */
    await page.evaluate(() => {
      Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get: () => false });
      Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 4 });
      Object.defineProperty(HTMLMediaElement.prototype, 'captureStream', { configurable: true, value: function () { return new MediaStream(); } });
    });
    await page.click('[data-section="sono"]');
    await page.waitForSelector('#rsCanvas');
    await page.click('#rsTapPlayer');
    await page.waitForTimeout(800);
    const result = await page.evaluate(() => {
      const audio = document.getElementById('mfRecAudio');
      return { resSource: !!audio.__resSource, live: (document.getElementById('rsLive') || {}).textContent || '' };
    });
    assert.equal(result.resSource, true, 'element-source fallback must start even when captureStream returns no tracks');
    assert.doesNotMatch(result.live, /لا يسمح للمتصفح بتحليل/);
    /* Stop then restart must reconnect the same source, not capture again. */
    await page.click('#rsStop');
    await page.waitForTimeout(300);
    await page.click('#rsTapPlayer');
    await page.waitForTimeout(800);
    const again = await page.evaluate(() => ({
      resSource: !!document.getElementById('mfRecAudio').__resSource,
      live: (document.getElementById('rsLive') || {}).textContent || ''
    }));
    assert.equal(again.resSource, true, 'source survives a stop');
    assert.match(again.live, /شدة/, 'analysis runs again after stop/restart');
  } finally {
    try { await browser.close(); } catch (error) {}
    try { server.kill(); } catch (error) {}
  }
});

test('sono restart after stop reuses the source when a second captureStream yields no tracks', { timeout: 120000 }, async (t) => {
  if (!canResolve('playwright')) { t.skip('playwright is not installed'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try { browser = await chromium.launch({ headless: true }); } catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForSelector('.mf-nav');
    await page.click('[data-section="quran"]');
    await page.waitForSelector('#recSurah');
    await page.selectOption('#recSurah', '18');
    await page.waitForSelector('#mfRecBar:not([hidden])');
    /* First captureStream yields a real audio track; later calls yield none (mobile quirk). */
    await page.evaluate(() => {
      Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get: () => !!window.__paused });
      Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 4 });
      const ctx = new AudioContext();
      const dest = ctx.createMediaStreamDestination();
      let calls = 0;
      window.__capCalls = () => calls;
      Object.defineProperty(HTMLMediaElement.prototype, 'captureStream', { configurable: true, value: function () { calls++; return calls === 1 ? dest.stream : new MediaStream(); } });
    });
    await page.click('[data-section="sono"]');
    await page.waitForSelector('#rsCanvas');
    const live = () => page.evaluate(() => (document.getElementById('rsLive') || {}).textContent || '');

    await page.click('#rsTapPlayer');
    await page.waitForTimeout(900);
    assert.match(await live(), /شدة/, 'first analysis runs');

    await page.click('#rsStop');
    await page.waitForTimeout(300);
    await page.click('#rsTapPlayer');
    await page.waitForTimeout(900);
    assert.match(await live(), /شدة/, 'analysis runs again after stop/restart');
    assert.ok((await page.evaluate(() => window.__capCalls())) >= 2, 'the second capture was attempted before reuse');

    /* Tapping while the recitation is paused must arm, then start on 'playing' (was a dead end). */
    await page.evaluate(() => { window.__paused = true; });
    await page.click('#rsStop');
    await page.click('#rsTapPlayer');
    assert.match(await live(), /بانتظار بدء التلاوة/);
    await page.evaluate(() => { window.__paused = false; document.getElementById('mfRecAudio').dispatchEvent(new Event('playing')); });
    await page.waitForTimeout(900);
    assert.match(await live(), /شدة/, 'analysis starts automatically when playback begins');
  } finally {
    try { await browser.close(); } catch (error) {}
    try { server.kill(); } catch (error) {}
  }
});


test('Explorer UI: every primary navigation button renders a live section and keeps the active tab in sync', { timeout: 120000 }, async (t) => {
  if (!canResolve('playwright')) { t.skip('playwright is not installed; run npm install and npx playwright install chromium'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try { browser = await chromium.launch({ headless: process.env.PW_HEADED !== '1' }); }
  catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error' && !/referrer-policy|Failed to load resource/i.test(message.text())) errors.push(message.text()); });
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForSelector('.mf-nav-item');
    await page.click('[data-section="projects"]');
    await page.waitForSelector('#createForm');
    await page.fill('#pName', 'اختبار جميع أقسام المستكشف');
    await page.click('#createForm button[type="submit"]');
    await page.waitForSelector('#askForm');

    const sections = await page.locator('.mf-nav-item').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-section')));
    assert.equal(sections.length, 18, 'all primary sections should be present in the navigation');
    for (const section of sections) {
      await page.click('[data-section="' + section + '"]');
      await page.waitForFunction((id) => {
        const active = document.querySelector('.mf-nav-item[aria-current="page"]');
        const content = document.getElementById('content');
        return !!active && active.getAttribute('data-section') === id && !!content && content.textContent.trim().length > 0;
      }, section, { timeout: 15000 });
      if (section === 'text-observatory') await page.waitForSelector('#obsGoQuran', { timeout: 10000 });
      if (section === 'hadith-observatory') await page.waitForSelector('#hadithJsonFiles', { timeout: 10000 });
    }
    assert.deepEqual(errors, [], 'navigation must not produce uncaught browser errors');
    await browser.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});


test('Explorer text observatory: filters, direct verse search, relations and positional patterns', { timeout: 90000 }, async (t) => {
  if (!canResolve('playwright')) { t.skip('playwright is not installed; run npm install and npx playwright install chromium'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try { browser = await chromium.launch({ headless: process.env.PW_HEADED !== '1' }); }
  catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.addScriptTag({ url: base + '/research/text-observatory.js' });
    await page.addScriptTag({ url: base + '/research/text-observatory-ui.js' });
    await page.addScriptTag({ url: base + '/research/text-observatory-permutation.js' });
    await page.evaluate(() => {
      const corpus = { ayah_count: 4, surahs: [
        { number: 1, name: 'الفاتحة', ayahs: [
          { number: 1, text: 'بسم الله الرحمن الرحيم' },
          { number: 2, text: 'الله الرحمن الرحيم' }
        ] },
        { number: 2, name: 'البقرة', ayahs: [
          { number: 1, text: 'بسم الله الرحمن الرحيم' },
          { number: 2, text: 'الله نور' }
        ] }
      ] };
      const host = document.createElement('div');
      host.id = 'observatoryUiFixture';
      document.body.appendChild(host);
      window.__observatoryResults = null;
      window.__observatoryExperiments = [];
      window.MufassirTextObservatoryUI.render(host, corpus, window.MufassirTextObservatory, {
        onResults: result => { window.__observatoryResults = result; },
        onExperiment: item => { window.__observatoryExperiments.push(item); },
        loadPermutation: () => Promise.resolve(window.MufassirTextObservatoryPermutation)
      });
    });
    await page.fill('#obsWordQuery', 'الرح');
    await page.fill('#obsWordAyahs', '3');
    await page.fill('#obsWordSurahs', '2');
    await page.selectOption('#obsWordSort', 'surahs');
    await page.waitForSelector('#obsWordRows tr');
    assert.equal(await page.locator('#obsWordRows tr').count(), 2);
    assert.equal(await page.locator('#obsWordRows details summary').count(), 2);
    assert.match(await page.textContent('#obsWordRows'), /بسم الله الرحمن الرحيم/);
    await page.click('#obsRelationsRun');
    const relationOutput = await page.textContent('#obsRelationsOut');
    assert.doesNotMatch(relationOutput, /تعذر حساب العلاقات/, 'relation calculation error: ' + relationOutput);
    assert.match(relationOutput, /الرحمن/);
    assert.match(relationOutput, /p-value/);
    assert.match(relationOutput, /q-value/);
    await page.click('#obsStructuralRun');
    await page.waitForSelector('#obsStructuralOut tbody tr');
    assert.match(await page.textContent('#obsStructuralOut'), /الله الرحمن الرحيم/);
    await page.fill('#obsPermTerms', 'الله، الرحمن، الرحيم');
    await page.fill('#obsPermHypothesis', 'اختبار اقتران محدد مسبقاً');
    await page.fill('#obsPermRuns', '99');
    await page.fill('#obsPermSeed', '77');
    await page.fill('#obsPermChains', '2');
    await page.click('#obsPermutationRun');
    await page.waitForSelector('#obsPermutationOut tbody tr');
    assert.match(await page.textContent('#obsPermutationOut'), /هوامش ثابتة/);
    assert.match(await page.textContent('#obsPermutationOut'), /R-hat/);
    assert.match(await page.textContent('#obsPermutationOut'), /ESS/);
    await page.selectOption('#obsPermModel', 'length');
    await page.click('#obsPermutationRun');
    await page.waitForFunction(() => /تبديل داخل فئات طول الآية/.test(document.querySelector('#obsPermutationOut')?.textContent || ''));
    assert.match(await page.textContent('#obsPermutationOut'), /فاصل الأثر/);
    assert.match(await page.textContent('#obsPermutationOut'), /مقارنة النموذجين الصفريين/);
    const resultState = await page.evaluate(() => window.__observatoryResults);
    assert.ok(resultState.termRelations && resultState.termRelations.relations.length > 0);
    assert.ok(resultState.structuralPatterns && resultState.structuralPatterns.candidateCount > 0);
    assert.ok(resultState.permutation && resultState.permutation.nullModel === 'length-stratified-term-presence-shuffle');
    assert.ok(resultState.permutationPlan && resultState.permutationPlan.hypothesis === 'اختبار اقتران محدد مسبقاً');
    assert.ok(resultState.permutationRuns.fixed && resultState.permutationRuns.length, 'both null models should remain available for comparison');
    assert.equal(resultState.permutationRuns.fixed.result.multiChain, true);
    assert.equal(resultState.permutationRuns.fixed.plan.chainCount, 2);
    const recordedKinds = await page.evaluate(() => window.__observatoryExperiments.map(item => item.kind));
    assert.ok(recordedKinds.includes('term-relations'));
    assert.ok(recordedKinds.includes('structural-patterns'));
    assert.ok(recordedKinds.includes('permutation-fixed'));
    assert.ok(recordedKinds.includes('permutation-length'));
    assert.deepEqual(errors, [], 'observatory controls must not produce browser errors');
    await browser.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});

test('Explorer discovery: missing local Quran corpus clearly requests import and never fabricates results', { timeout: 90000 }, async (t) => {
  if (!canResolve('playwright')) { t.skip('playwright is not installed; run npm install and npx playwright install chromium'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try { browser = await chromium.launch({ headless: process.env.PW_HEADED !== '1' }); }
  catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.click('[data-section="muqattaat"]');
    await page.waitForSelector('#mqRun');
    await page.click('#mqRun');
    await page.waitForFunction(() => /النص القرآني غير مكتمل/.test(document.querySelector('#mqOut')?.textContent || ''), null, { timeout: 15000 });
    const result = (await page.locator('#mqOut').innerText()).replace(/\\s+/g, ' ').trim();
    assert.match(result, /النص القرآني غير مكتمل \(0 سورة\)/);
    assert.match(result, /استورد النص الكامل من قسم القرآن/);
    assert.equal(await page.locator('#mqOut tbody tr').count(), 0, 'no statistical table may appear without a user-provided corpus');
    assert.deepEqual(errors, []);
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});


test('Explorer UI: hadith corpus imports locally, preserves grades, and exposes abjad analysis', { timeout: 90000 }, async (t) => {
  if (!canResolve('playwright')) { t.skip('playwright is not installed; run npm install and npx playwright install chromium'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try { browser = await chromium.launch({ headless: process.env.PW_HEADED !== '1' }); }
  catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForSelector('.mf-nav');
    await page.click('[data-section="hadith-observatory"]');
    await page.waitForSelector('#hadithJsonFiles');
    const fixture = {
      collection: { id: 'sample', name_ar: 'مصنّف تجريبي', name_en: 'Sample' },
      books: [{ book_number: 1, name_ar: 'كتاب الاختبار', hadiths: [
        { hadith_number: '1', reference: 'Sample 1', matn_ar: 'إنما الأعمال بالنيات', text_ar: 'حدثنا راوٍ: إنما الأعمال بالنيات', isnad_ar: 'حدثنا راوٍ', narrator: 'عمر', source_grade: 'sahih', grade_ar: 'صحيح (مصدر تجريبي)', url_source: 'https://sunnah.com/sample:1' },
        { hadith_number: '2', reference: 'Sample 2', matn_ar: 'محمد رسول الله', text_ar: 'محمد رسول الله', source_grade: null }
      ] }]
    };
    await page.locator('#hadithJsonFiles').setInputFiles({
      name: 'sample.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(fixture), 'utf8')
    });
    await page.waitForFunction(() => /تم استيراد 2/.test(document.querySelector('#hadithImportStatus')?.textContent || ''));
    await page.fill('#hadithQuery', 'إنما الأعمال');
    await page.click('#hadithSearchRun');
    await page.waitForSelector('#hadithSearchResults article');
    assert.match(await page.locator('#hadithSearchResults').textContent(), /صحيح \(مصدر تجريبي\)/);
    await page.fill('#hadithQuery', 'محمد');
    await page.click('#hadithAbjadRun');
    await page.waitForFunction(() => /92/.test(document.querySelector('#hadithAbjadResults')?.textContent || ''));
    assert.deepEqual(errors, []);
    await page.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});


test('Explorer sound visualizers switch cleanly and stay idle without an audio source', { timeout: 90000 }, async (t) => {
  if (!canResolve('playwright')) { t.skip('playwright is not installed; run npm install and npx playwright install chromium'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try { browser = await chromium.launch({ headless: process.env.PW_HEADED !== '1' }); }
  catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.addScriptTag({ url: base + '/research/resonance.js' });
    const result = await page.evaluate(() => {
      const originalRaf = window.requestAnimationFrame;
      const originalCancel = window.cancelAnimationFrame;
      let scheduled = 0;
      window.requestAnimationFrame = () => { scheduled++; return scheduled; };
      window.cancelAnimationFrame = () => {};
      const host = document.createElement('div');
      document.body.appendChild(host);
      window.MufassirResonance.mount(host, 'cymatics', {});
      const cymaticsMounted = !!host.querySelector('#rsCanvas');
      window.MufassirResonance.stop();
      window.MufassirResonance.mount(host, 'sono', {});
      const sonoMounted = !!host.querySelector('#rsCanvas');
      window.MufassirResonance.stop();
      host.remove();
      window.requestAnimationFrame = originalRaf;
      window.cancelAnimationFrame = originalCancel;
      return { cymaticsMounted, sonoMounted, scheduled };
    });
    assert.equal(result.cymaticsMounted, true);
    assert.equal(result.sonoMounted, true);
    assert.equal(result.scheduled, 0, 'visualizer must not run an animation loop before an audio source is attached');
    assert.deepEqual(errors, []);
    await browser.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});


test('Explorer resumes an explicitly analyzed recitation when switching sound visualizers', { timeout: 90000 }, async (t) => {
  if (!canResolve('playwright')) { t.skip('playwright is not installed; run npm install and npx playwright install chromium'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try { browser = await chromium.launch({ headless: process.env.PW_HEADED !== '1' }); }
  catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.addScriptTag({ url: base + '/research/resonance.js' });
    const result = await page.evaluate(() => {
      const oldContext = window.AudioContext;
      const oldRaf = window.requestAnimationFrame;
      const oldCancel = window.cancelAnimationFrame;
      let captures = 0, scheduled = 0;
      window.AudioContext = class {
        constructor() { this.state = 'running'; this.currentTime = 1; this.sampleRate = 44100; }
        createAnalyser() {
          return { fftSize: 4096, frequencyBinCount: 2048, smoothingTimeConstant: 0.3,
            getFloatTimeDomainData: data => data.fill(0),
            getByteFrequencyData: data => data.fill(0),
            getFloatFrequencyData: data => data.fill(-100) };
        }
        createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
        createMediaElementSource() { return { connect() {}, disconnect() {} }; }
        resume() { return Promise.resolve(); }
      };
      window.requestAnimationFrame = () => ++scheduled;
      window.cancelAnimationFrame = () => {};
      const handlers = {};
      const player = {
        crossOrigin: 'anonymous', currentSrc: 'https://audio.example/surah-001.mp3',
        src: 'https://audio.example/surah-001.mp3', paused: false, readyState: 4,
        captureStream() { captures++; return { getAudioTracks: () => [{ readyState: 'live' }] }; },
        addEventListener(type, fn) { (handlers[type] || (handlers[type] = [])).push(fn); },
        removeEventListener(type, fn) { handlers[type] = (handlers[type] || []).filter(item => item !== fn); },
        emit(type) { (handlers[type] || []).slice().forEach(fn => fn()); }
      };
      const host = document.createElement('div');
      document.body.appendChild(host);
      let playerVisible = false;
      const opts = {
        surahs: ['سورة اختبار'],
        playerElement: () => playerVisible ? player : null,
        playerLabel: () => 'سورة تجريبية',
        playRecitation: () => { playerVisible = true; },
        letterAt: () => null
      };
      window.MufassirResonance.mount(host, 'cymatics', opts);
      host.querySelector('#rsRecite').click();
      const firstAttached = scheduled === 1;
      window.MufassirResonance.stop();
      window.MufassirResonance.mount(host, 'sono', opts);
      const resumed = scheduled === 2;
      const reusedCapture = captures === 1;
      player.currentSrc = player.src = 'https://audio.example/surah-002.mp3';
      player.emit('loadstart');
      player.emit('playing');
      window.MufassirResonance.stop();
      host.remove();
      window.AudioContext = oldContext;
      window.requestAnimationFrame = oldRaf;
      window.cancelAnimationFrame = oldCancel;
      return { firstAttached, resumed, reusedCapture, captures, scheduled };
    });
    assert.equal(result.firstAttached, true, 'the explicit analyze action attaches the first audio stream');
    assert.equal(result.resumed, true, 'switching screens reattaches the currently playing recitation');
    assert.equal(result.reusedCapture, true, 'the same live capture stream is reused instead of recapturing');
    assert.equal(result.captures, 1);
    assert.equal(result.scheduled, 2);
    assert.deepEqual(errors, []);
    await browser.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});


test('Explorer applies a new PWA version automatically after active editing ends', { timeout: 90000 }, async (t) => {
  if (!canResolve('playwright')) { t.skip('playwright is not installed; run npm install and npx playwright install chromium'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try { browser = await chromium.launch({ headless: process.env.PW_HEADED !== '1' }); }
  catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const currentPwa = fs.readFileSync(path.join(APP, 'pwa.js'), 'utf8');
    const currentVersion = (currentPwa.match(/var VERSION = '([^']+)'/) || [])[1];
    assert.ok(currentVersion, 'PWA version must be declared');
    const versionParts = currentVersion.match(/^(.*pwa)(\d+)(.*)$/);
    assert.ok(versionParts, 'PWA version must follow the version marker format');
    const nextVersion = versionParts[1] + (Number(versionParts[2]) + 1) + versionParts[3];
    const oldVersion = '20261219pwa276';
    let servedOldPwa = false;
    await page.route('**/pwa.js*', route => {
      if (servedOldPwa) {
        return route.fulfill({ status: 200, contentType: 'application/javascript', body: currentPwa.replace(currentVersion, nextVersion) });
      }
      servedOldPwa = true;
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: currentPwa.replace(currentVersion, oldVersion) });
    });
    await page.addInitScript(({ oldVersion, nextVersion }) => {
      window.__testNextVersion = nextVersion;
      window.__testOldVersion = oldVersion;
      const listeners = {};
      const initial = sessionStorage.getItem('__fake_sw_version') || window.__testOldVersion;
      const sw = {
        controller: { scriptURL: location.origin + '/sw.js?v=' + initial },
        addEventListener(type, fn) { (listeners[type] || (listeners[type] = [])).push(fn); },
        register(url) {
          (window.__swRegistrations || (window.__swRegistrations = [])).push(url);
          return Promise.resolve({ update: () => Promise.resolve(), active: { scriptURL: url } });
        }
      };
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: sw });
      const realFetch = window.fetch.bind(window);
      window.fetch = (input, init) => String(input).startsWith('./VERSION')
        ? Promise.resolve(new Response(window.__testNextVersion, { status: 200 }))
        : realFetch(input, init);
      window.__emitNewController = () => {
        sessionStorage.setItem('__fake_sw_version', window.__testNextVersion);
        sw.controller = { scriptURL: location.origin + '/sw.js?v=' + window.__testNextVersion };
        (listeners.controllerchange || []).slice().forEach(fn => fn());
      };
    }, { oldVersion, nextVersion });
    let mainNavigations = 0;
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) mainNavigations++; });
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForFunction(() => (window.__swRegistrations || []).some(url => url.indexOf(window.__testNextVersion) !== -1));
    await page.evaluate(() => {
      const input = document.createElement('input');
      input.id = 'update-safety-input';
      document.body.appendChild(input);
      input.focus();
      localStorage.setItem('update-test-preserve', 'yes');
      window.__emitNewController();
    });
    await page.waitForTimeout(300);
    assert.equal(mainNavigations, 1, 'the app must not reload while the user is editing');
    const navigation = page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 10000 });
    await page.locator('#update-safety-input').evaluate(input => input.blur());
    await navigation;
    await page.waitForFunction(() => window.MufassirPWA && window.MufassirPWA.version === window.__testNextVersion);
    await page.waitForFunction(() => performance.getEntriesByType('navigation')[0]?.type === 'reload');
    assert.equal(await page.evaluate(() => localStorage.getItem('update-test-preserve')), 'yes', 'local user data survives the automatic reload');
    assert.equal(await page.locator('.mf-update-notice').count(), 0, 'no update prompt is shown');
    assert.equal(await page.evaluate(() => window.MufassirPWA.version), nextVersion);
    await browser.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});


test('Explorer restores the selected section after a page reload', { timeout: 90000 }, async (t) => {
  if (!canResolve('playwright')) { t.skip('playwright is not installed; run npm install and npx playwright install chromium'); return; }
  let chromium;
  try { chromium = require('playwright').chromium; } catch (error) { t.skip('Playwright could not be loaded: ' + error.message); return; }
  let browser;
  try { browser = await chromium.launch({ headless: process.env.PW_HEADED !== '1' }); }
  catch (error) { t.skip('Chromium is not installed: ' + error.message); return; }
  const { server, base } = await startServer();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    const hadithNav = '.mf-nav-item[data-section="hadith-observatory"]';
    await page.waitForSelector(hadithNav);
    await page.locator(hadithNav).click();
    await page.waitForSelector('.mf-nav-item.active[data-section="hadith-observatory"]');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.mf-nav-item.active[data-section="hadith-observatory"]');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('mufassir.activeSection')), 'hadith-observatory');
    await browser.close();
  } finally {
    try { await browser.close(); } catch (error) {}
    server.kill();
  }
});
