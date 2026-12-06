#!/usr/bin/env node
/* المفسّر — secure local file bridge.
   Serves the app (read-only) AND a restricted file API scoped to explicitly granted roots.
   - No access outside granted roots. Blocks path traversal, absolute paths, drive letters, UNC, NUL.
   - Rejects symlink escape (lstat on every component + realpath containment).
   - Destructive ops (delete / overwrite) require explicit confirmation.
   - Read-only mode available. Append-only operation log inside `.mufassir/` (never logs file contents/secrets).
   - CORS limited to localhost origins. Random per-run token.
   Node built-ins only. No secrets stored in the repo. */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const safepath = require(path.join(__dirname, '..', 'research', 'safepath.js'));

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
  try {
    const dir = path.join(root.real, '.mufassir');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'operations.log'), JSON.stringify(entry) + '\n', 'utf8');
  } catch (e) { /* logging must never break operations */ }
}
function sanitize(d) { if (!d) return {}; const o = {}; for (const k of Object.keys(d)) { if (k === 'content' || k === 'text' || k === 'data' || k === 'base64' || k === 'token') continue; o[k] = d[k]; } return o; }

const SKIP = new Set(['.git', 'node_modules', '.mufassir', '.DS_Store', '$RECYCLE.BIN', 'System Volume Information']);

function sendJson(res, code, obj) { const body = Buffer.from(JSON.stringify(obj), 'utf8'); res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length }); res.end(body); }
function readBody(req, limit) { return new Promise((resolve, reject) => { let n = 0; const chunks = []; req.on('data', (c) => { n += c.length; if (n > (limit || MAX_WRITE)) { reject(new Error('الجسم كبير جداً')); req.destroy(); return; } chunks.push(c); }); req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject); }); }

function cors(req, res) {
  const origin = req.headers.origin || '';
  const ok = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
  if (ok) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Mufassir-Token');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  return ok || !origin;                                     // non-browser (curl/tests) allowed; browsers need localhost origin
}

function auth(req) {
  const value = req.headers['x-mufassir-token'];
  if (typeof value !== 'string') return false;
  const supplied = Buffer.from(value, 'utf8');
  const expected = Buffer.from(TOKEN, 'utf8');
  if (supplied.length !== expected.length) return false;
  return crypto.timingSafeEqual(supplied, expected);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
    if (req.method === 'OPTIONS') { cors(req, res); res.writeHead(204); res.end(); return; }

    if (url.pathname.startsWith('/mufassir-api/')) {
      if (!cors(req, res)) { sendJson(res, 403, { error: 'Origin غير مسموح', code: 'ORIGIN_DENIED' }); return; }   // no external site can call the bridge
      if (!auth(req)) { sendJson(res, 401, { error: 'رمز غير صالح', code: 'UNAUTHORIZED' }); return; }
      const api = url.pathname.slice('/mufassir-api/'.length);

      if (api === 'roots' && req.method === 'GET') {
        sendJson(res, 200, { roots: Object.keys(roots).map(id => ({ id, name: roots[id].name, readonly: roots[id].readonly })) }); return;
      }
      if (api === 'health') { sendJson(res, 200, { ok: true, readonly: args.readonly }); return; }

      if (api === 'list' && req.method === 'GET') {
        const { root, rel, abs } = resolveSafe(url.searchParams.get('root'), url.searchParams.get('path') || '');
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
        const st = fs.lstatSync(abs); if (!st.isFile()) { sendJson(res, 400, { error: 'ليس ملفاً', code: 'NOT_FILE' }); return; }
        if (st.size > MAX_READ) { sendJson(res, 413, { error: 'الملف كبير جداً', code: 'TOO_LARGE' }); return; }
        const buf = fs.readFileSync(abs);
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
        fs.mkdirSync(abs, { recursive: true }); const real = fs.realpathSync(abs); if (!inside(root.real, real)) { sendJson(res, 403, { error: 'رابط رمزي', code: 'SYMLINK_ESCAPE' }); return; }
        logOp(root, 'mkdir', { path: rel }); sendJson(res, 200, { ok: true, path: rel }); return;
      }

      if (api === 'delete' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
        if (!body.confirm) { sendJson(res, 400, { error: 'الحذف يتطلب تأكيداً صريحاً', code: 'CONFIRM_REQUIRED' }); return; }
        const { root, rel, abs } = resolveSafe(body.root, body.path || '');
        assertWritable(root); if (rel === '') { sendJson(res, 400, { error: 'لا يمكن حذف الجذر', code: 'PATH_ROOT' }); return; }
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
      res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' }); fs.createReadStream(realFile).pipe(res); return;
    }
    res.writeHead(404); res.end('not found');
  } catch (e) {
    sendJson(res, (e && e.code === 'PATH_TRAVERSAL' || e.code === 'PATH_ABSOLUTE' || e.code === 'PATH_ESCAPE' || e.code === 'SYMLINK_DENIED' || e.code === 'SYMLINK_ESCAPE' || e.code === 'ROOT_DENIED' || e.code === 'PATH_DRIVE' || e.code === 'PATH_UNC' || e.code === 'PATH_NUL' || e.code === 'PATH_WIN_RESERVED') ? 403 : 400, { error: e.message, code: e.code || 'ERROR' });
  }
});

server.listen(args.port, args.host, () => {
  console.log('المفسّر bridge on http://' + args.host + ':' + args.port);
  console.log('granted roots:', Object.keys(roots).map(id => roots[id].name + ' (' + roots[id].real + ')').join(', '));
  console.log('readonly:', args.readonly);
  console.log('X-Mufassir-Token:', TOKEN);                 // printed once to local console; not stored in repo
  console.log('app served at http://' + args.host + ':' + args.port + '/');
});
