'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Evaluation = require('../evaluation/evaluate.js');

function approvedItem(overrides) {
  return Object.assign({
    id: 'q1',
    question: 'سؤال له دليل',
    expectedSourceIds: ['s1', 's2'],
    expectedRefusal: false,
    sources: [
      { id: 's1', text: 'اقتباس صحيح هنا', title: 'كتاب أ', author: 'مؤلف أ', edition: 'طبعة أ', page: '12', verified: true },
      { id: 's2', text: 'نص مصدر آخر', title: 'كتاب ب', author: 'مؤلف ب', edition: 'طبعة ب', reference: 'باب 1', verified: true }
    ],
    entailment_review: { judgment: 'yes', reasoning: 'وجه الدلالة موثق' },
    review_status: 'approved',
    reviewer_name: 'مراجع',
    review_date: '2026-12-05'
  }, overrides || {});
}

test('golden evaluator computes retrieval, quote precision, and refusal metrics', () => {
  const golden = {
    schema_version: 1,
    items: [
      approvedItem(),
      approvedItem({
        id: 'q2', question: 'سؤال بلا دليل', expectedSourceIds: [], expectedRefusal: true,
        sources: [], entailment_review: { judgment: 'no', reasoning: 'لا يوجد دليل كافٍ' }
      })
    ]
  };
  const outputs = [
    { id: 'q1', evidence: [{ source_id: 's1' }], refusal: false,
      claims: [{ text: 'ادعاء مدعوم جزئياً', citations: [{ source_id: 's1', quote: 'اقتباس صحيح' }, { source_id: 's2', quote: 'اقتباس مختلق' }] }, { text: 'ادعاء بلا مرجع', citations: [] }] },
    { id: 'q2', evidence: [], refusal: true, claims: [] }
  ];
  const m = Evaluation.evaluate(golden, outputs, 10);
  assert.equal(m.recall_at_k, 0.5);
  assert.equal(m.exact_quote_precision, 0.5);
  assert.equal(m.unsupported_claim_rate, 0.5);
  assert.equal(m.correct_refusal_rate, 1);
  assert.equal(m.refusal_decision_accuracy, 1);
  assert.equal(m.incorrect_refusal_count, 0);
  assert.equal(m.missed_refusal_count, 0);
  assert.equal(m.fabricated_source_count, 0);
});

test('golden evaluator counts invented source IDs and unsupported citations', () => {
  const golden = { schema_version: 1, items: [approvedItem({
    expectedSourceIds: [], sources: [],
    entailment_review: { judgment: 'no', reasoning: 'لا يوجد سند' }
  })] };
  const outputs = [{ id: 'q1', evidence: [], claims: [{ text: 'claim', citations: [{ source_id: 'missing', quote: 'x' }] }] }];
  const metrics = Evaluation.evaluate(golden, outputs);
  assert.equal(metrics.fabricated_source_count, 1);
  assert.equal(metrics.unsupported_claim_rate, 1);
});

test('golden evaluator detects false refusal on answerable questions', () => {
  const golden = { schema_version: 1, items: [approvedItem()] };
  const metrics = Evaluation.evaluate(golden, [{ id: 'q1', refusal: true, evidence: [], claims: [] }]);
  assert.equal(metrics.incorrect_refusal_count, 1);
  assert.equal(metrics.refusal_decision_accuracy, 0);
  assert.equal(metrics.correct_refusal_rate, null);
});

test('evaluation refuses drafts and unverified or incomplete sources by default', () => {
  const draft = { schema_version: 1, items: [approvedItem({ review_status: 'draft' })] };
  assert.throws(() => Evaluation.evaluate(draft, []), /not evaluation-ready/);
  const unverified = { schema_version: 1, items: [approvedItem({ sources: [
    { id: 's1', text: 'نص', title: 'كتاب', author: 'مؤلف', edition: 'طبعة', page: '1', verified: false },
    { id: 's2', text: 'نص', title: 'كتاب', author: 'مؤلف', edition: 'طبعة', page: '2', verified: true }
  ] })] };
  assert.throws(() => Evaluation.evaluate(unverified, []), /not evaluation-ready/);
});

test('golden dataset validation rejects duplicate IDs, missing source text, and unknown expected refs', () => {
  const v = Evaluation.validateGolden({ schema_version: 1, items: [
    { id: 'same', question: 'سؤال', expectedSourceIds: ['missing'], expectedRefusal: false, sources: [{ id: 's1' }] },
    { id: 'same', question: '', expectedSourceIds: [], expectedRefusal: false, sources: [] }
  ] });
  assert.equal(v.ok, false);
  assert.ok(v.errors.length >= 4);
});

test('approved validation rejects pending semantic review and missing bibliographic fields', () => {
  const item = approvedItem({
    entailment_review: { judgment: 'pending' },
    sources: [{ id: 's1', text: 'نص', verified: true }]
  });
  const v = Evaluation.validateGolden({ schema_version: 1, items: [item] }, { requireApproved: true });
  assert.equal(v.ok, false);
  assert.ok(v.errors.some(e => /semantic entailment review/.test(e)));
  assert.ok(v.errors.some(e => /source title missing/.test(e)));
});


test('evaluation cannot bypass human approval with caller options', () => {
  const draft = { schema_version: 1, items: [approvedItem({ review_status: 'draft' })] };
  assert.throws(() => Evaluation.evaluate(draft, [], 10, { requireApproved: false }), /not evaluation-ready/);
});
