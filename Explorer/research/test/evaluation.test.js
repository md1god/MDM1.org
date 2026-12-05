'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Evaluation = require('../evaluation/evaluate.js');

test('golden evaluator computes retrieval, quote precision, and refusal metrics', () => {
  const golden = {
    schema_version: 1,
    items: [
      { id: 'q1', question: 'سؤال له دليل', expectedSourceIds: ['s1', 's2'], expectedRefusal: false,
        sources: [{ id: 's1', text: 'اقتباس صحيح هنا' }, { id: 's2', text: 'نص مصدر آخر' }] },
      { id: 'q2', question: 'سؤال بلا دليل', expectedSourceIds: [], expectedRefusal: true, sources: [] }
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
  assert.equal(m.fabricated_source_count, 0);
});

test('golden evaluator counts invented source IDs', () => {
  const golden = { schema_version: 1, items: [{ id: 'q', question: 'سؤال', expectedSourceIds: [], expectedRefusal: false, sources: [] }] };
  const outputs = [{ id: 'q', evidence: [], claims: [{ text: 'claim', citations: [{ source_id: 'missing', quote: 'x' }] }] }];
  assert.equal(Evaluation.evaluate(golden, outputs).fabricated_source_count, 1);
});

test('golden dataset validation rejects duplicate IDs and missing source text', () => {
  const v = Evaluation.validateGolden({ schema_version: 1, items: [
    { id: 'same', question: 'سؤال', expectedSourceIds: [], sources: [{ id: 's1' }] },
    { id: 'same', question: '', expectedSourceIds: [], sources: [] }
  ] });
  assert.equal(v.ok, false);
  assert.ok(v.errors.length >= 3);
});
