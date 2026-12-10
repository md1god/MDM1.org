const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../understanding-engine.js');

function corpus() {
  return {
    surahs: [
      { number: 1, name: 'الفاتحة', ayahs: [{ number: 1, text: 'بسم الله الرحمن الرحيم' }, { number: 2, text: 'الحمد لله رب العالمين' }] },
      { number: 18, name: 'الكهف', ayahs: [
        { number: 1, text: 'الحمد لله الذي أنزل على عبده الكتاب ولم يجعل له عوجا' },
        { number: 2, text: 'قيما لينذر بأسا شديدا من لدنه ويبشر المؤمنين' },
        { number: 3, text: 'ماكثين فيه أبدا' }
      ] }
    ]
  };
}

test('model validators reject null entries instead of throwing', () => {
  const layer = { key: 'literal', claims: [] };
  const scope = { ayahs: [] };
  const out = Engine.validateModelOutput({ status: 'supported', claims: [null], counterevidence: [null], limitations: [] }, layer, scope, {});
  assert.equal(out.ok, true);
  assert.equal(out.claims.length, 0);
  assert.equal(out.counterevidence.length, 0);
  assert.equal(out.rejected.length, 1);
  assert.equal(out.status, 'insufficient');
  const adjudication = Engine.validateAdjudication({ status: 'mixed', agreements: [null], disagreements: [null], gaps: [], synthesisClaims: [null] }, [], scope, {});
  assert.equal(adjudication.ok, true);
  assert.equal(adjudication.agreements.length, 0);
  assert.equal(adjudication.disagreements.length, 0);
  assert.equal(adjudication.synthesisClaims.length, 0);
});

test('resolves a named surah to every ayah in the local corpus', () => {
  const scope = Engine.scopeFor('حلل سورة الكهف تحليلا بنيويا', corpus());
  assert.equal(scope.type, 'surah');
  assert.equal(scope.surah_number, 18);
  assert.equal(scope.ayahs.length, 3);
});

test('does not mistake a topic mentioning women for an explicit Surah An-Nisa request', () => {
  const data = corpus();
  data.surahs.push({ number: 4, name: 'النساء', ayahs: [{ number: 1, text: 'يا أيها الناس اتقوا ربكم' }] });
  const scope = Engine.scopeFor('ما أحكام النساء في المجتمع؟', data);
  assert.notEqual(scope.type, 'surah');
});

test('resolves explicit ayah ranges without falling back to lexical guesses', () => {
  const scope = Engine.scopeFor('حلل الآيات 18:1-3', corpus());
  assert.equal(scope.type, 'explicit_refs');
  assert.deepEqual(scope.ayahs.map(x => x.surah_number + ':' + x.ayah_number), ['18:1', '18:2', '18:3']);
});

test('runs all twenty core layers and returns explicit statuses', async () => {
  const result = await Engine.run('حلل سورة الكهف', corpus(), [], {});
  assert.equal(result.layers.length, 20);
  assert.equal(result.summary.total, 20);
  assert.equal(result.layers.find(x => x.key === 'perceptual').status, 'not_applicable');
  assert.ok(result.layers.every(x => ['supported', 'disputed', 'insufficient', 'not_applicable'].includes(x.status)));
});

test('keeps intuition and synthesis in hypothesis-only mode', async () => {
  const result = await Engine.run('ما العلاقة بين القصص؟', corpus(), [], {});
  for (const key of ['synthetic', 'intuitive']) {
    const layer = result.layers.find(x => x.key === key);
    assert.equal(layer.claims[0].kind, 'hypothesis');
    assert.equal(layer.status, 'insufficient');
  }
});

test('rejects model claims citing ayahs outside the supplied analysis scope', () => {
  const scope = Engine.scopeFor('حلل سورة الكهف', corpus());
  const checked = Engine.validateModelOutput({
    status: 'supported',
    claims: [{ text: 'استنتاج', kind: 'reasoned_inference', ayahRefs: ['18:99'], evidenceIds: [], confidence: 0.9 }],
    counterevidence: [], limitations: []
  }, { key: 'analytical' }, scope, {});
  assert.equal(checked.ok, true);
  assert.equal(checked.status, 'insufficient');
  assert.equal(checked.claims.length, 0);
  assert.equal(checked.rejected.length, 1);
});

test('rejects model claims that invent source identifiers', () => {
  const scope = Engine.scopeFor('حلل سورة الكهف', corpus());
  const checked = Engine.validateModelOutput({
    status: 'supported',
    claims: [{ text: 'استنتاج', kind: 'reasoned_inference', ayahRefs: ['18:1'], evidenceIds: ['invented'], confidence: 0.9 }],
    counterevidence: [], limitations: []
  }, { key: 'analytical' }, scope, {});
  assert.equal(checked.claims.length, 0);
  assert.equal(checked.rejected.length, 1);
});

test('cross-layer adjudication requires independent layers and grounded references', () => {
  const scope = Engine.scopeFor('حلل سورة الكهف', corpus());
  const layers = [
    { key: 'literal', claims: [{ text: 'نص', ayahRefs: [{ surah_number: 18, ayah_number: 1 }] }] },
    { key: 'analytical', claims: [{ text: 'تحليل', ayahRefs: [{ surah_number: 18, ayah_number: 1 }, { surah_number: 18, ayah_number: 2 }], evidenceIds: ['source1'] }] },
    { key: 'critical', claims: [{ text: 'مراجعة', ayahRefs: [{ surah_number: 18, ayah_number: 1 }] }] }
  ];
  const evidenceMap = { source1: { id: 'source1' } };
  const checked = Engine.validateAdjudication({
    status: 'convergent',
    agreements: [
      { statement: 'تقارب غير موثق', layerKeys: ['literal'], ayahRefs: ['18:1'], evidenceIds: [] },
      { statement: 'تقارب مستند', layerKeys: ['literal', 'analytical'], ayahRefs: ['18:1'], evidenceIds: [] }
    ],
    disagreements: [], gaps: [],
    synthesisClaims: [{ text: 'تركيب مستند', layerKeys: ['analytical'], ayahRefs: ['18:2'], evidenceIds: ['source1'] }]
  }, layers, scope, evidenceMap);
  assert.equal(checked.ok, true);
  assert.equal(checked.agreements.length, 1);
  assert.equal(checked.synthesisClaims.length, 1);
  assert.equal(checked.rejectedCount, 1);
});

test('shared ayah references are explicitly not treated as semantic agreement', () => {
  const shared = Engine.sharedReferenceMap([
    { key: 'literal', claims: [{ ayahRefs: [{ surah_number: 18, ayah_number: 1 }] }] },
    { key: 'critical', claims: [{ ayahRefs: [{ surah_number: 18, ayah_number: 1 }] }] }
  ]);
  assert.equal(shared.length, 1);
  assert.match(shared[0].note, /لا يعني اتفاقاً في المعنى/);
});

test('does not claim a surah-wide conclusion for lexical retrieval scope', async () => {
  const result = await Engine.run('الحمد', corpus(), [], {});
  assert.equal(result.scope.type, 'retrieved_ayahs');
  assert.match(result.scope.note, /ليست حصراً موضوعياً كاملاً/);
});

test('keeps reflective layers separate from exegesis and doctrine', async () => {
  const result = await Engine.run('تدبر سورة الكهف', corpus(), [], {});
  const layer = result.layers.find(x => x.key === 'spiritual');
  assert.equal(layer.status, 'insufficient');
  assert.ok(layer.limitations.some(x => /التأمل الشخصي منفصل/.test(x)));
});
