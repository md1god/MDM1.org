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

function normCase(p) { return IS_WIN ? p.toLowerCase() : p; }
function inside(rootReal, target) { return safepath.isInside(normCase(rootReal), normCase(target), path.sep, IS_WIN); }

/* Resolve a user relative path to a safe absolute target inside the granted root,
   rejecting traversal + symlink escape on every existing component. */
function resolveSafe(rootId, relInput) {
  const root = roots[rootId];
  if (!root) { const e = new Error('مجلد غير مصرّح'); e.code = 'ROOT_DENIED'; throw e; }
  const clean = safepath.cleanRelativePath(relInput || '');         // throws on traversal/absolute
  const segs = clean ? clean.split('/') : [];
  const rootReal = root.real;
  let cur = rootReal;
  // verify no symlink on any existing component, and containment
  for (const seg of segs) {
    const next = path.join(cur, seg);
    if (!inside(rootReal, next)) { const e = new Error('المسار خارج المجلد المصرّح'); e.code = 'PATH_ESCAPE'; throw e; }
    let st = null; try { st = fs.lstatSync(next); } catch (e) { st = null; }
    if (st && st.isSymbolicLink()) { const e = new Error('الروابط الرمزية (symlink) ممنوعة'); e.code = 'SYMLINK_DENIED'; throw e; }
    cur = next;
  }
  // realpath containment for the deepest existing ancestor
  let probe = cur; let realProbe = null;
  while (probe && probe !== path.dirname(probe)) {
    try { realProbe = fs.realpathSync(probe); break; } catch (e) { probe = path.dirname(probe); }
  }
  if (realProbe && !inside(rootReal, realProbe)) { const e = new Error('المسار يهرب عبر رابط رمزي'); e.code = 'SYMLINK_ESCAPE'; throw e; }
  return { root, rootId, rel: clean, abs: cur };
}

function assertWritable(root) { if (root.readonly) { const e = new Error('المجلد للقراءة فقط'); e.code = 'READONLY'; throw e; } }

function logOp(root, kind, detail) {
  const entry = { t: new Date().toISOString(), kind, detail: sanitize(detail) };
  root.log.push(entry); if (root.log.length > 2000) root.log.shift();
  // A read-only grant must stay untouched: keep the in-memory log, don't write into the root.
  if (root.readonly) return;
  try {
    if (safeFs.IS_SECURE_SUPPORTED) { safeFs.append(root.real, '.mufassir/operations.log', JSON.stringify(entry) + '\n'); return; }
    const dir = path.join(root.real, '.mufassir');
    let dirStat;
    try { dirStat = fs.lstatSync(dir); }
    catch (e) {
      if (e.code !== 'ENOENT') throw e;
      fs.mkdirSync(dir, { mode: 0o700 });
      dirStat = fs.lstatSync(dir);
    }
    // The log directory is inside a user-granted root: never follow a pre-existing
    // symlink/junction, even when its target happens to be writable.
    if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) return;
    const realDir = fs.realpathSync(dir);
    if (!inside(root.real, realDir)) return;
    const flags = fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT |
      (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0);
    const fd = fs.openSync(path.join(dir, 'operations.log'), flags, 0o600);
    try {
      if (!fs.fstatSync(fd).isFile()) return;
      fs.writeSync(fd, JSON.stringify(entry) + '\n', null, 'utf8');
    } finally { fs.closeSync(fd); }
  } catch (e) { /* logging must never break operations */ }
}
function sanitize(d) { if (!d) return {}; const o = {}; for (const k of Object.keys(d)) { if (k === 'content' || k === 'text' || k === 'data' || k === 'base64' || k === 'token') continue; o[k] = d[k]; } return o; }

const SKIP = new Set(['.git', 'node_modules', '.mufassir', '.DS_Store', '$RECYCLE.BIN', 'System Volume Information']);

function sendJson(res, code, obj) { const body = Buffer.from(JSON.stringify(obj), 'utf8'); res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length }); res.end(body); }
function readBody(req, limit) { return new Promise((resolve, reject) => { let n = 0; const chunks = []; req.on('data', (c) => { n += c.length; if (n > (limit || MAX_WRITE)) { reject(new Error('الجسم كبير جداً')); req.destroy(); return; } chunks.push(c); }); req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject); }); }
function readFileNoFollow(abs, maxBytes) {
  let fd = null;
  try {
    fd = fs.openSync(abs, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const st = fs.fstatSync(fd);
    if (!st.isFile()) { const e = new Error('ليس ملفاً'); e.code = 'NOT_FILE'; throw e; }
    if (st.size > maxBytes) { const e = new Error('الملف كبير جداً'); e.code = 'TOO_LARGE'; throw e; }
    return fs.readFileSync(fd);
  } catch (e) {
    if (e && e.code === 'ELOOP') { e.code = 'SYMLINK_DENIED'; e.message = 'الروابط الرمزية ممنوعة'; }
    throw e;
  } finally { if (fd !== null) { try { fs.closeSync(fd); } catch (e) {} } }
}

function cors(req, res) {
  const origin = req.headers.origin || '';
  const ok = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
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
   The prompt goes to the CLI on stdin (never on the command line); the model id is validated; no tools are requested. */
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._\-]{0,80}$/;
const OC_BIN = process.env.OPENCODE_BIN || 'opencode';
let ocBusy = 0;
function runOpencode(cliArgs, input, timeoutMs) {
  return new Promise((resolve, reject) => {
    const env = Object.assign({}, process.env, { OPENCODE_ENABLE_EXA: '0' }); delete env.OPENCODE_API_KEY;   // the CLI uses its own free access, like the repo's verified pipelines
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
  const r = await runOpencode(['models', 'opencode'], '', 60000);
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
    const ids = await opencodeModels();
    sendJson(res, 200, { object: 'list', data: ids.map(id => ({ id, object: 'model', owned_by: 'opencode' })) }); return;
  }
  if (sub === 'chat/completions' && req.method === 'POST') {
    const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
    const model = String(body.model || '');
    if (!MODEL_ID.test(model)) { sendJson(res, 400, { error: { message: 'اختر نموذجاً من القائمة (معرّف النموذج مفقود أو غير صالح)', code: 'MODEL_INVALID' } }); return; }
    if (ocBusy >= 2) { sendJson(res, 429, { error: { message: 'جسر OpenCode مشغول؛ أعد المحاولة بعد لحظات', code: 'BUSY' } }); return; }
    ocBusy++;
    try {
      const r = await runOpencode(['run', '-m', 'opencode/' + model], promptFromMessages(body.messages), 150000);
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
      const api = url.pathname.slice('/mufassir-api/'.length);\n      if (!safeFs.IS_SECURE_SUPPORTED) { sendJson(res, 503, { error: 'secure filesystem backend unavailable on this platform', code: 'SAFE_FS_UNAVAILABLE' }); return; }

      if (api === 'roots' && req.method === 'GET') {
        sendJson(res, 200, { roots: Object.keys(roots).map(id => ({ id, name: roots[id].name, readonly: roots[id].readonly })) }); return;
      }
      if (api.startsWith('opencode/v1/')) {
        try { await handleOpencode(api, req, res, url); }
        catch (e) { sendJson(res, e.code === 'OPENCODE_MISSING' ? 503 : (e.code === 'OPENCODE_TIMEOUT' ? 504 : 500), { error: { message: e.message || 'فشل', code: e.code || 'ERROR' } }); }
        return;
      }
      if (api === 'health') { sendJson(res, 200, { ok: true, readonly: args.readonly }); return; }
      if (!safeFs.IS_SECURE_SUPPORTED) { sendJson(res, 503, { error: 'secure filesystem backend unavailable on this platform', code: 'SAFE_FS_UNAVAILABLE' }); return; }

      if (api === 'list' && req.method === 'GET') {
        const { root, rel, abs } = resolveSafe(url.searchParams.get('root'), url.searchParams.get('path') || '');
        if (safeFs.IS_SECURE_SUPPORTED) {
          const entries = safeFs.list(root.real, rel);   // native holds parents + rejects reparse; no insecure fallback
          logOp(root, 'list', { path: rel });
          sendJson(res, 200, { entries }); return;
        }
        const st = fs.lstatSync(abs);
        if (!st.isDirectory()) { sendJson(res, 400, { error: 'ليس مجلداً', code: 'NOT_DIR' }); return; }
        const names = fs.readdirSync(abs).filter(n => !SKIP.has(n));
        const entries = names.map(name => {
          let kind = 'file'; let size = 0; let link = false;
          try { const s = fs.lstatSync(path.join(abs, name)); kind = s.isDirectory() ? 'directory' : 'file'; size = s.size; link = s.isSymbolicLink(); } catch (e) {}
          return { name, kind, size, symlink: link, path: rel ? rel + '/' + name : name };
        }).sort((a, b) => a.name.localeCompare(b.name));
        logOp(root, 'list', { path: rel });
        sendJson(res, 200, { entries }); return;
      }

      if (api === 'read' && req.method === 'GET') {
        const { root, rel, abs } = resolveSafe(url.searchParams.get('root'), url.searchParams.get('path') || '');
        if (safeFs.IS_SECURE_SUPPORTED) {
          let buf; try { buf = safeFs.read(root.real, rel, MAX_READ); } catch (e) {
            if (e.code === 'TOO_LARGE') { sendJson(res, 413, { error: e.message, code: e.code }); return; }
            if (e.code === 'NOT_FILE' || e.code === 'IS_DIR' || e.code === 'NOT_DIR') { sendJson(res, 400, { error: e.message, code: e.code === 'IS_DIR' ? 'NOT_FILE' : e.code }); return; }
            throw e;
          }
          logOp(root, 'read', { path: rel, bytes: buf.length });
          if (url.searchParams.get('encoding') === 'base64') { sendJson(res, 200, { base64: buf.toString('base64'), bytes: buf.length }); return; }
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': buf.length }); res.end(buf); return;
        }
        let buf; try { buf = readFileNoFollow(abs, MAX_READ); } catch (e) {
          if (e.code === 'TOO_LARGE') { sendJson(res, 413, { error: e.message, code: e.code }); return; }
          if (e.code === 'NOT_FILE') { sendJson(res, 400, { error: e.message, code: e.code }); return; }
          throw e;
        }
        logOp(root, 'read', { path: rel, bytes: buf.length });
        if (url.searchParams.get('encoding') === 'base64') { sendJson(res, 200, { base64: buf.toString('base64'), bytes: buf.length }); return; }
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': buf.length }); res.end(buf); return;
      }

      if (api === 'write' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
        const { root, rel, abs } = resolveSafe(body.root, body.path || '');
        assertWritable(root);
        if (rel === '') { sendJson(res, 400, { error: 'المسار فارغ', code: 'PATH_INVALID' }); return; }
        const data = Buffer.from(body.base64 || '', 'base64');
        if (data.length > MAX_WRITE) { sendJson(res, 413, { error: 'الملف كبير جداً', code: 'TOO_LARGE' }); return; }
        if (safeFs.IS_SECURE_SUPPORTED) {
          // Native helper re-checks existence, reparse, directory, parents, confirmation-required
          // state atomically under held directory handles; temp + rename is inside the helper.
          safeFs.writeAtomic(root.real, rel, data, Boolean(body.overwrite && body.confirm));
          logOp(root, 'write', { path: rel, bytes: data.length, overwrite: !!body.overwrite });
          sendJson(res, 200, { ok: true, path: rel, bytes: data.length }); return;
        }
        // ensure parent dir exists inside root, no symlink on parent
        const parent = path.dirname(abs);
        fs.mkdirSync(parent, { recursive: true });
        const parentReal = fs.realpathSync(parent); if (!inside(root.real, parentReal)) { sendJson(res, 403, { error: 'أب رابط رمزي', code: 'SYMLINK_ESCAPE' }); return; }
        // reject writing onto an existing symlink
        let exists = false; try { const s = fs.lstatSync(abs); exists = true; if (s.isSymbolicLink()) { sendJson(res, 403, { error: 'الروابط الرمزية ممنوعة', code: 'SYMLINK_DENIED' }); return; } if (s.isDirectory()) { sendJson(res, 400, { error: 'المسار مجلد', code: 'IS_DIR' }); return; } } catch (e) {}
        if (exists && !(body.overwrite && body.confirm)) { sendJson(res, 409, { error: 'الملف موجود؛ الاستبدال يتطلب تأكيداً', code: 'NEEDS_CONFIRM' }); return; }
        // atomic write to temp then rename; O_NOFOLLOW where supported
        const tmp = abs + '.mufassir-' + crypto.randomBytes(6).toString('hex') + '.tmp';
        const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | (fs.constants.O_NOFOLLOW || 0);
        const fd = fs.openSync(tmp, flags, 0o600); try { fs.writeSync(fd, data); } finally { fs.closeSync(fd); }
        fs.renameSync(tmp, abs);
        logOp(root, 'write', { path: rel, bytes: data.length, overwrite: !!body.overwrite });
        sendJson(res, 200, { ok: true, path: rel, bytes: data.length }); return;
      }

      if (api === 'mkdir' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
        const { root, rel, abs } = resolveSafe(body.root, body.path || '');
        assertWritable(root); if (rel === '') { sendJson(res, 400, { error: 'المسار فارغ', code: 'PATH_INVALID' }); return; }
        if (safeFs.IS_SECURE_SUPPORTED) { safeFs.mkdir(root.real, rel); logOp(root, 'mkdir', { path: rel }); sendJson(res, 200, { ok: true, path: rel }); return; }
        fs.mkdirSync(abs, { recursive: true }); const real = fs.realpathSync(abs); if (!inside(root.real, real)) { sendJson(res, 403, { error: 'رابط رمزي', code: 'SYMLINK_ESCAPE' }); return; }
        logOp(root, 'mkdir', { path: rel }); sendJson(res, 200, { ok: true, path: rel }); return;
      }

      if (api === 'delete' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
        if (!body.confirm) { sendJson(res, 400, { error: 'الحذف يتطلب تأكيداً صريحاً', code: 'CONFIRM_REQUIRED' }); return; }
        const { root, rel, abs } = resolveSafe(body.root, body.path || '');
        assertWritable(root); if (rel === '') { sendJson(res, 400, { error: 'لا يمكن حذف الجذر', code: 'PATH_ROOT' }); return; }
        if (safeFs.IS_SECURE_SUPPORTED) { safeFs.remove(root.real, rel, !!body.recursive); logOp(root, 'delete', { path: rel }); sendJson(res, 200, { ok: true, path: rel }); return; }
        const st = fs.lstatSync(abs); if (st.isSymbolicLink()) { sendJson(res, 403, { error: 'الروابط الرمزية ممنوعة', code: 'SYMLINK_DENIED' }); return; }
        if (st.isDirectory()) { if (body.recursive) fs.rmSync(abs, { recursive: true, force: false }); else fs.rmdirSync(abs); }
        else fs.unlinkSync(abs);
        logOp(root, 'delete', { path: rel }); sendJson(res, 200, { ok: true, path: rel }); return;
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
      const file = path.resolve(APP_ROOT, rel.split('/').join(path.sep));
      if (!safepath.isInside(normCase(APP_ROOT), normCase(file), path.sep, IS_WIN)) { sendJson(res, 403, { error: 'forbidden' }); return; }
      if (!fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
      const realFile = fs.realpathSync(file);
      if (!inside(fs.realpathSync(APP_ROOT), realFile)) { sendJson(res, 403, { error: 'forbidden', code: 'SYMLINK_ESCAPE' }); return; }
      if (!fs.statSync(realFile).isFile()) { res.writeHead(404); res.end('not found'); return; }
      const ext = path.extname(file).toLowerCase();
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8' };
      res.writeHead(200, {
        'Content-Type': types[ext] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'X-Frame-Options': 'SAMEORIGIN',
        'Content-Security-Policy': "frame-ancestors 'self'"
      });
      fs.createReadStream(realFile).pipe(res); return;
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
