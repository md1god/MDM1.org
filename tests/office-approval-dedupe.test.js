'use strict';
/* Regression guards for approval identity:
   - the same request arriving from two devices/shifts must not create two rows;
   - a resolved request older than a week may legitimately return;
   - two different entities with the same title stay separate;
   - a placeholder draft is not content and must become a real content task. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const domain = fs.readFileSync('office/standalone-domain.part.js', 'utf8');
const start = domain.indexOf('function approvalTitleKey');
const end = domain.indexOf('state.approvals.unshift(item);');
assert.ok(start > 0 && end > start, 'approval identity block found');
const body = 'var state = this.__state;\n' + domain.slice(start, end) + `
    state.approvals.unshift(item);
    return item;
  }
  this.addApproval = addApproval;
  this.isPlaceholderDraft = isPlaceholderDraft;
  this.fingerprint = approvalFingerprint;
`;

function makeOffice() {
  const ctx = {
    __state: { approvals: [], tasks: [] },
    settings: {},
    uuid: () => 'u' + Math.random().toString(16).slice(2, 12),
    nowIso: () => new Date().toISOString(),
    logAudit() {},
    saveState() {},
    riskNote: () => ''
  };
  vm.createContext(ctx);
  vm.runInContext(body, ctx);
  return ctx;
}

const request = (over) => Object.assign({
  agentId: 'marketing-lead', agentName: 'مسؤول التسويق',
  title: 'اعتماد منشور حملة', details: 'نص المنشور الحقيقي', risk: 'medium',
  actionType: 'publish_marketing'
}, over || {});

test('the same request twice becomes one approval with a deterministic id', () => {
  const o = makeOffice();
  const first = o.addApproval(request());
  const second = o.addApproval(request());
  assert.equal(o.__state.approvals.length, 1, 'no duplicate row');
  assert.equal(second.id, first.id, 'same identity reused');
  assert.match(first.id, /^apr-[0-9a-f]{8}$/);
  assert.equal(o.fingerprint('marketing-lead', 'publish_marketing', 'اعتماد منشور حملة', ''), first.id.slice(4));
});

test('Arabic spelling variants (أ/ا, ة/ه, ى/ي) keep the same identity', () => {
  const o = makeOffice();
  o.addApproval(request({ title: 'اعتماد منشور حملة إعلانية' }));
  o.addApproval(request({ title: 'اعتماد منشور حمله اعلانيه' }));
  assert.equal(o.__state.approvals.length, 1);
});

test('different titles and different entities stay separate', () => {
  const o = makeOffice();
  o.addApproval(request({ title: 'منشور أ' }));
  o.addApproval(request({ title: 'منشور ب' }));
  assert.equal(o.__state.approvals.length, 2);
  o.addApproval(request({ title: 'تنفيذ مهمة', actionType: 'task_execution', payload: { taskId: 'tsk-1' } }));
  o.addApproval(request({ title: 'تنفيذ مهمة', actionType: 'task_execution', payload: { taskId: 'tsk-2' } }));
  assert.equal(o.__state.approvals.length, 4, 'two tasks with one title are two approvals');
});

test('a decided request older than a week may come back', () => {
  const o = makeOffice();
  const old = o.addApproval(request());
  old.status = 'approved';
  old.resolvedAt = new Date(Date.now() - 8 * 86400000).toISOString();
  o.addApproval(request());
  assert.equal(o.__state.approvals.length, 2);
});

test('a placeholder draft becomes a content task, not an approval', () => {
  const o = makeOffice();
  const r = o.addApproval(request({
    title: 'مراجعة واعتماد مسودة حملة: مشروع',
    details: 'مسودة التواصل:\nمسودة فقط لا ترسلها\n\nمسودة المنشور:\nمسودة فقط لا تنشرها'
  }));
  assert.equal(o.__state.approvals.length, 0, 'no approval for a placeholder');
  assert.equal(o.__state.tasks.length, 1, 'a real content task is queued');
  assert.equal(r.skippedAsDraft, true);
  assert.equal(r.status, 'converted_to_task');
  assert.equal(r.task.source, 'approval_draft');
  assert.equal(o.isPlaceholderDraft('نص حقيقي عن المنتج والجمهور'), false);
});
