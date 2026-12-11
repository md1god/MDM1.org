'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path'); const { spawn } = require('child_process');

const BRIDGE = path.join(__dirname, '..', '..', 'bridge', 'mufassir-bridge.js');

function mktmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'mufassir-bridge-')); }

async function startBridge(root, extra = [], app = false) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [BRIDGE, '--root', root, '--port', String(port), ...(app ? [] : ['--no-app']), ...extra], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; let token = null; let resolveReady; const ready = new Promise(r => { resolveReady = r; });
  const timer = setTimeout(() => resolveReady(false), 8000);
  child.stdout.on('data', d => { out += d.toString(); const m = out.match(/X-Mufassir-Token:\s*([a-f0-9]+)/); if (m && !token) { token = m[1]; clearTimeout(timer); resolveReady(true); } });
  child.stderr.on('data', d => { out += d.toString(); });
  const ok = await ready;
  return { child, port, token, ok, output: () => out, stop: () => { try { child.kill(); } catch (e) {} } };
}

async function api(port, token, p, init = {}) {
  const headers = Object.assign({ 'X-Mufassir-Token': token || '' }, init.headers || {});
  if (init.body != null && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const res = await fetch(`http://127.0.0.1:${port}/mufassir-api/${p}`, Object.assign({}, init, { headers }));
  const txt = await res.text(); let data = null; try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = { raw: txt }; }
  return { status: res.status, data };
}

test('secure local bridge: real folder read/write, traversal + symlink + confirmation + log + readonly', async (t) => {
  const root = mktmp(); const outside = mktmp();
  // structure inside granted root
  fs.mkdirSync(path.join(root, 'Quran')); fs.writeFileSync(path.join(root, 'Quran', '1.txt'), 'الحمد لله', 'utf8'); fs.writeFileSync(path.join(root, 'note.md'), '# ملاحظة', 'utf8');
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'TOPSECRET', 'utf8');
  // attempt symlink escape (junction works without admin on Windows; file symlink may need privileges)
  let symlinkCreated = false;
  try { fs.symlinkSync(outside, path.join(root, 'escape'), 'junction'); symlinkCreated = true; } catch (e) { try { fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'escape-link')); symlinkCreated = true; } catch (e2) { symlinkCreated = false; } }

  const b = await startBridge(root); assert.ok(b.ok, 'bridge started: ' + b.output()); assert.ok(b.token);
  try {
    // roots
    let r = await api(b.port, b.token, 'roots'); assert.equal(r.status, 200); assert.equal(r.data.roots[0].id, 'root0');
    // auth required
    r = await api(b.port, '', 'roots'); assert.equal(r.status, 401);
    // list inside
    r = await api(b.port, b.token, 'list?root=root0&path=' + encodeURIComponent('')); assert.equal(r.status, 200); assert.ok(r.data.entries.some(e => e.name === 'Quran'));
    r = await api(b.port, b.token, 'list?root=root0&path=Quran'); assert.ok(r.data.entries.some(e => e.name === '1.txt'));
    // read inside
    r = await api(b.port, b.token, 'read?root=root0&path=' + encodeURIComponent('Quran/1.txt') + '&encoding=base64'); assert.equal(r.status, 200); assert.ok(Buffer.from(r.data.base64, 'base64').toString('utf8').includes('الحمد'));
    // write inside (create new)
    r = await api(b.port, b.token, 'write', { method: 'POST', body: JSON.stringify({ root: 'root0', path: 'Results/out.txt', base64: Buffer.from('نتيجة', 'utf8').toString('base64') }) });
    assert.equal(r.status, 200, JSON.stringify(r.data)); assert.ok(fs.readFileSync(path.join(root, 'Results', 'out.txt'), 'utf8').includes('نتيجة'));
    // overwrite requires confirm
    r = await api(b.port, b.token, 'write', { method: 'POST', body: JSON.stringify({ root: 'root0', path: 'Results/out.txt', base64: Buffer.from('x').toString('base64'), overwrite: true }) });
    assert.equal(r.status, 409); assert.equal(r.data.code, 'NEEDS_CONFIRM');
    // with confirm -> ok
    r = await api(b.port, b.token, 'write', { method: 'POST', body: JSON.stringify({ root: 'root0', path: 'Results/out.txt', base64: Buffer.from('x').toString('base64'), overwrite: true, confirm: true }) });
    assert.equal(r.status, 200);

    // ---- traversal / escape attempts ----
    const attacks = ['../secret.txt', '..', 'a/../../x', 'Quran/../../' + path.basename(outside) + '/secret.txt', encodeURIComponent('../secret.txt'), '%2e%2e/secret.txt', path.join(outside, 'secret.txt'), outside + '/secret.txt', 'C:/Windows/system32', 'C:\\Windows', '\\\\server\\share', 'a\0b'];
    for (const atk of attacks) {
      const rr = await api(b.port, b.token, 'read?root=root0&path=' + encodeURIComponent(atk) + '&encoding=base64');
      assert.ok(rr.status === 403 || rr.status === 400, 'atk ' + atk + ' -> ' + rr.status);
      assert.ok(!JSON.stringify(rr.data || {}).includes('TOPSECRET'), 'no secret leaked: ' + atk);
    }
    // cannot read outside granted root at all
    const outsideRead = await api(b.port, b.token, 'read?root=root0&path=' + encodeURIComponent(path.relative(root, path.join(outside, 'secret.txt'))) + '&encoding=base64');
    assert.ok(outsideRead.status >= 400); assert.ok(!JSON.stringify(outsideRead.data || {}).includes('TOPSECRET'));

    // ---- symlink rejection ----
    if (symlinkCreated) {
      const link = fs.existsSync(path.join(root, 'escape')) ? 'escape' : 'escape-link';
      const rr = await api(b.port, b.token, 'list?root=root0&path=' + link); assert.ok(rr.status === 403 || rr.status === 400, 'symlink list ' + rr.status);
      const rs = await api(b.port, b.token, 'read?root=root0&path=' + encodeURIComponent(link + '/secret.txt') + '&encoding=base64'); assert.ok(rs.status >= 400); assert.ok(!JSON.stringify(rs.data || {}).includes('TOPSECRET'));
    } else { t.diagnostic('symlink creation not permitted on this platform/user; symlink rejection logic present in bridge (lstat) but not exercised'); }

    // ---- delete requires confirm ----
    r = await api(b.port, b.token, 'delete', { method: 'POST', body: JSON.stringify({ root: 'root0', path: 'Results/out.txt' }) }); assert.equal(r.status, 400); assert.equal(r.data.code, 'CONFIRM_REQUIRED');
    assert.ok(fs.existsSync(path.join(root, 'Results', 'out.txt')));
    r = await api(b.port, b.token, 'delete', { method: 'POST', body: JSON.stringify({ root: 'root0', path: 'Results/out.txt', confirm: true }) }); assert.equal(r.status, 200); assert.ok(!fs.existsSync(path.join(root, 'Results', 'out.txt')));
    // cannot delete root
    r = await api(b.port, b.token, 'delete', { method: 'POST', body: JSON.stringify({ root: 'root0', path: '', confirm: true }) }); assert.ok(r.status >= 400);

    // ---- operation log (no contents) ----
    const logFile = path.join(root, '.mufassir', 'operations.log');
    assert.ok(fs.existsSync(logFile)); const log = fs.readFileSync(logFile, 'utf8'); assert.ok(!log.includes('TOPSECRET')); assert.ok(log.includes('"kind"'));
  } finally { b.stop(); }
});

test('bridge readonly mode rejects writes + deletes', async () => {
  const root = mktmp(); fs.writeFileSync(path.join(root, 'a.txt'), 'x', 'utf8');
  const b = await startBridge(root, ['--readonly']); assert.ok(b.ok); 
  try {
    let r = await api(b.port, b.token, 'write', { method: 'POST', body: JSON.stringify({ root: 'root0', path: 'b.txt', base64: 'eA==' }) }); assert.equal(r.status, 400); assert.equal(r.data.code, 'READONLY');
    r = await api(b.port, b.token, 'delete', { method: 'POST', body: JSON.stringify({ root: 'root0', path: 'a.txt', confirm: true }) }); assert.equal(r.data.code, 'READONLY'); assert.ok(fs.existsSync(path.join(root, 'a.txt')));
    r = await api(b.port, b.token, 'read?root=root0&path=a.txt&encoding=base64'); assert.equal(r.status, 200);   // read still works
    // Read-only means untouched: the bridge keeps its log in memory, not in the granted root.
    assert.ok(!fs.existsSync(path.join(root, '.mufassir')), 'readonly bridge must not write into the root');
  } finally { b.stop(); }
});

test('served app responses are not frameable by another site and declare a fixed type', async () => {
  const root = mktmp(); const b = await startBridge(root, [], true); assert.ok(b.ok);
  try {
    const res = await fetch('http://127.0.0.1:' + b.port + '/');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.match(res.headers.get('content-security-policy') || '', /frame-ancestors 'self'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  } finally { b.stop(); }
});

test('bridge root scoping: cannot escape granted root via mkdir/write', async () => {
  const root = mktmp(); const b = await startBridge(root); assert.ok(b.ok);
  try {
    let r = await api(b.port, b.token, 'mkdir', { method: 'POST', body: JSON.stringify({ root: 'root0', path: '../evil' }) }); assert.ok(r.status >= 400);
    r = await api(b.port, b.token, 'write', { method: 'POST', body: JSON.stringify({ root: 'root0', path: '../evil.txt', base64: 'eA==' }) }); assert.ok(r.status >= 400); assert.ok(!fs.existsSync(path.join(root, '..', 'evil.txt')));
    r = await api(b.port, b.token, 'read?root=root999&path=x'); assert.ok(r.status >= 400);   // unknown root denied
  } finally { b.stop(); }
});


test('CORS/origin: external site cannot call bridge even with token', async () => {
  const root = mktmp(); fs.writeFileSync(path.join(root, 'a.txt'), 'x', 'utf8');
  const b = await startBridge(root); assert.ok(b.ok);
  try {
    const res = await fetch('http://127.0.0.1:' + b.port + '/mufassir-api/roots', { headers: { 'X-Mufassir-Token': b.token, 'Origin': 'http://evil.example.com' } });
    assert.equal(res.status, 403); const d = await res.json(); assert.equal(d.code, 'ORIGIN_DENIED');
  } finally { b.stop(); }
});

test('opencode endpoint: live model list, chat through the CLI (stdin), bearer auth, validation', { skip: process.platform === 'win32' }, async (t) => {
  const root = mktmp(); const bin = mktmp();
  const fake = path.join(bin, 'opencode');
  fs.writeFileSync(fake, `#!/bin/sh
if [ "$1" = "models" ]; then printf 'opencode/alpha-free\\nopencode/beta\\nsome junk line\\n'; exit 0; fi
if [ "$1" = "run" ]; then MSG=$(cat); printf '\\033[0m> build · $2\\nمرحبا من %s | got:%s\\n' "$3" "$(printf %s "$MSG" | head -c 600 | tr '\\n' ' ')"; exit 0; fi
exit 1
`, { mode: 0o755 });
  process.env.OPENCODE_BIN = fake;
  const b = await startBridge(root, ['--readonly']); assert.ok(b.ok, b.output());
  try {
    const base = `http://127.0.0.1:${b.port}/mufassir-api/opencode/v1`;
    const bearer = { Authorization: 'Bearer ' + b.token, 'Content-Type': 'application/json' };
    assert.equal((await fetch(base + '/models')).status, 401);
    const m = await (await fetch(base + '/models', { headers: bearer })).json();
    assert.deepEqual(m.data.map(x => x.id), ['alpha-free', 'beta']);
    const bad = await fetch(base + '/chat/completions', { method: 'POST', headers: bearer, body: JSON.stringify({ model: 'x; rm -rf /', messages: [] }) });
    assert.equal(bad.status, 400);
    const none = await fetch(base + '/chat/completions', { method: 'POST', headers: bearer, body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }) });
    assert.equal(none.status, 400);
    const ok = await (await fetch(base + '/chat/completions', { method: 'POST', headers: bearer, body: JSON.stringify({ model: 'alpha-free', messages: [{ role: 'system', content: 'S' }, { role: 'user', content: 'سؤال "مقتبس" $(x)' }] }) })).json();
    const text = ok.choices[0].message.content;
    assert.ok(text.includes('opencode/alpha-free'), text);
    assert.ok(text.includes("سؤال"), 'prompt reached the CLI through stdin: ' + text);
    assert.equal(text.includes('\x1b'), false);
  } finally { b.stop(); delete process.env.OPENCODE_BIN; }
});

test('opencode endpoint: clear error when opencode is not installed', { skip: process.platform === 'win32' }, async () => {
  const root = mktmp();
  process.env.OPENCODE_BIN = '/nonexistent/opencode-xyz';
  const b = await startBridge(root, ['--readonly']); assert.ok(b.ok);
  try {
    const r = await fetch(`http://127.0.0.1:${b.port}/mufassir-api/opencode/v1/models`, { headers: { Authorization: 'Bearer ' + b.token } });
    assert.equal(r.status, 503);
    assert.match((await r.json()).error.message, /غير مثبّت/);
  } finally { b.stop(); delete process.env.OPENCODE_BIN; }
});

test('DNS-rebinding guard: a non-loopback Host header is refused (API and app), loopback still works', async () => {
  const root = mktmp();
  const b = await startBridge(root, [], true); assert.ok(b.ok, b.output());
  const http = require('http');
  const get = (host, p, headers) => new Promise((resolve, reject) => {
    const rq = http.request({ host: '127.0.0.1', port: b.port, path: p, method: 'GET', headers: Object.assign({ Host: host }, headers || {}) }, (res) => { let d = ''; res.on('data', c => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d })); });
    rq.on('error', reject); rq.end();
  });
  try {
    let r = await get('evil.example:' + b.port, '/mufassir-api/health', { 'X-Mufassir-Token': b.token });
    assert.equal(r.status, 403); assert.match(r.body, /HOST_DENIED/);
    r = await get('rebind.attacker.test', '/index.html'); assert.equal(r.status, 403);
    r = await get('localhost:' + b.port, '/mufassir-api/health', { 'X-Mufassir-Token': b.token }); assert.equal(r.status, 200);
    r = await get('127.0.0.1:' + b.port, '/mufassir-api/health', { 'X-Mufassir-Token': b.token }); assert.equal(r.status, 200);
  } finally { b.stop(); }
});
