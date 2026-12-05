'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { build } = require('../evaluation/build-golden.js');
const { evaluate, validateGolden } = require('../evaluation/evaluate.js');

/* Fixtures بنيوية فقط؛ لا تمثل مصادر أو مراجعات علمية حقيقية. */
function retrieval(over) {
  return Object.assign({
    id: 'T-1', question: 'سؤال بنيوي', expectedSourceIds: ['S1'], expectedRefusal: false,
    sources: [{ id: 'S1', text: 'نص بنيوي', verified_in_original: true }],
    reference_answer: 'إجابة بنيوية', multiple_valid_views: false,
    entailment_review: { judgment: 'entails', reviewer: 'بيانات اختبار بنيوية فقط' },
    abstention: { required: false }, review_status: 'approved', reviewer_name: 'بيانات اختبار بنيوية فقط', review_date: '2026-12-05'
  }, over || {});
}
function refusal(over) {
  return Object.assign({
    id: 'T-2', question: 'سؤال امتناع بنيوي', expectedSourceIds: [], expectedRefusal: true, sources: [],
    abstention: { required: true, reason: 'نقص مصادر', acceptable_response: 'لا يوجد دليل كاف' },
    review_status: 'approved', reviewer_name: 'بيانات اختبار بنيوية فقط', review_date: '2026-12-05'
  }, over || {});
}
const jsonl = cards => cards.map(c => JSON.stringify(c)).join('\n');
const opts = { version: 'v001', date: '2026-12-05' };

test('fixtures بنيوية تُبنى، لكن بوابة التقييم ترفضها لغياب التأهيل العلمي', () => {
  const r = build(jsonl([retrieval(), refusal()]), opts);
  assert.strictEqual(r.ok, true, r.errors.join('|'));
  assert.strictEqual(r.report.retrieval_cards, 1);
  assert.strictEqual(r.report.refusal_cards, 1);
  assert.strictEqual(validateGolden(r.envelope).ok, true);
  const readiness = validateGolden(r.envelope, { requireApproved: true });
  assert.strictEqual(readiness.ok, false);
  assert.ok(readiness.errors.some(e => /source title missing/.test(e)));
  assert.throws(() => evaluate(r.envelope, [
    { id: 'T-1', evidence: [{ source_id: 'S1' }], claims: [{ citations: [{ source_id: 'S1', quote: 'نص بنيوي' }] }] },
    { id: 'T-2', refusal: true, evidence: [], claims: [] }
  ], 10), /golden dataset is not evaluation-ready/);
});

test('غير المعتمدة تُتخطى وتُعدّ ولا تُفحص', () => {
  const r = build(jsonl([retrieval(), retrieval({ id: 'D-1', review_status: 'draft', sources: [] })]), opts);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.report.included, 1);
  assert.strictEqual(r.report.skipped_not_approved, 1);
});

test('مصدر غير متحقق منه يوقف البناء', () => {
  const c = retrieval(); c.sources[0].verified_in_original = false;
  const r = build(jsonl([c]), opts);
  assert.strictEqual(r.ok, false);
  assert.ok(r.errors.some(e => /verified_in_original/.test(e)));
  assert.strictEqual(r.envelope, null);
});

test('id مكرر، ومصدر متوقع غير موجود، وعدم تطابق الامتناع', () => {
  assert.ok(build(jsonl([retrieval(), retrieval()]), opts).errors.some(e => /مكرر/.test(e)));
  assert.ok(build(jsonl([retrieval({ expectedSourceIds: ['X'] })]), opts).errors.some(e => /غير موجود/.test(e)));
  assert.ok(build(jsonl([refusal({ abstention: { required: false } })]), opts).errors.some(e => /لا تطابق/.test(e)));
});

test('حكم الاستلزام pending يمنع الاعتماد، وبطاقة امتناع بمصادر متوقعة ترفض', () => {
  assert.ok(build(jsonl([retrieval({ entailment_review: { judgment: 'pending', reviewer: 'م' } })]), opts).errors.some(e => /judgment/.test(e)));
  assert.ok(build(jsonl([refusal({ expectedSourceIds: ['S1'], sources: [{ id: 'S1', text: 'ن', verified_in_original: true }] })]), opts).errors.some(e => /فارغة/.test(e)));
});

test('حالة غير معروفة، وJSON تالف، وبلا بطاقات معتمدة، وإصدار ناقص', () => {
  assert.ok(build(jsonl([retrieval({ review_status: 'ok' })]), opts).errors.some(e => /review_status/.test(e)));
  assert.ok(build('{bad json}\n', opts).errors.some(e => /السطر 1/.test(e)));
  assert.ok(build(jsonl([retrieval({ review_status: 'draft' })]), opts).errors.some(e => /لا توجد بطاقات معتمدة/.test(e)));
  assert.ok(build(jsonl([retrieval()]), { date: '2026-12-05' }).errors.some(e => /الإصدار/.test(e)));
});

test('يقبل مصفوفة JSON أيضاً', () => {
  assert.strictEqual(build(JSON.stringify([retrieval(), refusal()]), opts).ok, true);
});

test('CLI: يكتب الملف والبصمة ونسخة مؤرخة، وعند الخطأ لا يكتب شيئاً', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'golden-'));
  const cards = path.join(dir, 'cards.jsonl'), out = path.join(dir, 'out');
  const script = path.join(__dirname, '..', 'evaluation', 'build-golden.js');
  fs.writeFileSync(cards, jsonl([retrieval(), refusal()]));
  execFileSync('node', [script, cards, '--out', out, '--version', 'v001', '--date', '2026-12-05']);
  const main = path.join(out, 'golden-set.v001.json');
  assert.ok(fs.existsSync(main) && fs.existsSync(main + '.sha256'));
  assert.strictEqual(fs.readdirSync(path.join(out, 'archive')).length, 1);
  assert.strictEqual(JSON.parse(fs.readFileSync(main, 'utf8')).items.length, 2);

  const bad = path.join(dir, 'bad.jsonl'), out2 = path.join(dir, 'out2');
  fs.writeFileSync(bad, jsonl([retrieval({ sources: [] })]));
  const res = spawnSync('node', [script, bad, '--out', out2, '--version', 'v001']);
  assert.strictEqual(res.status, 1);
  assert.strictEqual(fs.existsSync(out2), false);
});
