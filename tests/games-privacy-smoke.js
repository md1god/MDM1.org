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
    await page.waitForTimeout(700);
    assert.equal(external.length, 0, 'games page must make no third-party requests before consent');

    await page.locator('#gamesGrid .game-card').first().click();
    await page.waitForTimeout(250);
    assert.equal(external.length, 0, 'opening a game without consent must not contact the provider');
    assert.match(await page.locator('#gameFrame').getAttribute('src'), /about:blank/);

    await page.locator('#allowThirdPartyGames').click();
    await page.waitForFunction(() => document.querySelectorAll('#gamesGrid img[src^="https://img.gamemonetize.com/"]').length > 0, undefined, {timeout:10000});
    await page.waitForTimeout(350);
    assert.ok(external.length > 0, 'explicit consent should enable provider thumbnails');
    assert.ok(external.every(url => url.hostname === 'img.gamemonetize.com'), 'only allowlisted thumbnail host may load before a game is opened');

    await page.locator('#gamesGrid .game-card').first().click();
    await page.waitForFunction(() => {
      try { return new URL(document.getElementById('gameFrame').src).hostname === 'html5.gamemonetize.co'; }
      catch { return false; }
    }, undefined, {timeout:10000});
    assert.ok(external.some(url => url.hostname === 'html5.gamemonetize.co'), 'game iframe must use the allowlisted provider host');

    await page.locator('#btnClose').click();
    await page.locator('#manageGamePrivacy').click();
    await page.locator('#keepGamesPrivate').click();
    const requestCount = external.length;
    await page.locator('#gamesGrid .game-card').first().click();
    await page.waitForTimeout(350);
    assert.equal(external.length, requestCount, 'revoking consent must prevent subsequent third-party requests');
    assert.match(await page.locator('#gameFrame').getAttribute('src'), /about:blank/);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), 'mdm1_games_external_consent_v1'), null);

    console.log('PASS: no third-party requests before consent; provider host allowlist enforced; consent can be revoked.');
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
