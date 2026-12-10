'use strict';
/* Platform-safe filesystem dispatch for the restricted local bridge.
   Windows uses the native handle-relative helper. Linux/macOS use held directory
   descriptors and O_NOFOLLOW for each path component; unsupported hosts fail closed. */
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const IS_WIN = process.platform === 'win32';
const HELPER = process.env.MUFASSIR_SAFE_FS || path.join(__dirname, 'native', 'safe-fs-win32.exe');
const MAX_BUFFER = 128 * 1024 * 1024;
const posix = IS_WIN ? null : require('./posix-safe-fs.js');

function nativeCall(op, rootReal, rel, extra = {}) {
  if (!IS_WIN) { const e = new Error('native Windows helper unavailable on this platform'); e.code = 'SAFE_FS_UNAVAILABLE'; throw e; }
  let res;
  try {
    res = spawnSync(HELPER, [], {
      input: JSON.stringify(Object.assign({ op, root: rootReal, rel: rel || '' }, extra)),
      encoding: 'utf8', maxBuffer: MAX_BUFFER, windowsHide: true
    });
  } catch (cause) { const e = new Error('native safe-fs helper failed'); e.code = 'SAFE_FS_UNAVAILABLE'; e.cause = cause; throw e; }
  if (!res) { const e = new Error('native safe-fs helper returned nothing'); e.code = 'SAFE_FS_UNAVAILABLE'; throw e; }
  if (res.error) { const e = new Error(res.error.message || 'native safe-fs helper unavailable'); e.code = 'SAFE_FS_UNAVAILABLE'; e.cause = res.error; throw e; }
  let parsed;
  try { parsed = JSON.parse(res.stdout || ''); } catch (cause) { const e = new Error('native safe-fs helper returned invalid JSON'); e.code = 'SAFE_FS_ERROR'; e.cause = cause; throw e; }
  if (!parsed || !parsed.ok) { const e = new Error((parsed && parsed.message) || 'native safe-fs operation failed'); e.code = (parsed && parsed.code) || 'ERROR'; throw e; }
  return parsed;
}
function call(op, rootReal, rel, extra) {
  if (IS_WIN) return nativeCall(op, rootReal, rel, extra);
  if (!posix.supported) { const e = new Error('secure descriptor-relative filesystem operations are unavailable on this platform'); e.code = 'SAFE_FS_UNAVAILABLE'; throw e; }
  switch (op) {
    case 'list': return { ok: true, entries: posix.list(rootReal, rel) };
    case 'read': return { ok: true, base64: posix.read(rootReal, rel, extra && extra.maxBytes || 64 * 1024 * 1024).toString('base64') };
    case 'write': return Object.assign({ ok: true }, posix.writeAtomic(rootReal, rel, Buffer.from(extra.dataBase64 || '', 'base64'), !!extra.overwrite));
    case 'mkdir': return posix.mkdir(rootReal, rel);
    case 'delete': return posix.remove(rootReal, rel, !!extra.recursive);
    case 'append': return posix.append(rootReal, rel, Buffer.from(extra.dataBase64 || '', 'base64').toString('utf8'));
    default: { const e = new Error('unknown safe filesystem operation'); e.code = 'SAFE_FS_ERROR'; throw e; }
  }
}
function list(rootReal, rel) { return IS_WIN ? (nativeCall('list', rootReal, rel).entries || []) : posix.list(rootReal, rel); }
function read(rootReal, rel, maxBytes) { return IS_WIN ? Buffer.from(nativeCall('read', rootReal, rel).base64 || '', 'base64') : posix.read(rootReal, rel, maxBytes); }
function writeAtomic(rootReal, rel, data, overwrite) { return IS_WIN ? nativeCall('write', rootReal, rel, { dataBase64: Buffer.from(data).toString('base64'), overwrite: !!overwrite }) : posix.writeAtomic(rootReal, rel, data, !!overwrite); }
function mkdir(rootReal, rel) { return IS_WIN ? nativeCall('mkdir', rootReal, rel) : posix.mkdir(rootReal, rel); }
function remove(rootReal, rel, recursive) { return IS_WIN ? nativeCall('delete', rootReal, rel, { recursive: !!recursive }) : posix.remove(rootReal, rel, !!recursive); }
function append(rootReal, rel, data) { return IS_WIN ? nativeCall('append', rootReal, rel, { dataBase64: Buffer.from(String(data || ''), 'utf8').toString('base64') }) : posix.append(rootReal, rel, data); }
module.exports = { nativeCall, call, list, read, writeAtomic, mkdir, remove, append, HELPER, IS_WIN, IS_SECURE_SUPPORTED: IS_WIN ? fs.existsSync(HELPER) : !!(posix && posix.supported) };
