// Runs the headless smoke test over every apps/*.html using one shared Chromium process.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

(async () => {
  const files = fs.readdirSync('apps')
    .filter((f) => f.endsWith('.html') && f !== 'index.html')
    .sort();
  const browser = await chromium.launch();
  let passed = 0;
  const failures = [];

  try {
    for (const file of files) {
      const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
      const errors = [];
      page.on('pageerror', (error) => errors.push('pageerror: ' + error.message));
      try {
        await page.route('**/*', (route) =>
          route.request().url().startsWith('file:') ? route.continue() : route.abort()
        );
        await page.goto('file://' + path.resolve('apps', file));
        await page.waitForTimeout(150);
        const count = await page.evaluate(() =>
          document.querySelectorAll('.app button, .app input, .app select, .app textarea, .app canvas').length
        );
        if (count < 3) errors.push('no interactive app elements found (' + count + ')');
        const buttons = await page.$$('.app button');
        for (const button of buttons.slice(0, 40)) {
          try { await button.click({ timeout: 800, force: true }); } catch (_) {}
        }
        if (errors.length) failures.push('FAIL apps/' + file + '\\n' + errors.join('\\n'));
        else passed++;
      } catch (error) {
        failures.push('FAIL apps/' + file + '\\n' + (error.stack || error.message));
      } finally {
        await page.close();
      }
      if ((passed + failures.length) % 25 === 0) {
        console.log('smoke progress: ' + (passed + failures.length) + '/' + files.length);
      }
    }
  } finally {
    await browser.close();
  }

  console.log('smoke: ' + passed + '/' + files.length + ' passed');
  if (failures.length) {
    console.error(failures.join('\\n\\n'));
    process.exitCode = 1;
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
