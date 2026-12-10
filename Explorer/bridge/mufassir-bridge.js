#!/usr/bin/env node
/* المفسّر — secure local file bridge.
   Serves the app (read-only) AND a restricted file API scoped to explicitly granted roots.
   - No access outside granted roots. Blocks path traversal, absolute paths, drive letters, UNC, NUL.
   - Windows uses a native handle-relative helper; Linux/macOS use held directory
     descriptors and O_NOFOLLOW for every component. Unsupported hosts fail closed.
   - File operations remain anchored to opened directory handles to avoid path races.
   - Destructive ops (delete / overwrite) require explicit confirmation.
   - Read-only mode available. Append-only operation log inside `.mufassir/` (never logs file contents/secrets).
   - CORS limited to localhost origins. Random per-run token.
   Native Windows helper + Node built-ins; no secrets stored in the repo. */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');
const safepath = require(path.join(__dirname, '..', 'research', 'safepath.js'));
const safeFs = require(path.join(__dirname, 'safe-fs.js'));

const IS_WIN = process.platform === 'win32';
const APP_ROOT = path.resolve(__dirname, '..');           // Explorer/
const MAX_READ = 64 * 1024 * 1024;                        // 64 MB read cap
const MAX_WRITE = 64 * 1024 * 1024;

function parseArgs(argv) {
  const args = { roots: [], port: 8787, host: '127.0.0.1', readonly: false, app: true };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root' && argv[i + 1]) args.roots.push(argv[++i]);
    else if (a === '--port' && argv[i + 1]) args.port = parseInt(argv[++i], 10) || 8787;
    else if (a === '--host' && argv[i + 1]) args.host = argv[++i];
    else if (a === '--readonly') args.readonly = true;
    else if (a === '--no-app') args.app = false;
  }
  return args;
}

const args = parseArgs(process.argv);
const bindHost = String(args.host || '').toLowerCase().replace(/^\[|\]$/g, '');
if (bindHost !== '127.0.0.1' && bindHost !== 'localhost' && bindHost !== '::1') {
  console.error('رفض ربط الجسر بعنوان غير محلي؛ الجسر يدعم loopback فقط.');
  process.exit(2);
}
if (!args.roots.length) { console.error('لا يوجد مجلد مصرّح. استخدم --root <المجلد>.'); process.exit(2); }

const TOKEN = crypto.randomBytes(24).toString('hex');
const roots = {};                                         // id -> {path, name, real, readonly, log}
args.roots.forEach((p, i) => {
  const abs = path.resolve(p);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) { console.error('مجلد غير موجود: ' + abs); process.exit(2); }
  const real = fs.realpathSync(abs);
  const id = 'root' + i;
  roots[id] = { path: abs, name: path.basename(abs) || abs, real: real, readonly: args.readonly, log: [], changes: [], seq: 0 };
});

// file watching (best-effort; clients still re-scan for correctness)
for (const id of Object.keys(roots)) { try { fs.watch(roots[id].real, { recursive: true }, (event, name) => { try { roots[id].changes.push({ seq: ++roots[id].seq, event, name: name ? name.toString() : null, t: new Date().toISOString() }); if (roots[id].changes.length > 1000) roots[id].changes.shift(); } catch (e) {} }); } catch (e) {} }

/* Validate the lexical path and select an explicitly granted root.
   All filesystem traversal is performed by safe-fs relative to held descriptors/handles. */
function resolveSafe(rootId, relInput) {
  const root = roots[rootId];
  if (!root) { const e = new Error('مجلد غير مصرّح'); e.code = 'ROOT_DENIED'; throw e; }
  const clean = safepath.cleanRelativePath(relInput || '');
  return { root, rootId, rel: clean };
}

function assertWritable(root) { if (root.readonly) { const e = new Error('المجلد للقراءة فقط'); e.code = 'READONLY'; throw e; } }

function logOp(root, kind, detail) {
  const entry = { t: new Date().toISOString(), kind, detail: sanitize(detail) };
  root.log.push(entry); if (root.log.length > 2000) root.log.shift();
  // A read-only grant must stay untouched: keep the in-memory log only.
  if (root.readonly || !safeFs.IS_SECURE_SUPPORTED) return;
  try { safeFs.append(root.real, '.mufassir/operations.log', JSON.stringify(entry) + '\n'); }
  catch (e) { /* logging must never break the requested operation */ }
}
function sanitize(d) { if (!d) return {}; const o = {}; for (const k of Object.keys(d)) { if (k === 'content' || k === 'text' || k === 'data' || k === 'base64' || k === 'token') continue; o[k] = d[k]; } return o; }

const SKIP = new Set(['.git', 'node_modules', '.mufassir', '.DS_Store', '$RECYCLE.BIN', 'System Volume Information']);

function sendJson(res, code, obj) { const body = Buffer.from(JSON.stringify(obj), 'utf8'); res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length }); res.end(body); }
function readBody(req, limit) { return new Promise((resolve, reject) => { let n = 0; const chunks = []; req.on('data', (c) => { n += c.length; if (n > (limit || MAX_WRITE)) { reject(new Error('الجسم كبير جداً')); req.destroy(); return; } chunks.push(c); }); req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject); }); }
function cors(req, res) {
  const origin = req.headers.origin || '';
  const ok = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(origin);
  if (ok) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Mufassir-Token, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  return ok || !origin;                                     // non-browser (curl/tests) allowed; browsers need localhost origin
}

function auth(req) {
  let value = req.headers['x-mufassir-token'];
  // OpenAI-style clients send the same token as "Authorization: Bearer <token>" (used by the OpenCode endpoint below)
  if (typeof value !== 'string' && typeof req.headers.authorization === 'string') value = req.headers.authorization.replace(/^Bearer\s+/i, '');
  if (typeof value !== 'string') return false;
  const supplied = Buffer.from(value, 'utf8');
  const expected = Buffer.from(TOKEN, 'utf8');
  if (supplied.length !== expected.length) return false;
  return crypto.timingSafeEqual(supplied, expected);
}


/* ---------- OpenCode through its own CLI (free models only work inside OpenCode's own program) ----------
   OpenAI-compatible: GET /mufassir-api/opencode/v1/models, POST /mufassir-api/opencode/v1/chat/completions.
   The prompt goes to the CLI on stdin (never on the command line); the model id is validated; standalone mode denies every tool permission. */
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._\-]{0,80}$/;
const OC_BIN = process.env.OPENCODE_BIN || 'opencode';
let ocBusy = 0;
function runOpencode(cliArgs, input, timeoutMs) {
  return new Promise((resolve, reject) => {
    const denyTools = JSON.stringify({ '*': 'deny' });
    const env = Object.assign({}, process.env, { OPENCODE_ENABLE_EXA: '0', OPENCODE_PERMISSION: denyTools, OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: { '*': 'deny' } }), OPENCODE_DISABLE_DEFAULT_PLUGINS: 'true', OPENCODE_AUTO_SHARE: 'false' }); delete env.OPENCODE_API_KEY;   // the CLI uses its own free access, like the repo's verified pipelines
    let child;
    const dir = require('os').tmpdir();
    try { child = spawn(OC_BIN, cliArgs, { cwd: dir, env, shell: IS_WIN, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); }
    catch (e) { reject(Object.assign(new Error('تعذّر تشغيل opencode'), { code: 'OPENCODE_MISSING' })); return; }
    let out = '', err = '', done = false;
    const timer = setTimeout(() => { if (done) return; done = true; try { child.kill('SIGKILL'); } catch (e) {} reject(Object.assign(new Error('انتهت مهلة opencode'), { code: 'OPENCODE_TIMEOUT' })); }, timeoutMs);
    child.stdout.on('data', d => { out += d; if (out.length > 2e6) out = out.slice(0, 2e6); });
    child.stderr.on('data', d => { err += d; if (err.length > 2e5) err = err.slice(0, 2e5); });
    child.on('error', e => { if (done) return; done = true; clearTimeout(timer); reject(Object.assign(new Error(e.code === 'ENOENT' ? 'opencode غير مثبّت على هذا الجهاز' : 'تعذّر تشغيل opencode'), { code: e.code === 'ENOENT' ? 'OPENCODE_MISSING' : 'OPENCODE_FAILED' })); });
    child.on('close', code => { if (done) return; done = true; clearTimeout(timer); resolve({ code, out: out.replace(ANSI, ''), err: err.replace(ANSI, '') }); });
    try { child.stdin.on('error', () => {}); child.stdin.end(input || ''); } catch (e) {}
  });
}
async function opencodeModels() {
  const r = await runOpencode(['--standalone', 'models', 'opencode'], '', 60000);
  const ids = [];
  r.out.split(/\r?\n/).forEach(line => { const m = /^\s*opencode\/([A-Za-z0-9][A-Za-z0-9._\-]*)\s*$/.exec(line); if (m) ids.push(m[1]); });
  return Array.from(new Set(ids));
}
function promptFromMessages(messages) {
  const parts = [];
  (Array.isArray(messages) ? messages : []).forEach(m => {
    if (!m || typeof m.content !== 'string' || !m.content.trim()) return;
    const role = m.role === 'system' ? 'تعليمات النظام' : (m.role === 'assistant' ? 'المساعد' : 'المستخدم');
    parts.push(role + ':\n' + m.content);
  });
  return 'أجب بنص فقط. لا تستخدم أي أداة ولا تقرأ أو تكتب ملفات ولا تشغّل أوامر.\n\n' + parts.join('\n\n');
}
async function handleOpencode(api, req, res, url) {
  const sub = api.slice('opencode/v1/'.length);
  if (sub === 'models' && req.method === 'GET') {
    if (ocBusy >= 2) { sendJson(res, 429, { error: { message: 'جسر OpenCode مشغول؛ أعد المحاولة بعد لحظات', code: 'BUSY' } }); return; }
    ocBusy++;
    try {
      const ids = await opencodeModels();
      sendJson(res, 200, { object: 'list', data: ids.map(id => ({ id, object: 'model', owned_by: 'opencode' })) });
    } finally { ocBusy--; }
    return;
  }
  if (sub === 'chat/completions' && req.method === 'POST') {
    const body = JSON.parse((await readBody(req, 1024 * 1024)).toString('utf8') || '{}');
    const model = String(body.model || '');
    if (!MODEL_ID.test(model)) { sendJson(res, 400, { error: { message: 'اختر نموذجاً من القائمة (معرّف النموذج مفقود أو غير صالح)', code: 'MODEL_INVALID' } }); return; }
    if (ocBusy >= 2) { sendJson(res, 429, { error: { message: 'جسر OpenCode مشغول؛ أعد المحاولة بعد لحظات', code: 'BUSY' } }); return; }
    const prompt = promptFromMessages(body.messages);
    if (prompt.length > 128 * 1024) { sendJson(res, 413, { error: { message: 'حجم الطلب أكبر من الحد المسموح', code: 'PROMPT_TOO_LARGE' } }); return; }
    ocBusy++;
    try {
      const r = await runOpencode(['--standalone', 'run', '-m', 'opencode/' + model], prompt, 150000);
      const text = r.out.replace(/^\s*>\s*build\s*·.*$/m, '').trim();
      if (!text) { sendJson(res, 502, { error: { message: 'لم يُرجع النموذج نصاً (' + (r.err.trim().split('\n').pop() || 'رد فارغ').slice(0, 160) + ')', code: 'EMPTY' } }); return; }
      sendJson(res, 200, { id: 'oc-' + crypto.randomBytes(6).toString('hex'), object: 'chat.completion', created: Math.floor(Date.now() / 1000), model,
        choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: text } }], usage: null });
    } finally { ocBusy--; }
    return;
  }
  sendJson(res, 404, { error: { message: 'unknown opencode api', code: 'NOT_FOUND' } });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
    if (req.method === 'OPTIONS') { cors(req, res); res.writeHead(204); res.end(); return; }

    if (url.pathname.startsWith('/mufassir-api/')) {
      if (!cors(req, res)) { sendJson(res, 403, { error: 'Origin غير مسموح', code: 'ORIGIN_DENIED' }); return; }   // no external site can call the bridge
      if (!auth(req)) { sendJson(res, 401, { error: 'رمز غير صالح', code: 'UNAUTHORIZED' }); return; }
      const api = url.pathname.slice('/mufassir-api/'.length);
      if (!safeFs.IS_SECURE_SUPPORTED) { sendJson(res, 503, { error: 'secure filesystem backend unavailable on this platform', code: 'SAFE_FS_UNAVAILABLE' }); return; }

      if (api === 'roots' && req.method === 'GET') {
        sendJson(res, 200, { roots: Object.keys(roots).map(id => ({ id, name: roots[id].name, readonly: roots[id].readonly })) }); return;
      }
      if (api.startsWith('opencode/v1/')) {
        try { await handleOpencode(api, req, res, url); }
        catch (e) { sendJson(res, e.code === 'OPENCODE_MISSING' ? 503 : (e.code === 'OPENCODE_TIMEOUT' ? 504 : 500), { error: { message: e.message || 'فشل', code: e.code || 'ERROR' } }); }
        return;
      }
      if (api === 'health') { sendJson(res, 200, { ok: true, readonly: args.readonly }); return; }
      if (api === 'list' && req.method === 'GET') {
        const { root, rel } = resolveSafe(url.searchParams.get('root'), url.searchParams.get('path') || '');
        const entries = safeFs.list(root.real, rel).filter(entry => !SKIP.has(entry.name));
        logOp(root, 'list', { path: rel });
        sendJson(res, 200, { entries }); return;
      }

      if (api === 'read' && req.method === 'GET') {
        const { root, rel } = resolveSafe(url.searchParams.get('root'), url.searchParams.get('path') || '');
        let buf;
        try { buf = safeFs.read(root.real, rel, MAX_READ); }
        catch (e) {
          if (e.code === 'TOO_LARGE') { sendJson(res, 413, { error: e.message, code: e.code }); return; }
          if (e.code === 'NOT_FILE' || e.code === 'IS_DIR' || e.code === 'NOT_DIR') { sendJson(res, 400, { error: e.message, code: e.code === 'IS_DIR' ? 'NOT_FILE' : e.code }); return; }
          throw e;
        }
        logOp(root, 'read', { path: rel, bytes: buf.length });
        if (url.searchParams.get('encoding') === 'base64') { sendJson(res, 200, { base64: buf.toString('base64'), bytes: buf.length }); return; }
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': buf.length }); res.end(buf); return;
      }

      if (api === 'write' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
        const { root, rel } = resolveSafe(body.root, body.path || '');
        assertWritable(root);
        if (rel === '') { sendJson(res, 400, { error: 'المسار فارغ', code: 'PATH_INVALID' }); return; }
        const data = Buffer.from(body.base64 || '', 'base64');
        if (data.length > MAX_WRITE) { sendJson(res, 413, { error: 'الملف كبير جداً', code: 'TOO_LARGE' }); return; }
        safeFs.writeAtomic(root.real, rel, data, body.overwrite === true && body.confirm === true);
        logOp(root, 'write', { path: rel, bytes: data.length, overwrite: !!body.overwrite });
        sendJson(res, 200, { ok: true, path: rel, bytes: data.length }); return;
      }

      if (api === 'mkdir' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
        const { root, rel } = resolveSafe(body.root, body.path || '');
        assertWritable(root);
        if (rel === '') { sendJson(res, 400, { error: 'المسار فارغ', code: 'PATH_INVALID' }); return; }
        safeFs.mkdir(root.real, rel);
        logOp(root, 'mkdir', { path: rel });
        sendJson(res, 200, { ok: true, path: rel }); return;
      }

      if (api === 'delete' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
        if (body.confirm !== true) { sendJson(res, 400, { error: 'الحذف يتطلب تأكيداً صريحاً', code: 'CONFIRM_REQUIRED' }); return; }
        const { root, rel } = resolveSafe(body.root, body.path || '');
        assertWritable(root);
        if (rel === '') { sendJson(res, 400, { error: 'لا يمكن حذف الجذر', code: 'PATH_ROOT' }); return; }
        safeFs.remove(root.real, rel, body.recursive === true);
        logOp(root, 'delete', { path: rel });
        sendJson(res, 200, { ok: true, path: rel }); return;
      }

      if (api === 'changes' && req.method === 'GET') { const root = roots[url.searchParams.get('root')]; const since = Number(url.searchParams.get('since') || 0); const ch = root ? root.changes.filter(c => c.seq > since) : []; sendJson(res, 200, { changes: ch, seq: root ? root.seq : 0 }); return; }
      if (api === 'operations' && req.method === 'GET') { const root = roots[url.searchParams.get('root')]; sendJson(res, 200, { operations: root ? root.log.slice() : [] }); return; }

      sendJson(res, 404, { error: 'unknown api', code: 'NOT_FOUND' }); return;
    }

    // ---- static app (read-only), safe ----
    if (args.app && req.method === 'GET') {
      let p; try { p = decodeURIComponent(url.pathname); } catch (e) { sendJson(res, 400, { error: 'bad URL encoding', code: 'URI_INVALID' }); return; }
      if (p === '/' || p === '') p = '/index.html';
      let rel; try { rel = safepath.cleanRelativePath(p.replace(/^\/+/, '')); } catch (e) { sendJson(res, 403, { error: 'forbidden' }); return; }
      if (!safeFs.IS_SECURE_SUPPORTED) { sendJson(res, 503, { error: 'secure static file backend unavailable on this platform', code: 'SAFE_FS_UNAVAILABLE' }); return; }
      let body;
      try { body = safeFs.read(APP_ROOT, rel, 64 * 1024 * 1024); }
      catch (e) {
        if (e.code === 'ENOENT') { res.writeHead(404); res.end('not found'); return; }
        sendJson(res, e.code === 'TOO_LARGE' ? 413 : 403, { error: 'forbidden', code: e.code || 'SAFE_FS_ERROR' }); return;
      }
      const ext = path.extname(rel).toLowerCase();
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8' };
      res.writeHead(200, {
        'Content-Type': types[ext] || 'application/octet-stream',
        'Content-Length': body.length,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'X-Frame-Options': 'SAMEORIGIN',
        'Content-Security-Policy': "frame-ancestors 'self'"
      });
      res.end(body); return;
    }
    res.writeHead(404); res.end('not found');
  } catch (e) {
    sendJson(res, e.code === 'NEEDS_CONFIRM' ? 409 : ((e && e.code === 'PATH_TRAVERSAL' || e.code === 'PATH_ABSOLUTE' || e.code === 'PATH_ESCAPE' || e.code === 'SYMLINK_DENIED' || e.code === 'SYMLINK_ESCAPE' || e.code === 'ROOT_DENIED' || e.code === 'PATH_DRIVE' || e.code === 'PATH_UNC' || e.code === 'PATH_NUL' || e.code === 'PATH_WIN_RESERVED') ? 403 : 400), { error: e.message, code: e.code || 'ERROR' });
  }
});

server.listen(args.port, args.host, () => {
  console.log('المفسّر bridge on http://' + args.host + ':' + args.port);
  console.log('granted roots:', Object.keys(roots).map(id => roots[id].name + ' (' + roots[id].real + ')').join(', '));
  console.log('readonly:', args.readonly);
  console.log('X-Mufassir-Token:', TOKEN);                 // printed once to local console; not stored in repo
  console.log('app served at http://' + args.host + ':' + args.port + '/');
});
