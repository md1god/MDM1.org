'use strict';
/* Cross-device approvals: a decision made on the phone must survive a cloud
   pull of an older copy from the PC (and the reverse). */
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const src = fs.readFileSync('office/standalone-core.part.js', 'utf8');
const a = src.indexOf('function approvalRank(');
const b = src.indexOf('function applyRemoteBlob(');
assert.ok(a > 0 && b > a, 'approval merge source found');
const mergeSrc = src.slice(a, b);

function sandbox() {
  const ctx = { JSON, Date, String, Array, Object, Number };
  vm.createContext(ctx);
  vm.runInContext(mergeSrc + '\nthis.merge = mergeApprovalSnapshots;', ctx);
  return ctx.merge;
}

const apr = (id, status, extra) => Object.assign({ id, status, createdAt: '2026-12-14T10:00:00Z' }, extra || {});

test('a decision from another device beats a stale pending copy', () => {
  const merge = sandbox();
  const out = merge([apr('a1', 'pending')], [apr('a1', 'approved', { resolvedAt: '2026-12-14T11:00:00Z' })]);
  assert.equal(out.approvals.length, 1);
  assert.equal(out.approvals[0].status, 'approved');
});

test('a local decision is kept when the remote copy is still pending', () => {
  const merge = sandbox();
  const out = merge([apr('a1', 'approved', { resolvedAt: '2026-12-14T11:00:00Z' })], [apr('a1', 'pending')]);
  assert.equal(out.approvals[0].status, 'approved');
  assert.equal(out.resolvedKept, 1);
});

test('unique requests from both devices are all kept', () => {
  const merge = sandbox();
  const out = merge([apr('a1', 'pending'), apr('a2', 'rejected')], [apr('a3', 'pending')]);
  assert.equal(out.approvals.length, 3);
  assert.equal(out.keptLocal, 2);
  assert.deepEqual(out.approvals.map((x) => x.id).join(','), 'a3,a1,a2');
});

test('between two resolved copies the newest resolution wins', () => {
  const merge = sandbox();
  const out = merge(
    [apr('a1', 'approved', { resolvedAt: '2026-12-14T11:00:00Z' })],
    [apr('a1', 'rejected', { resolvedAt: '2026-12-14T12:00:00Z' })]
  );
  assert.equal(out.approvals[0].status, 'rejected');
});

test('a resolved copy is never downgraded back to pending', () => {
  const merge = sandbox();
  const out = merge([apr('a1', 'approved')], [apr('a1', 'pending')]);
  assert.notEqual(out.approvals[0].status, 'pending');
});
