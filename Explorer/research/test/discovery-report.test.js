'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../discovery-report.js');

const run = {
  status: 'completed-unverified', epistemicNote: 'ملاحظة معرفية',
  modelFamilies: [{ family: 'openai', model: 'gpt-x' }, { family: 'google', model: 'gem-y' }],
  analyses: [{ id: 'A1', family: 'openai', model: 'gpt-x', claims: [{ text: 'الرحمة تتصل بالخلق', kind: 'hypothesis', ayahRefs: ['1:1'], evidenceIds: ['e1'], inferenceAudit: { status: 'non-deductive-inference-not-proof', totalPremises: 2, groundedPremises: 2 } }], rejected: [{}] }],
  verification: { status: 'ok', family: 'google', findings: [{ text: 'مسند', disposition: 'supported' }], gaps: ['فجوة 1'] },
  adversarial: null,
  synthesis: { status: 'ok', overview: 'ملخص', claims: [{ text: 'ادعاء مركّب' }], disagreements: ['خلاف'], nextTests: ['اختبار'], limitations: ['حد'] }
};

test('report contains claims, audit verdicts, reviews and the hypothesis disclaimer', () => {
  const md = R.build('ما معنى الرحمة؟', run, { date: '2026-12-07', externalNotes: ['الويب: 3 نتيجة (غير موثّقة)'] });
  for (const needle of ['# تقرير الاكتشاف المستقل', 'ما معنى الرحمة؟', 'الآيات: 1:1', 'الأدلة: e1', 'استدلال غير استنباطي — ليس برهاناً', 'فجوة 1', 'خلاف', 'اختبار', 'غير موثّقة', 'ملاحظة معرفية'])
    assert.ok(md.includes(needle), needle);
});

test('not_run result still yields a short honest report', () => {
  const md = R.build('س', { status: 'not_run', note: 'يلزم نموذجان من عائلتين مختلفتين' });
  assert.ok(md.includes('not_run')); assert.ok(md.includes('عائلتين'));
});

test('report never throws on missing parts', () => {
  assert.doesNotThrow(() => R.build('س', {}));
  assert.doesNotThrow(() => R.build('س', null));
});

test('without an epistemic note the report states the hypothesis disclaimer itself', () => {
  assert.ok(R.build('س', { status: 'completed-unverified' }).includes('فرضيات للفحص، وليست أدلة'));
});
