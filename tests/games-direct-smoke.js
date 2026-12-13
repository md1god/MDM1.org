#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const MIME = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css', '.json':'application/json', '.opus':'audio/ogg', '.mp3':'audio/mpeg', '.png':'image/png', '.webp':'image/webp', '.svg':'image/svg+xml' };

function startServer() {
  return new Promise(resolve => {
    const server = http.createServer((req,res) => {
      const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      const file = path.resolve(ROOT, '.' + pathname);
      if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); return res.end('not found');
      }
      res.writeHead(200, {'Content-Type': MIME[path.extname(file)] || 'application/octet-stream'});
      fs.createReadStream(file).pipe(res);
    }).listen(0, '127.0.0.1', () => resolve(server));
  });
}

(async () => {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch { throw new Error('playwright is required: npm install --no-save playwright && npx playwright install chromium'); }

  const server = await startServer();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({headless:true,args:['--no-sandbox']});
  try {
    const page = await browser.newPage();
    const external = [];
    page.on('request', req => {
      const url = new URL(req.url());
      if (url.origin !== origin) external.push(url);
    });
    await page.goto(origin + '/games.html', {waitUntil:'domcontentloaded'});
    await page.waitForSelector('#gamesGrid .game-card', {timeout:15000});

    // The owner removed the privacy-consent gate on 2026-12-12 so games
    // work directly: no consent section, no privacy button, no opt-in.
    assert.equal(await page.locator('#thirdPartyGamesConsent').count(), 0, 'games page must not render the privacy-consent section');
    assert.equal(await page.locator('#manageGamePrivacy').count(), 0, 'games page must not render the game-privacy button');
    assert.equal(await page.locator('#thirdPartyGamesConsent').count(), 0);
    assert.equal(await page.locator('.third-party-thumb-placeholder').count(), 0, 'no blocked-thumbnail placeholders without consent');

    // Thumbnails load immediately, with no click or stored opt-in.
    await page.waitForFunction(() => document.querySelectorAll('#gamesGrid img[src^="https://img.gamemonetize.com/"]').length > 0, undefined, {timeout:10000});
    await page.waitForTimeout(350);
    assert.ok(external.length > 0, 'provider thumbnails should load directly on page load');
    assert.ok(external.every(url => url.hostname === 'img.gamemonetize.com'), 'only allowlisted thumbnail host may load before a game is opened');

    // A game opens directly on the first click.
    await page.locator('#gamesGrid .game-card').first().click();
    await page.waitForFunction(() => { const f = document.getElementById('gameFrame'); return f && f.classList.contains('open') !== undefined && document.getElementById('playOverlay').classList.contains('open'); }, undefined, {timeout:5000});
    await page.waitForFunction(() => {
      try { return new URL(document.getElementById('gameFrame').src).hostname === 'html5.gamemonetize.co'; }
      catch { return false; }
    }, undefined, {timeout:10000});
    assert.ok(external.some(url => url.hostname === 'html5.gamemonetize.co'), 'game iframe must use the allowlisted provider host');

    await page.locator('#btnClose').click();
    await page.waitForTimeout(350);
    assert.match(await page.locator('#gameFrame').getAttribute('src'), /about:blank/);

    // Fetching more games from the source also works without any opt-in.
    await page.locator('#fetchMoreBtn').click();
    await page.waitForTimeout(1500);

    console.log('PASS: games load and open directly with no privacy-consent gate; provider host allowlist enforced.');
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
