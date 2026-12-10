'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const safeFs = require('../../bridge/posix-safe-fs.js');
const supported = process.platform === 'linux' || process.platform === 'darwin';

test('POSIX descriptor-relative filesystem operations reject symlinks and preserve root confinement',
  { skip: !supported || !safeFs.supported ? 'POSIX descriptor backend requires Linux/macOS descriptor paths' : false },
  (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'posix-safe-root-'));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'posix-safe-outside-'));
    try {
      fs.writeFileSync(path.join(outside, 'secret.txt'), 'TOPSECRET');
      fs.mkdirSync(path.join(root, 'inside'));
      fs.writeFileSync(path.join(root, 'inside', 'source.txt'), 'original');

      assert.equal(safeFs.read(root, 'inside/source.txt', 1024).toString(), 'original');
      assert.ok(safeFs.list(root, '').some(entry => entry.name === 'inside'));

      safeFs.writeAtomic(root, 'new/deep/result.txt', Buffer.from('created'), false);
      assert.equal(fs.readFileSync(path.join(root, 'new/deep/result.txt'), 'utf8'), 'created');
      assert.throws(() => safeFs.writeAtomic(root, 'new/deep/result.txt', Buffer.from('clobber'), false),
        e => e.code === 'NEEDS_CONFIRM');
      safeFs.writeAtomic(root, 'new/deep/result.txt', Buffer.from('replaced'), true);
      assert.equal(fs.readFileSync(path.join(root, 'new/deep/result.txt'), 'utf8'), 'replaced');

      fs.symlinkSync(outside, path.join(root, 'linked-dir'), 'dir');
      assert.throws(() => safeFs.list(root, 'linked-dir'), e => e.code === 'ELOOP' || e.code === 'ENOTDIR' || e.code === 'SYMLINK_DENIED');
      assert.throws(() => safeFs.read(root, 'linked-dir/secret.txt', 1024),
        e => e.code === 'ELOOP' || e.code === 'ENOTDIR' || e.code === 'SYMLINK_DENIED');
      assert.throws(() => safeFs.writeAtomic(root, 'linked-dir/escaped.txt', Buffer.from('x'), false),
        e => e.code === 'ELOOP' || e.code === 'ENOTDIR' || e.code === 'SYMLINK_DENIED');
      assert.ok(!fs.existsSync(path.join(outside, 'escaped.txt')));

      fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'linked-file'));
      assert.throws(() => safeFs.read(root, 'linked-file', 1024), e => e.code === 'ELOOP' || e.code === 'SYMLINK_DENIED');
      assert.throws(() => safeFs.writeAtomic(root, 'linked-file', Buffer.from('x'), true),
        e => e.code === 'SYMLINK_DENIED');
      assert.equal(fs.readFileSync(path.join(outside, 'secret.txt'), 'utf8'), 'TOPSECRET');

      fs.mkdirSync(path.join(root, 'tree', 'nested'), { recursive: true });
      fs.writeFileSync(path.join(root, 'tree', 'nested', 'data.txt'), 'x');
      safeFs.remove(root, 'tree', true);
      assert.ok(!fs.existsSync(path.join(root, 'tree')));

      fs.mkdirSync(path.join(root, 'tree2'));
      fs.symlinkSync(outside, path.join(root, 'tree2', 'escape'), 'dir');
      assert.throws(() => safeFs.remove(root, 'tree2', true), e => e.code === 'SYMLINK_DENIED');
      assert.equal(fs.readFileSync(path.join(outside, 'secret.txt'), 'utf8'), 'TOPSECRET');

      safeFs.append(root, '.mufassir/operations.log', '{"kind":"test"}\n');
      assert.match(fs.readFileSync(path.join(root, '.mufassir', 'operations.log'), 'utf8'), /"kind":"test"/);
      fs.writeFileSync(path.join(root, '.mufassir', 'operations.log'), Buffer.alloc(2 * 1024 * 1024 + 1, 0x61));
      safeFs.append(root, '.mufassir/operations.log', 'bounded\\n');
      assert.ok(fs.statSync(path.join(root, '.mufassir', 'operations.log')).size < 32, 'operation log must rotate when it exceeds 2 MiB');
      assert.throws(() => safeFs.read(root, 'inside/source.txt', 2), e => e.code === 'TOO_LARGE');
      fs.symlinkSync(outside, path.join(root, 'bad-meta'), 'dir');
      assert.throws(() => safeFs.append(root, 'bad-meta/operations.log', 'x'),
        e => e.code === 'ELOOP' || e.code === 'ENOTDIR' || e.code === 'SYMLINK_DENIED');
      assert.ok(!fs.existsSync(path.join(outside, 'operations.log')));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

test('POSIX descriptor backend rejects a symlink supplied as the granted root',
  { skip: !supported || !safeFs.supported ? 'POSIX descriptor backend requires Linux/macOS descriptor paths' : false },
  () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'posix-safe-root-target-'));
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'posix-safe-root-link-'));
    try {
      const link = path.join(parent, 'root-link');
      fs.symlinkSync(outside, link, 'dir');
      assert.throws(() => safeFs.list(link, ''), e => e.code === 'ELOOP' || e.code === 'ENOTDIR');
    } finally {
      fs.rmSync(parent, { recursive: true, force: true });
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
