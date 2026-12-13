const test = require('node:test');
const assert = require('node:assert');
const { repairQuotes, findProblems } = require('../scripts/page_quality');

test('balanced quotes are untouched', () => {
  assert.deepStrictEqual(repairQuotes('أداة "LitGuard" للتحقق'), { text: 'أداة "LitGuard" للتحقق', fixed: false });
});
test('a stray opening quote is dropped', () => {
  const r = repairQuotes('أداة تحقق باسم "LitGuard');
  assert.strictEqual(r.fixed, true);
  assert.strictEqual(r.text, 'أداة تحقق باسم LitGuard');
});
test('only the last unmatched quote is removed', () => {
  assert.strictEqual(repairQuotes('اسم "أ" و "ب').text, 'اسم "أ" و ب');
});
test('repaired text passes the gate; leaked reasoning still fails', () => {
  const fixed = repairQuotes('وصف طويل كافٍ لأداة "LitGuard').text;
  assert.deepStrictEqual(findProblems({ title: 'عنوان جيد', description: fixed }), []);
  assert.ok(findProblems({ title: 'عنوان جيد', description: repairQuotes('let me think "x').text + ' وصف طويل' }).length > 0);
});
test('a leaked scout id used as a name is rejected', () => {
  const problems = findProblems({ title: 'Plan E18a613aa5 — خطة مشروع كاملة', description: 'وصف كافٍ وواضح لصفحة المشروع الجديدة.' });
  assert.ok(problems.some(p => p.includes('نصًا بديلًا')), problems.join(' | '));
  assert.deepStrictEqual(findProblems({ title: 'PlanCraft — خطة مشروع كاملة', description: 'وصف كافٍ وواضح لصفحة المشروع الجديدة.' }), []);
});
