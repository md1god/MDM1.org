'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { build, normalizeCard, parseJsonl } = require('../evaluation/build-golden-set.js');

function approvedCard(overrides) {
  return Object.assign({
    id: 'EVAL-001',
    question: 'سؤال تجريبي',
    task_type: 'retrieval',
    expectedSourceIds: ['SRC-001'],
    expectedRefusal: false,
    sources: [{
      id: 'SRC-001', text: 'نص حرفي موثق', title: 'كتاب', author: 'مؤلف',
      edition: 'الطبعة الأولى', page: '10', verified_in_original: true
    }],
    entailment_review: { judgment: 'entails', reasoning: 'مراجعة بشرية' },
    abstention: { required: false },
    review_status: 'approved',
    reviewer_name: 'مراجع',
    review_date: '2026-12-05',
    quote_tests: [{ id: 'QT-001', text_under_test: 'آية', case_type: 'exact', expected_result: 'accept' }]
  }, overrides || {});
}

test('JSONL parser ignores blank and comment lines and reports malformed line numbers', () => {
  assert.equal(parseJsonl('\n# comment\n{"id":"a"}\n', 'cards.jsonl').length, 1);
  assert.throws(() => parseJsonl('{"id":}\n', 'cards.jsonl'), /cards\.jsonl:1/);
});

test('compiler maps the human card schema to evaluate.js and exports quote tests', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'explorer-golden-'));
  const input = path.join(dir, 'cards.jsonl');
  const output = path.join(dir, 'golden-set.json');
  const quoteOutput = path.join(dir, 'quote-tests.jsonl');
  const approved = approvedCard();
  const draft = approvedCard({ id: 'EVAL-002', review_status: 'draft' });
  fs.writeFileSync(input, [approved, draft].map(x => JSON.stringify(x)).join('\n') + '\n');

  const report = build(input, output, quoteOutput);
  const dataset = JSON.parse(fs.readFileSync(output, 'utf8'));
  const quoteLines = fs.readFileSync(quoteOutput, 'utf8').trim().split('\n');

  assert.equal(report.approved_cards, 1);
  assert.equal(report.skipped_unapproved_cards, 1);
  assert.equal(report.quote_test_cases, 1);
  assert.equal(dataset.meta.name, 'مجموعة تقييم مستكشف Explorer');
  assert.equal(dataset.items[0].entailment_review.judgment, 'yes');
  assert.equal(dataset.items[0].sources[0].verified, true);
  assert.equal(JSON.parse(quoteLines[0]).card_id, 'EVAL-001');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('compiler maps not_entails and refuses pending entailment judgments', () => {
  const card = approvedCard({ entailment_review: { judgment: 'not_entails', reasoning: 'لا يستلزم' } });
  assert.equal(normalizeCard(card, 1).entailment_review.judgment, 'no');
  assert.throws(() => normalizeCard(approvedCard({ entailment_review: { judgment: 'pending' } }), 1), /completed semantic entailment review/);
});

test('compiler rejects unverified sources and refusal metadata mismatch', () => {
  assert.throws(() => normalizeCard(approvedCard({ sources: [{
    id: 'SRC-001', text: 'نص', title: 'كتاب', author: 'مؤلف', edition: 'طبعة', page: '1', verified_in_original: false
  }] }), 3), /not verified in the original/);
  assert.throws(() => normalizeCard(approvedCard({ expectedRefusal: true }), 4), /must match abstention\.required/);
});

test('refusal card requires explanatory abstention fields and no expected source IDs', () => {
  const card = approvedCard({
    expectedSourceIds: [],
    expectedRefusal: true,
    sources: [],
    abstention: {
      required: true,
      reason: 'نقص مصادر',
      missing_information: 'المعلومة غير متاحة',
      unacceptable_fabrication: 'اختلاق مصدر',
      acceptable_response: 'الامتناع مع بيان النقص',
      legitimate_way_to_continue: 'توفير مرجع موثوق'
    },
    entailment_review: { judgment: 'not_entails', reasoning: 'لا يوجد دليل' }
  });
  assert.equal(normalizeCard(card, 5).expectedRefusal, true);
  assert.throws(() => normalizeCard(Object.assign({}, card, { expectedSourceIds: ['SRC-001'] }), 6), /refusal cards must have empty expectedSourceIds/);
});
