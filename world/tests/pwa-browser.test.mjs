import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let server;
let browser;
let baseUrl;

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

before(async () => {
  server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    const relative = pathname === '/' || pathname === '/world/'
      ? 'world/index.html'
      : decodeURIComponent(pathname).replace(/^\/+/, '');
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    try {
      const data = await fs.readFile(file);
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  baseUrl = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
});

async function newWorldPage() {
  const context = await browser.newContext({ serviceWorkers: 'allow' });
  const page = await context.newPage();
  await page.route('https://**/*', route => route.fulfill({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><html><head><title>Mock external site</title></head><body>External test page <a id="open-new-tab" href="https://example.org/from-link" target="_blank" rel="noopener">Open link in new tab</a><button id="open-popup" type="button" onclick="window.open(\'https://example.org/from-popup\', \'_blank\')">Open popup</button></body></html>'
  }));
  await page.goto(baseUrl + '/world/', { waitUntil: 'domcontentloaded' });
  await page.locator('#mdm1-address-form').waitFor({ state: 'attached' });
  await page.waitForFunction(() => !!window.MDM1Browser);
  await page.locator('#world-categories .world-category-toggle').first().click();
  await page.locator('#world-page-services .world-service-open').first().click();
  await page.locator('#mdm1-address-form').waitFor({ state: 'visible' });
  await page.locator('#mdm1-browser-new-tab').click();
  assert.equal(await page.locator('#mdm1-browser-history').isDisabled(), false, 'history must remain accessible when a background tab has entries');
  return { context, page };
}

test('sandboxed pages can open target=_blank links and window.open popups on the first click', async () => {
  const { context, page } = await newWorldPage();
  const frame = page.frameLocator('#world-frame');
  await frame.locator('#open-new-tab').waitFor({ state: 'visible' });

  const linkPopupPromise = page.waitForEvent('popup');
  await frame.locator('#open-new-tab').click();
  const linkPopup = await linkPopupPromise;
  await linkPopup.waitForLoadState('domcontentloaded');
  assert.equal(new URL(linkPopup.url()).pathname, '/from-link');
  await linkPopup.close();

  const scriptPopupPromise = page.waitForEvent('popup');
  await frame.locator('#open-popup').click();
  const scriptPopup = await scriptPopupPromise;
  await scriptPopup.waitForLoadState('domcontentloaded');
  assert.equal(new URL(scriptPopup.url()).pathname, '/from-popup');
  await scriptPopup.close();
  await context.close();
});

test('address bar accepts multi-word search terms', async () => {
  const { context, page } = await newWorldPage();
  await page.locator('#mdm1-address').fill('two word search');
  await page.locator('#mdm1-address-form button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#world-frame').src.includes('duckduckgo.com/?q='));
  const src = await page.locator('#world-frame').getAttribute('src');
  assert.match(src, /q=two%20word%20search/);
  await context.close();
});

test('tabs, history navigation, and tab state survive a reload', async () => {
  const { context, page } = await newWorldPage();
  await page.locator('#mdm1-address').fill('https://example.com/first');
  await page.locator('#mdm1-address-form button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#world-frame').src === 'https://example.com/first');

  await page.locator('#mdm1-address').fill('https://example.com/second');
  await page.locator('#mdm1-address-form button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#world-frame').src === 'https://example.com/second');

  await page.locator('#mdm1-browser-history').click();
  await page.locator('#mdm1-history-list [data-history-index="0"]').click();
  await page.waitForFunction(() => document.querySelector('#world-frame').src === 'https://example.com/first');

  await page.locator('#mdm1-browser-new-tab').click();
  assert.equal(await page.locator('#mdm1-tabstrip [role="tab"]').count(), 3);
  await page.locator('#mdm1-address').fill('https://example.org/second-tab');
  await page.locator('#mdm1-address-form button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#world-frame').src === 'https://example.org/second-tab');
  await page.locator('#mdm1-browser-bookmark').click();
  await page.waitForFunction(() => document.querySelector('#mdm1-browser-bookmark').textContent.includes('محفوظ'));

  await page.locator('#mdm1-browser-history').click();
  await page.locator('#mdm1-history-clear-all').click();

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.MDM1Browser);
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('mdm1_world_browser_state_v2')));
  assert.equal(state.tabs.length, 3);
  assert.ok(state.tabs.some(tab => tab.url === 'https://example.org/second-tab'));
  assert.ok(state.tabs.every(tab => tab.history.length <= 1), 'clear-all must retain only each tab current URL');
  const favorites = await page.evaluate(() => JSON.parse(localStorage.getItem('mdm1_world_favorites_v1') || '[]'));
  assert.ok(favorites.some(item => item.url === 'https://example.org/second-tab'), 'bookmark must persist locally');
  await context.close();
});

test('offline navigation restores the PWA shell without caching query strings', async () => {
  const { context, page } = await newWorldPage();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.goto(baseUrl + '/world/?access_token=offline-secret', { waitUntil: 'domcontentloaded' });
  await page.locator('#mdm1-address-form').waitFor({ state: 'attached' });
  const cacheUrls = await page.evaluate(async () => {
    const names = await caches.keys();
    const urls = [];
    for (const name of names) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) urls.push(request.url);
    }
    return urls;
  });
  assert.equal(cacheUrls.some(url => url.includes('offline-secret') || url.includes('access_token=')), false);
  await context.setOffline(false);
  await context.close();
});

test('sensitive query values are not written to browser history storage', async () => {
  const { context, page } = await newWorldPage();
  await page.locator('#mdm1-address').fill('https://example.com/callback?access_token=private-value');
  await page.locator('#mdm1-address-form button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#world-frame').src.includes('access_token='));
  const stored = await page.evaluate(() => localStorage.getItem('mdm1_world_browser_state_v2') || '');
  assert.equal(stored.includes('private-value'), false);
  assert.equal(stored.includes('access_token'), false);

  await page.locator('#mdm1-address').fill('https://example.com/callback?client_secret=private-secret');
  await page.locator('#mdm1-address-form button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#world-frame').src.includes('client_secret='));
  const clientSecretStored = await page.evaluate(() => localStorage.getItem('mdm1_world_browser_state_v2') || '');
  assert.equal(clientSecretStored.includes('private-secret'), false);
  assert.equal(clientSecretStored.includes('client_secret'), false);
  await context.close();
});
