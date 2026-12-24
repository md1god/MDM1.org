'use strict';
/* Static regression guards for the Explorer deployment shell. The live HTML is
 * produced by scripts/inject_menu_and_card.py, so a source-only check of
 * Explorer/index.html cannot catch an injected inline script or autoplay. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const injector = fs.readFileSync(path.join(ROOT, 'scripts/inject_menu_and_card.py'), 'utf8');

let cachedPython;
function resolvePython() {
  if (cachedPython) return cachedPython;
  const candidates = [process.env.PYTHON, 'python3', 'python', 'py'].filter(Boolean);
  for (const cmd of candidates) {
    const probe = spawnSync(cmd, ['-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf8' });
    if (probe.status === 0 && String(probe.stdout || '').trim() === '3') {
      cachedPython = cmd;
      return cmd;
    }
  }
  throw new Error('Python 3 is required for the menu injector tests; set PYTHON to the interpreter path');
}

test('injected site menu loads an external same-origin handler', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'js', 'mdm1-menu.js')), 'js/mdm1-menu.js must exist');
  assert.match(injector, /EXTERNAL_MENU_SCRIPT = \('<script src="\/js\/mdm1-menu\.js\?v=' \+/);
  assert.match(injector, /hexdigest\(\)\[:8\]/, 'menu script URL must stay content-hashed');
  assert.match(injector, /elif not is_explorer and MENU_SCRIPT_RE\.search\(text\)/, 'Explorer must not receive a menu handler even when a script tag is already present');
  assert.ok(!/block = \(.*menu\["script"\]/.test(injector), 'injector must not inline the menu script');
});

test('hidden menu stubs are replaced by the real menu', () => {
  assert.match(injector, /STUB_BUTTON = re\.compile/, 'injector must drop hidden button stubs');
  assert.match(injector, /HAS_MENU[^\n]*\(\?!\[\^>\]\*\\bhidden\\b\)/, 'a hidden stub must not count as a real menu');
  const office = fs.readFileSync(path.join(ROOT, 'office', 'index.html'), 'utf8');
  assert.doesNotMatch(office, /<button id="mdm1m-btn" hidden/, 'Office source no longer ships an obsolete hidden menu stub');
  const fixture = '<!doctype html><html><head></head><body><button id="mdm1m-btn" hidden aria-hidden="true"></button></body></html>';
  const transformed = transformWithInjector('office/index.html', fixture);
  assert.match(transformed, /id="mdm1m-btn"/, 'the injector adds the real menu');
  assert.doesNotMatch(transformed, /id="mdm1m-btn" hidden/, 'the injector removes the hidden stub before adding the real menu');
});

test('Explorer CSP keeps script-src free of unsafe-inline', () => {
  const html = fs.readFileSync(path.join(ROOT, 'Explorer', 'index.html'), 'utf8');
  const match = html.match(/Content-Security-Policy" content="([^"]+)"/i);
  assert.ok(match, 'Explorer CSP must be present');
  const scriptSrc = (match[1].split(';').map((p) => p.trim()).find((p) => /^script-src\b/.test(p)) || '');
  assert.ok(scriptSrc.includes("'self'"));
  assert.ok(!scriptSrc.includes("'unsafe-inline'"), 'strict CSP must not be weakened');
});

test('Explorer app pages do not receive autoplaying background music', () => {
  assert.match(injector, /skip_music=\("Explorer" in p\.parts\)/);
});


function transformWithInjector(pageKey, source, options = {}) {
  const skipMusic = pageKey.startsWith('Explorer/');
  const py = [
    'import importlib.util, json, pathlib, sys',
    'root = pathlib.Path.cwd()',
    'spec = importlib.util.spec_from_file_location("site_injector", root / "scripts" / "inject_menu_and_card.py")',
    'module = importlib.util.module_from_spec(spec)',
    'spec.loader.exec_module(module)',
    'menu = module.extract_homepage_menu(root)',
    'payload = json.loads(sys.stdin.buffer.read().decode("utf-8"))',
    'out = module.transform(payload["source"], menu, v3d=("v3d", "v3d"), skip_music=payload["skipMusic"], app_manifest="/sample.webmanifest", rel_key=payload["pageKey"], slug="sample", auth_v="auth", page_key=payload["pageKey"], polish_v=("polish-css", "polish-js"), core_v=("core-css", "core-pages", "core-global", "core-pages-js"))',
    'sys.stdout.buffer.write(out.encode("utf-8"))',
  ].join('\n');
  const payload = JSON.stringify({ source, pageKey, skipMusic });
  return execFileSync(resolvePython(), ['-c', py], {
    cwd: ROOT,
    encoding: 'utf8',
    input: payload,
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
  });
}

test('the deployed Explorer shell is isolated from every site-wide overlay', () => {
  const source = fs.readFileSync(path.join(ROOT, 'Explorer', 'index.html'), 'utf8');
  const html = transformWithInjector('Explorer/index.html', source);
  for (const injected of [
    'mdm1m-btn', 'mdm1m-panel', '/js/mdm1-menu.js', 'mdm1-auth-button.js',
    '/js/lang.js', 'music-resume.js', 'mdm1-3d.js', 'app-pwa.js',
    'mdm1-topcta', 'mdm1-pro-polish.css', 'mdm1-pro-polish.js',
    'mdm1-sitebar', 'id="particles"'
  ]) assert.ok(!html.includes(injected), 'Explorer must not receive ' + injected);
  assert.match(html, /office-auth\.js/, 'Explorer keeps its own Google account and sync flow');
  assert.match(html, /research\/cloud-sync\.js/, 'Explorer keeps its own cloud-sync client');
  assert.match(html, /rel="manifest"/, 'Explorer keeps its own PWA manifest');
  assert.match(html, /name="mdm1-standalone"/, 'the deployment verifier recognizes the standalone shell');
  assert.match(html, /name="twitter:title"/, 'the standalone shell keeps its own share title');
  assert.match(html, /name="twitter:description"/, 'the standalone shell keeps its own share description');
  for (const pattern of [
    /property="og:image"/, /property="og:title"/, /property="og:description"/,
    /property="og:url"/, /rel="canonical"/, /name="twitter:card"/,
    /name="theme-color"/, /rel="icon"/
  ]) assert.match(html, pattern, 'standalone shell keeps required share and theme metadata');
});

test('regular site pages still receive the shared site menu and account button', () => {
  const source = '<!doctype html><html lang="ar"><head><meta charset="utf-8"><title>Example</title></head><body><main>Example page</main></body></html>';
  const html = transformWithInjector('pages/example.html', source);
  assert.match(html, /id="mdm1m-btn"/);
  assert.match(html, /\/js\/mdm1-menu\.js\?v=/);
  assert.match(html, /mdm1-auth-button\.js\?v=auth/);
  assert.match(html, /\/js\/lang\.js\?v=20261203notranslate/);
  assert.match(html, /mdm1-3d\.js\?v=v3d/);
  assert.match(html, /class="mdm1-topcta"/);
  assert.match(html, /mdm1-pro-polish\.css/);
  assert.match(html, /app-pwa\.js/);
});


test('Explorer portal and legacy office pages retain regular site metadata and chrome', () => {
  for (const filename of ['portal.html', 'legacy-office.html']) {
    const source = fs.readFileSync(path.join(ROOT, 'Explorer', filename), 'utf8');
    const html = transformWithInjector('Explorer/' + filename, source);
    assert.match(html, /mdm1-pro-polish\.css/, filename + ' keeps site polish CSS');
    assert.match(html, /mdm1-pro-polish\.js/, filename + ' keeps site polish JavaScript');
    assert.match(html, /name="twitter:title"/, filename + ' gets a Twitter title');
    assert.match(html, /name="twitter:description"/, filename + ' gets a Twitter description');
    for (const pattern of [
      /property="og:image"/, /property="og:title"/, /property="og:description"/,
      /name="twitter:card"/, /name="theme-color"/, /rel="icon"/
    ]) assert.match(html, pattern, filename + ' meets the deployment metadata contract');
  }
});
