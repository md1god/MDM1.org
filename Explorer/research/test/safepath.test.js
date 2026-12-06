'use strict';
const test = require('node:test');
const assert = require('node:assert');
const SP = require('../safepath.js');

test('cleanRelativePath allows safe relatives', () => {
  assert.equal(SP.cleanRelativePath('a/b/c.txt'), 'a/b/c.txt');
  assert.equal(SP.cleanRelativePath('a//b/./c'), 'a/b/c');
  assert.equal(SP.cleanRelativePath(''), '');
  assert.equal(SP.cleanRelativePath('ملف عربي.md'), 'ملف عربي.md');
});

test('rejects traversal', () => {
  for (const p of ['../x', 'a/../../x', '..', 'a/..', '..\\x', 'a\\..\\..\\x']) {
    assert.throws(() => SP.cleanRelativePath(p), { code: 'PATH_TRAVERSAL' }, p);
  }
});

test('rejects encoded traversal', () => {
  for (const p of ['%2e%2e/x', '%2e%2e%2f', 'a%2f..%2f..%2fx', '..%5cx', '%2E%2E%2F']) {
    assert.throws(() => SP.cleanRelativePath(p), p);
  }
});

test('rejects absolute + drive + UNC', () => {
  assert.throws(() => SP.cleanRelativePath('/etc/passwd'), { code: 'PATH_ABSOLUTE' });
  assert.throws(() => SP.cleanRelativePath('C:/Windows/x'), { code: 'PATH_DRIVE' });
  assert.throws(() => SP.cleanRelativePath('C:\\Windows\\x'), { code: 'PATH_DRIVE' });
  assert.throws(() => SP.cleanRelativePath('D:\\Quran'), { code: 'PATH_DRIVE' });
  assert.throws(() => SP.cleanRelativePath('//server/share'), { code: 'PATH_UNC' });
  assert.throws(() => SP.cleanRelativePath('\\\\server\\share'), { code: 'PATH_UNC' });
});

test('rejects NUL + control', () => {
  assert.throws(() => SP.cleanRelativePath('a\0b'), { code: 'PATH_NUL' });
  assert.throws(() => SP.cleanRelativePath('a\nb'), { code: 'PATH_CONTROL' });
});

test('rejects Windows reserved names + trailing dot/space', () => {
  assert.throws(() => SP.cleanRelativePath('CON'), { code: 'PATH_WIN_RESERVED' });
  assert.throws(() => SP.cleanRelativePath('a/NUL.txt'), { code: 'PATH_WIN_RESERVED' });
  assert.throws(() => SP.cleanRelativePath('a/foo.'), { code: 'PATH_WIN_UNSAFE' });
});

test('joinInside stays within root', () => {
  const t = SP.joinInside('/root/proj', 'a/b.txt');
  assert.equal(t, '/root/proj/a/b.txt');
  assert.throws(() => SP.joinInside('/root/proj', '../x'), { code: 'PATH_TRAVERSAL' });
});

test('isInside prefix safety (no /root vs /root2 confusion)', () => {
  assert.equal(SP.isInside('/root', '/root/a', '/'), true);
  assert.equal(SP.isInside('/root', '/root', '/'), true);
  assert.equal(SP.isInside('/root', '/root2/a', '/'), false);
});

test('rejects encoded control characters and NTFS streams, handles root "/"', () => {
  assert.throws(() => SP.cleanRelativePath('a%0ab'), { code: 'PATH_CONTROL' });
  assert.throws(() => SP.cleanRelativePath('a%7fb'), { code: 'PATH_CONTROL' });
  assert.throws(() => SP.cleanRelativePath('file.txt:stream'), { code: 'PATH_WIN_UNSAFE' });
  assert.equal(SP.joinInside('/', 'a'), '/a');
  assert.equal(SP.isInside('/', '/a', '/'), true);
  assert.equal(SP.normalizeAbs('C:\\\\a\\\\\\\\b', '\\'), 'C:\\a\\b');
  assert.equal(SP.joinInside('/srv/x', 'a/b'), '/srv/x/a/b');
});
