import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let server, browser, baseUrl;
const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.webmanifest':'application/manifest+json', '.svg':'image/svg+xml', '.png':'image/png' };

before(async () => {
  server = http.createServer(async (req,res) => {
    const pathname = new URL(req.url,'http://127.0.0.1').pathname;
    const relative = pathname === '/' || pathname === '/world/' ? 'world/index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
    const file = path.resolve(root,relative);
    if (!file.startsWith(root + path.sep)) return res.writeHead(403).end('Forbidden');
    try { const data = await fs.readFile(file); res.writeHead(200,{'Content-Type':mime[path.extname(file)] || 'application/octet-stream'}); res.end(data); }
    catch { res.writeHead(404).end('Not found'); }
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  baseUrl = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({headless:true});
});
after(async () => { if(browser) await browser.close(); if(server) await new Promise(resolve => server.close(resolve)); });

async function newWorldPage() {
  const context = await browser.newContext();
  const page = await context.newPage();
  await context.route('https://**/*',route => route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<!doctype html><title>External mock</title><p>External test page</p>'}));
  await page.goto(baseUrl + '/world/',{waitUntil:'domcontentloaded'});
  await page.locator('#world-search-form').waitFor({state:'visible'});
  await page.locator('#world-categories .world-category-toggle').first().click();
  await page.locator('#world-page-services .world-service-open').first().waitFor({state:'visible'});
  return {context,page};
}

test('service opens in a native top-level browser tab on the first click; World has no iframe',async () => {
  const {context,page} = await newWorldPage();
  const service = page.locator('#world-page-services .world-service-open').first();
  const expected = await service.getAttribute('data-url');
  const newPage = context.waitForEvent('page');
  await service.click();
  const tab = await newPage;
  await tab.waitForLoadState('domcontentloaded');
  assert.equal(tab.url(),expected);
  assert.equal(await page.locator('iframe').count(),0);
  assert.equal(await page.locator('#world-viewer').count(),0);
  await context.close();
});

test('address bar sends multi-word searches to DuckDuckGo in a real browser tab',async () => {
  const {context,page} = await newWorldPage();
  await page.locator('#world-address').fill('two word search');
  const newPage = context.waitForEvent('page');
  await page.locator('#world-address-form button[type=\"submit\"]').click();
  const tab = await newPage;
  await tab.waitForLoadState('domcontentloaded');
  const opened = new URL(tab.url());
  assert.equal(opened.hostname,'duckduckgo.com');
  assert.equal(opened.searchParams.get('q'),'two word search');
  await context.close();
});

test('Google sign-in starts the Supabase PKCE flow for this origin',async () => {
  const {context,page} = await newWorldPage();
  const link = page.locator('#world-google-login');
  assert.equal(await link.getAttribute('href'),'https://accounts.google.com/');
  assert.equal(await link.getAttribute('target'),'_blank');
  await link.click();
  await page.waitForURL(/\/auth\/v1\/authorize/, { timeout: 15000 });
  const opened = new URL(page.url());
  assert.match(opened.hostname, /supabase\.co$/);
  assert.equal(opened.searchParams.get('provider'),'google');
  assert.equal(opened.searchParams.get('code_challenge_method'),'s256');
  assert.ok(opened.searchParams.get('code_challenge'), 'PKCE challenge must be present');
  assert.equal(opened.searchParams.get('redirect_to'), baseUrl + '/world/');
  await context.close();
});

test('catalogue search keeps the user on World and filters multi-word queries',async () => {
  const {context,page} = await newWorldPage();
  await page.locator('#world-back').click();
  await page.locator('#world-search').fill('Google Chrome');
  await page.locator('#world-search-form button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#world-search-status').textContent.includes('نتيجة'));
  assert.equal(await page.locator('iframe').count(),0);
  await context.close();
});

test('catalogue entries render real site favicon images rather than emoji placeholders',async () => {
  const {context,page} = await newWorldPage();
  const logos = page.locator('#world-page-services .world-service-logo');
  assert.ok(await logos.count() > 0);
  assert.match(await logos.first().getAttribute('src'),/google\.com\/s2\/favicons|icons\.duckduckgo\.com\/ip3/);
  await context.close();
});
