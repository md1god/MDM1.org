const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'office', 'index.html'), 'utf8');
const boot = fs.readFileSync(path.join(root, 'office', 'boot-loader.js'), 'utf8');
const js = fs.readFileSync(path.join(root, 'office', 'workspace-v2.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'office', 'core-extras.css'), 'utf8');
const version = fs.readFileSync(path.join(root, 'office', 'VERSION'), 'utf8').trim();

test('Office v2 is loaded with a cache-busted runtime asset', () => {
  /* The boot loader is external now (CSP: no inline scripts); it takes the
     version from its own URL and appends it to every dynamic script. */
  assert.match(html, new RegExp('boot-loader\\.js\\?v=' + version + '(?:$|[^0-9A-Za-z])'));
  assert.match(boot, /document\.currentScript[\s\S]*v=\(\[\^&\]\+\)/);
  assert.match(boot, /workspace-v2\.js\?v=/);
  assert.match(fs.readFileSync(path.join(root, 'office', 'sw.js'), 'utf8'), new RegExp("var VERSION = '" + version + "'"));
});

test('guided setup uses the existing auth, vault and connector catalog', () => {
  assert.match(js, /signInWithGoogle/);
  assert.match(js, /vaultStatus/);
  assert.match(js, /connectors\.catalog/);
  assert.match(js, /data-v2-connector/);
  assert.match(js, /defaultAccess/);
  assert.doesNotMatch(js, /localStorage\.(setItem|getItem).*Key/i);
});

test('external execution is behind an explicit preview acknowledgement', () => {
  assert.match(js, /معاينة قبل التشغيل/);
  assert.match(js, /data-v2-ack/);
  assert.match(js, /تأكيد وتشغيل/);
  assert.match(js, /state\.mode === 'execution'/);
  assert.match(js, /typeof state\.execute === 'function'/);
});

test('v2 controls remain responsive and accessible', () => {
  assert.match(css, /workspace-v2-modal/);
  assert.match(css, /max-width: 520px/);
  assert.match(js, /role="dialog"/);
  assert.match(js, /aria-modal="true"/);
});
