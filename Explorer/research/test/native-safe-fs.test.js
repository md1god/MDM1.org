'use strict';
/* Native safe-fs regression (Windows helper). Skips only when helper not built/non-Windows. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const IS_WIN = process.platform === 'win32';
const EXPLORER = path.join(__dirname, '..', '..');
const EXE = path.join(EXPLORER, 'bridge', 'native', 'safe-fs-win32.exe');
const SAFE_FS = path.join(EXPLORER, 'bridge', 'safe-fs.js');

test('native Windows helper protects parents + reparse + atomic rename + confirmation + recursive delete',
  { skip: !IS_WIN ? 'Windows native helper only' : !fs.existsSync(EXE) ? 'native helper not built; run bridge/native/build-win32.cjs' : false },
  () => {
    const safeFs = require(SAFE_FS);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'native-safe-fs-'));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'native-safe-fs-outside-'));
    const call = (op, rel, extra = {}) => safeFs.nativeCall(op, root, rel, extra);
    try {
      fs.writeFileSync(path.join(outside, 'secret.txt'), 'TOPSECRET');
      call('mkdir', 'a');
      call('write', 'a/b/c.txt', { dataBase64: Buffer.from('hello').toString('base64') });
      const readBack = Buffer.from(call('read', 'a/b/c.txt').base64 || '', 'base64').toString('utf8');
      assert.equal(readBack, 'hello');
      assert.throws(() => call('write', 'a/b/c.txt', { dataBase64: Buffer.from('x').toString('base64') }), (e) => e.code === 'NEEDS_CONFIRM');
      call('write', 'a/b/c.txt', { dataBase64: Buffer.from('x').toString('base64'), overwrite: true });
      assert.equal(Buffer.from(call('read', 'a/b/c.txt').base64 || '', 'base64').toString('utf8'), 'x');

      const left = [];
      const scan = (dir, rel='') => { for (const n of fs.readdirSync(dir)) { if (n.includes('.mufassir-') && n.endsWith('.tmp')) left.push(rel + n); } };
      scan(path.join(root, 'a', 'b')); assert.deepEqual(left, [], 'no temp leftovers');
      call('append', '.mufassir/operations.log', { dataBase64: Buffer.alloc(2 * 1024 * 1024 + 1, 0x61).toString('base64') });
      call('append', '.mufassir/operations.log', { dataBase64: Buffer.from('bounded\\n').toString('base64') });
      assert.ok(fs.statSync(path.join(root, '.mufassir', 'operations.log')).size < 32, 'operation log must rotate above 2 MiB');

      for (const bad of ['../x', 'a/../../x', 'a/../../Windows/win.ini', 'C:\\Windows\\win.ini', 'C:/Windows/win.ini', '\\\\server\\share', 'a\0b']) {
        assert.throws(() => call('read', bad), (e) => e.code === 'PATH_TRAVERSAL' || e.code === 'PATH_DRIVE' || e.code === 'PATH_UNC' || e.code === 'PATH_NUL' || e.code === 'PATH_INVALID' || e.code === 'PATH_ABSOLUTE' || e.code === 'PATH_ESCAPE', bad);
      }

        let reparse = false; try { fs.symlinkSync(outside, path.join(root, 'linked'), 'junction'); reparse = true; } catch (e) { /* unprivileged */ }
      if (reparse) {
        const rootLink = path.join(os.tmpdir(), 'native-safe-fs-root-link-' + process.pid);
        try {
          fs.symlinkSync(outside, rootLink, 'junction');
          assert.throws(() => safeFs.nativeCall('list', rootLink, ''), (e) => e.code === 'SYMLINK_DENIED', 'a junction in the granted-root path must be rejected');
        } finally { try { fs.rmSync(rootLink, { recursive: true, force: true }); } catch (e) {} }
        assert.throws(() => call('list', 'linked'), (e) => e.code === 'SYMLINK_DENIED' || e.code === 'SYMLINK_ESCAPE');
        assert.throws(() => call('read', 'linked/secret.txt'), (e) => e.code === 'SYMLINK_DENIED' || e.code === 'SYMLINK_ESCAPE');
        assert.throws(() => call('write', 'linked/new.txt', { dataBase64: Buffer.from('x').toString('base64') }), (e) => e.code === 'SYMLINK_DENIED' || e.code === 'SYMLINK_ESCAPE');
        assert.ok(!fs.existsSync(path.join(outside, 'new.txt')));
        assert.ok(!JSON.stringify(call('list', '').entries.find((x) => x.name === 'linked') || {}).includes('TOPSECRET'));
      }

      // recursive delete removes ordinary nested content but never follows reparse points
      call('write', 'a/ordinary/nested.txt', { dataBase64: Buffer.from('n').toString('base64') });
      call('delete', 'a/ordinary', { recursive: true });
      assert.ok(!fs.existsSync(path.join(root, 'a', 'ordinary')));
      call('delete', 'a', { recursive: true });
      assert.ok(!fs.existsSync(path.join(root, 'a')));
      assert.equal(fs.readFileSync(path.join(outside, 'secret.txt'), 'utf8'), 'TOPSECRET');
    } finally {
      try { fs.rmSync(root, { recursive: true, force: true }); } catch (e) {}
      try { fs.rmSync(outside, { recursive: true, force: true }); } catch (e) {}
    }
  });
