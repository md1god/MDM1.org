'use strict';
/* Secure native filesystem dispatch for restricted bridge operations.
   Windows: native handle-relative helper (reject reparse, hold parent components,
   atomic rename, no insecure fallback). */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const IS_WIN = process.platform === 'win32';
const HELPER = process.env.MUFASSIR_SAFE_FS || path.join(__dirname, 'native', 'safe-fs-win32.exe');
const MAX_BUFFER = 128 * 1024 * 1024;

function nativeCall(op, rootReal, rel, extra = {}) {
  if (!IS_WIN) { const e = new Error('native safe-fs helper unavailable on this platform'); e.code = 'SAFE_FS_UNAVAILABLE'; throw e; }
  let res;
  try {
    res = spawnSync(HELPER, [], {
      input: JSON.stringify(Object.assign({ op, root: rootReal, rel: rel || '' }, extra)),
      encoding: 'utf8',
      maxBuffer: MAX_BUFFER,
      windowsHide: true
    });
  } catch (cause) { const e = new Error('native safe-fs helper failed'); e.code = 'SAFE_FS_UNAVAILABLE'; e.cause = cause; throw e; }
  if (!res) { const e = new Error('native safe-fs helper returned nothing'); e.code = 'SAFE_FS_UNAVAILABLE'; throw e; }
  if (res.error) { const e = new Error(res.error.message || 'native safe-fs helper unavailable'); e.code = 'SAFE_FS_UNAVAILABLE'; e.cause = res.error; throw e; }
  let parsed;
  try { parsed = JSON.parse(res.stdout || ''); } catch (cause) { const e = new Error('native safe-fs helper returned invalid JSON'); e.code = 'SAFE_FS_ERROR'; e.cause = cause; throw e; }
  if (!parsed || !parsed.ok) { const e = new Error((parsed && parsed.message) || 'native safe-fs operation failed'); e.code = (parsed && parsed.code) || 'ERROR'; throw e; }
  return parsed;
}

function list(rootReal, rel) { return nativeCall('list', rootReal, rel).entries || []; }
function read(rootReal, rel, maxBytes) { void maxBytes; return Buffer.from(nativeCall('read', rootReal, rel).base64 || '', 'base64'); }
function writeAtomic(rootReal, rel, data, overwrite) {
  return nativeCall('write', rootReal, rel, { dataBase64: Buffer.from(data).toString('base64'), overwrite: !!overwrite });
}
function mkdir(rootReal, rel) { return nativeCall('mkdir', rootReal, rel); }
function remove(rootReal, rel, recursive) { return nativeCall('delete', rootReal, rel, { recursive: !!recursive }); }
function append(rootReal, rel, data) { return nativeCall('append', rootReal, rel, { dataBase64: Buffer.from(String(data || ''), 'utf8').toString('base64') }); }

module.exports = { nativeCall, list, read, writeAtomic, mkdir, remove, append, HELPER, IS_WIN };
