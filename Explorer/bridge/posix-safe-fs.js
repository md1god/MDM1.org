'use strict';
/* Descriptor-relative POSIX filesystem operations.
   Each path component is opened relative to a held directory descriptor with
   O_NOFOLLOW. /proc/self/fd (Linux) and /dev/fd (macOS) provide descriptor
   anchored paths to Node's fs API; unsupported POSIX hosts fail closed. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const safepath = require('../research/safepath.js');

const PROC_FD = process.platform === 'linux' ? '/proc/self/fd' :
  (process.platform === 'darwin' ? '/dev/fd' : null);
const C = fs.constants;
const DIR = C.O_RDONLY | (C.O_DIRECTORY || 0) | (C.O_NOFOLLOW || 0) | (C.O_CLOEXEC || 0);
const FILE_READ = C.O_RDONLY | (C.O_NOFOLLOW || 0) | (C.O_CLOEXEC || 0);
const FILE_WRITE = C.O_WRONLY | C.O_CREAT | C.O_EXCL | (C.O_NOFOLLOW || 0) | (C.O_CLOEXEC || 0);

function error(message, code) { const e = new Error(message); e.code = code; return e; }
function ensureSupported() {
  if (!PROC_FD || !C.O_NOFOLLOW || !C.O_DIRECTORY) {
    throw error('descriptor-relative safe filesystem operations are unavailable on this platform', 'SAFE_FS_UNAVAILABLE');
  }
}
function clean(rel) {
  return safepath.cleanRelativePath(rel || '').split('/').filter(Boolean);
}
function fdPath(fd, name) {
  return PROC_FD + '/' + fd + (name ? '/' + name : '');
}
function closeAll(fds) {
  for (let i = fds.length - 1; i >= 0; i--) {
    try { fs.closeSync(fds[i]); } catch (_) {}
  }
}
function openRoot(rootReal) {
  ensureSupported();
  const absolute = path.resolve(rootReal);
  let current = fs.openSync(path.parse(absolute).root, DIR);
  try {
    for (const segment of absolute.slice(path.parse(absolute).root.length).split(path.sep).filter(Boolean)) {
      const next = openDirAt(current, segment, false);
      fs.closeSync(current);
      current = next;
    }
    if (!fs.fstatSync(current).isDirectory()) throw error('granted root is not a directory', 'NOT_DIR');
    const result = current;
    current = null;
    return result;
  } finally {
    if (current !== null) { try { fs.closeSync(current); } catch (_) {} }
  }
}
function openDirAt(parentFd, name, create) {
  const target = fdPath(parentFd, name);
  if (create) {
    try { fs.mkdirSync(target, { mode: 0o700 }); }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  const fd = fs.openSync(target, DIR);
  if (!fs.fstatSync(fd).isDirectory()) {
    fs.closeSync(fd);
    throw error('path component is not a directory', 'NOT_DIR');
  }
  return fd;
}
function withDirectory(rootReal, rel, createParents, fn) {
  const fds = [];
  try {
    let current = openRoot(rootReal);
    fds.push(current);
    for (const segment of clean(rel)) {
      current = openDirAt(current, segment, createParents);
      fds.push(current);
    }
    return fn(current, fds);
  } finally { closeAll(fds); }
}
function withParent(rootReal, rel, createParents, fn) {
  const parts = clean(rel);
  if (!parts.length) throw error('empty target path', 'PATH_INVALID');
  const name = parts.pop();
  return withDirectory(rootReal, parts.join('/'), createParents,
    (parentFd, fds) => fn(parentFd, name, fds));
}
function lstatAt(parentFd, name) {
  try { return fs.lstatSync(fdPath(parentFd, name)); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}
function assertRegular(st) {
  if (st.isSymbolicLink()) throw error('symbolic links are forbidden', 'SYMLINK_DENIED');
  if (st.isDirectory()) throw error('target is a directory', 'IS_DIR');
  if (!st.isFile()) throw error('target is not a regular file', 'NOT_FILE');
}
function list(rootReal, rel) {
  return withDirectory(rootReal, rel, false, (dirFd) => {
    return fs.readdirSync(fdPath(dirFd)).map(name => {
      let st = null;
      try { st = fs.lstatSync(fdPath(dirFd, name)); } catch (_) {}
      return {
        name,
        kind: st && st.isDirectory() && !st.isSymbolicLink() ? 'directory' : 'file',
        size: st ? st.size : 0,
        symlink: !!(st && st.isSymbolicLink()),
        path: clean(rel).concat(name).join('/')
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
  });
}
function read(rootReal, rel, maxBytes) {
  maxBytes = Number.isFinite(maxBytes) && maxBytes >= 0 ? Math.min(maxBytes, 64 * 1024 * 1024) : 64 * 1024 * 1024;
  return withParent(rootReal, rel, false, (parentFd, name) => {
    const fd = fs.openSync(fdPath(parentFd, name), FILE_READ | (C.O_NONBLOCK || 0));
    try {
      const st = fs.fstatSync(fd);
      assertRegular(st);
      if (st.size > maxBytes) throw error('file too large', 'TOO_LARGE');
      const chunks = [];
      let total = 0;
      const chunk = Buffer.allocUnsafe(Math.min(64 * 1024, maxBytes + 1));
      for (;;) {
        const n = fs.readSync(fd, chunk, 0, Math.min(chunk.length, maxBytes + 1 - total), null);
        if (!n) break;
        total += n;
        if (total > maxBytes) throw error('file too large', 'TOO_LARGE');
        chunks.push(Buffer.from(chunk.subarray(0, n)));
      }
      return Buffer.concat(chunks, total);
    } finally { fs.closeSync(fd); }
  });
}
function writeAll(fd, data) {
  let offset = 0;
  while (offset < data.length) {
    const n = fs.writeSync(fd, data, offset, data.length - offset);
    if (!n) throw error('short write', 'WRITE_FAILED');
    offset += n;
  }
}
function writeAtomic(rootReal, rel, data, overwrite) {
  return withParent(rootReal, rel, true, (parentFd, name) => {
    const existing = lstatAt(parentFd, name);
    if (existing) {
      assertRegular(existing);
      if (!overwrite) throw error('destination exists; explicit confirmation required', 'NEEDS_CONFIRM');
    }
    const tmp = '.mufassir-' + crypto.randomBytes(12).toString('hex') + '.tmp';
    const tmpPath = fdPath(parentFd, tmp);
    const finalPath = fdPath(parentFd, name);
    const fd = fs.openSync(tmpPath, FILE_WRITE, 0o600);
    try { writeAll(fd, Buffer.from(data)); fs.fsyncSync(fd); }
    catch (e) { try { fs.unlinkSync(tmpPath); } catch (_) {} throw e; }
    finally { fs.closeSync(fd); }
    try {
      if (overwrite) fs.renameSync(tmpPath, finalPath);
      else {
        // link() is atomic and fails with EEXIST; unlike rename it never clobbers.
        fs.linkSync(tmpPath, finalPath);
        fs.unlinkSync(tmpPath);
      }
    } catch (e) {
      try { fs.unlinkSync(tmpPath); } catch (_) {}
      if (e.code === 'EEXIST') throw error('destination exists; explicit confirmation required', 'NEEDS_CONFIRM');
      throw e;
    }
    try { fs.fsyncSync(parentFd); } catch (_) {}
    return { bytes: Buffer.byteLength(data) };
  });
}
function mkdir(rootReal, rel) {
  const parts = clean(rel);
  if (!parts.length) throw error('empty target path', 'PATH_INVALID');
  const name = parts.pop();
  return withDirectory(rootReal, parts.join('/'), true, (parentFd) => {
    try { fs.mkdirSync(fdPath(parentFd, name), { mode: 0o700 }); }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const st = fs.lstatSync(fdPath(parentFd, name));
      if (st.isSymbolicLink() || !st.isDirectory()) throw error('existing target is not a safe directory', 'SYMLINK_DENIED');
    }
    return { ok: true };
  });
}
function removeEntry(parentFd, name, recursive) {
  const st = lstatAt(parentFd, name);
  if (!st) throw error('path not found', 'ENOENT');
  if (st.isSymbolicLink()) throw error('symbolic links are forbidden', 'SYMLINK_DENIED');
  const target = fdPath(parentFd, name);
  if (!st.isDirectory()) { fs.unlinkSync(target); return; }
  if (!recursive) { fs.rmdirSync(target); return; }
  const dirFd = fs.openSync(target, DIR);
  try {
    for (const child of fs.readdirSync(fdPath(dirFd))) removeEntry(dirFd, child, true);
  } finally { fs.closeSync(dirFd); }
  fs.rmdirSync(target);
}
function remove(rootReal, rel, recursive) {
  return withParent(rootReal, rel, false, (parentFd, name) => {
    removeEntry(parentFd, name, !!recursive);
    try { fs.fsyncSync(parentFd); } catch (_) {}
    return { ok: true };
  });
}
function append(rootReal, rel, data) {
  return withParent(rootReal, rel, true, (parentFd, name) => {
    const fd = fs.openSync(fdPath(parentFd, name),
      C.O_WRONLY | C.O_APPEND | C.O_CREAT | (C.O_NOFOLLOW || 0) | (C.O_CLOEXEC || 0) | (C.O_NONBLOCK || 0), 0o600);
    try {
      const st = fs.fstatSync(fd);
      assertRegular(st);
      // Bound the persistent operation log so a long-running bridge cannot fill the disk.
      if (st.size > 2 * 1024 * 1024) fs.ftruncateSync(fd, 0);
      writeAll(fd, Buffer.from(String(data || ''), 'utf8'));
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    return { ok: true };
  });
}
module.exports = { list, read, writeAtomic, mkdir, remove, append, supported: !!PROC_FD && !!C.O_NOFOLLOW && !!C.O_DIRECTORY };
