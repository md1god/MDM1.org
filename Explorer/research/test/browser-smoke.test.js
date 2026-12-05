'use strict';
/* Browser smoke + offline + Service Worker. Requires playwright + chromium; SKIPS if unavailable. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path'); const { spawn } = require('child_process');

const APP = path.join(__dirname, '..', '..'); const BRIDGE = path.join(APP, 'bridge', 'mufassir-bridge.js');
function canResolve(p) { try { require.resolve(p); return true; } catch (e) { return false; } }

test('browser smoke: loads, no errors, RTL, language persist, project, mobile+desktop, offline SW', { timeout: 90000 }, async (t) => {
  if (!canResolve('playwright')) { t.skip('playwright not installed; run `npx playwright install chromium`'); return; }
  let chromium; try { chromium = require('playwright').chromium; } catch (e) { t.skip('playwright load failed'); return; }
  let browser; try { browser = await chromium.launch(); } catch (e) { t.skip('chromium not installed: ' + e.message); return; }

  const researchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-browser-'));
  fs.writeFileSync(path.join(researchRoot, 'note.md'), '# ملاحظة\n\nالحمد لله رب العالمين.', 'utf8');
  const port = 24000 + Math.floor(Math.random() * 5000);
  const bridge = spawn(process.execPath, [BRIDGE, '--root', researchRoot, '--port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  await new Promise(res => { bridge.stdout.on('data', d => { out += d; if (/X-Mufassir-Token:/.test(out)) res(); }); setTimeout(res, 8000); });
  const base = `http://127.0.0.1:${port}`;
  try {
    // desktop + mobile
    for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      const ctx = await browser.newContext({ viewport }); const page = await ctx.newPage();
      const pageErrors = []; page.on('pageerror', e => pageErrors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/referrer-policy/i.test(m.text())) pageErrors.push(m.text()); });
      await page.goto(base + '/', { waitUntil: 'networkidle' }); await page.waitForSelector('.mf-nav');
      assert.ok((await page.getAttribute('html', 'dir')) === 'rtl'); assert.ok((await page.getAttribute('html', 'lang')) === 'ar');
      assert.ok(/مستكشف/.test(await page.textContent('.mf-brand h1')));
      const qrRendered = await page.evaluate(() => { if (typeof window.QRCode !== 'function') return false; const holder = document.createElement('div'); new window.QRCode(holder, { text: 'https://mdm1.org/explorer/#pair=' + 'a'.repeat(43), width: 128, height: 128 }); return !!holder.querySelector('canvas, img'); });
      assert.equal(qrRendered, true, 'local QR encoder must render a scannable code');
      // language toggle + persistence + no auto revert
      await page.click('#langToggle'); await page.waitForTimeout(150);
      assert.equal(await page.getAttribute('html', 'lang'), 'en'); assert.equal(await page.getAttribute('html', 'dir'), 'ltr');
      await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.mf-nav'); assert.equal(await page.getAttribute('html', 'lang'), 'en');
      // create project + open
      await page.click('[data-section="projects"]'); await page.waitForSelector('#createForm'); await page.fill('#pName', 'اختبار'); await page.click('#createForm button[type=submit]'); await page.waitForSelector('#askForm');
      // no horizontal overflow on mobile
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(overflow <= 2, 'overflow ' + overflow);
      assert.deepEqual(pageErrors, []);
      await ctx.close();
    }

    // Service Worker + offline
    const ctx = await browser.newContext(); const page = await ctx.newPage();
    await page.goto(base + '/', { waitUntil: 'networkidle' }); await page.waitForSelector('.mf-nav');
    await page.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready); await page.waitForTimeout(1200);
    const swReady = await page.evaluate(async () => {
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
    assert.ok(swReady, 'service worker registered and controlling the app');
    const cacheNames = await page.evaluate(async () => await caches.keys()); assert.ok(cacheNames.some(k => k.indexOf('mufassir-pwa-') === 0), 'app-specific cache ' + cacheNames.join(','));
    // offline still works (local features)
    await ctx.setOffline(true); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.mf-nav', { timeout: 15000 });
    assert.ok(/مستكشف/.test(await page.textContent('.mf-brand h1')) || /Explorer/.test(await page.textContent('.mf-brand h1')));
    assert.equal(await page.evaluate(() => typeof window.QRCode), 'function', 'QR encoder must remain available offline');
    await ctx.close();
  } finally { try { await browser.close(); } catch (e) {} bridge.kill(); try { fs.rmSync(researchRoot, { recursive: true, force: true }); } catch (e) {} }
});
