'use strict';
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const headed = process.argv.includes('--headed');
const result = spawnSync(process.execPath, [
  '--test', '--test-force-exit', '--test-concurrency=1', '--test-timeout=90000',
  'research/test/browser-smoke.test.js',
  'research/test/browser-ui.test.js'
], {
  cwd: path.join(__dirname, '..'),
  stdio: 'inherit',
  env: Object.assign({}, process.env, { RUN_BROWSER_TESTS: '1', PW_HEADED: headed ? '1' : (process.env.PW_HEADED || '0') })
});
process.exit(result.status == null ? 1 : result.status);
