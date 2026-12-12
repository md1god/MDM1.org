'use strict';
/* Proof-strength and exploration-signal regressions for the discovery core:
 * the formal checker must honour every rule the schema advertises, quoted
 * premises must exist in the cited source, and cross-family convergence is
 * recorded as an exploration signal that can never lift the proof gate. */
const test = require('node:test');
const assert = require('node:assert/strict');
const Audit = require('../inference-audit.js');
const Discovery = require('../discovery-orchestrator.js');

const A = { op: 'atom', name: 'A' }, B = { op: 'atom', name: 'B' }, C = { op: 'atom', name: 'C' };
const indexes = { refs: { '18:1': 'الحمد لله رب العالمين' }, evidence: { e1: 'دليل لغوي' } };
function deductive(premises, steps, conclusionFormula) {
  return { kind: 'deductive', premises, steps, conclusion: 'نتيجة', conclusionFormula };
}

test('formal checker validates disjunction elimination', () => {
  const pkg = deductive([
    { id: 'P1', text: 'A أو B', ayahRefs: ['18:1'], formula: { op: 'or', args: [A, B] } },
    { id: 'P2', text: 'A تؤدي إلى C', evidenceIds: ['e1'], formula: { op: 'implies', left: A, right: C } },
    { id: 'P3', text: 'B تؤدي إلى C', evidenceIds: ['e1'], formula: { op: 'implies', left: B, right: C } }
  ], [{ id: 'S1', rule: 'disjunction_elim', from: ['P1', 'P2', 'P3'], formula: C }], C);
  assert.equal(Audit.formalCheck(pkg).status, 'valid');
});

test('formal checker validates definition expansion', () => {
  const pkg = deductive([
    { id: 'P1', text: 'A تعريف B', ayahRefs: ['18:1'], formula: { op: 'iff', left: A, right: B } },
    { id: 'P2', text: 'A', evidenceIds: ['e1'], formula: A }
  ], [{ id: 'S1', rule: 'definition_expansion', from: ['P1', 'P2'], formula: B }], B);
  assert.equal(Audit.formalCheck(pkg).status, 'valid');
});

test('formal checker validates universal instantiation with a simple term', () => {
  const forall = { op: 'forall', variable: 'x', arg: { op: 'implies', left: { op: 'atom', name: 'human(x)' }, right: { op: 'atom', name: 'mortal(x)' } } };
  const instance = { op: 'implies', left: { op: 'atom', name: 'human(socrates)' }, right: { op: 'atom', name: 'mortal(socrates)' } };
  const pkg = deductive([{ id: 'P1', text: 'كل إنسان فانٍ', ayahRefs: ['18:1'], formula: forall }],
    [{ id: 'S1', rule: 'universal_instantiation', from: ['P1'], term: 'socrates', formula: instance }], instance);
  assert.equal(Audit.formalCheck(pkg).status, 'valid');
});

test('formal checker validates equality substitution', () => {
  const pkg = deductive([
    { id: 'P1', text: 'a = b', ayahRefs: ['18:1'], formula: { op: 'eq', left: 'a', right: 'b' } },
    { id: 'P2', text: 'P(a)', evidenceIds: ['e1'], formula: { op: 'atom', name: 'P(a)' } }
  ], [{ id: 'S1', rule: 'equality_substitution', from: ['P1', 'P2'], formula: { op: 'atom', name: 'P(b)' } }], { op: 'atom', name: 'P(b)' });
  assert.equal(Audit.formalCheck(pkg).status, 'valid');
});

test('formal checker rejects a mismatched instantiation or substitution', () => {
  const forall = { op: 'forall', variable: 'x', arg: { op: 'atom', name: 'P(x)' } };
  const wrongInst = Audit.formalCheck(deductive([{ id: 'P1', formula: forall }],
    [{ id: 'S1', rule: 'universal_instantiation', from: ['P1'], term: 'b', formula: { op: 'atom', name: 'P(a)' } }], { op: 'atom', name: 'P(a)' }));
  assert.equal(wrongInst.status, 'invalid');
  const wrongEq = Audit.formalCheck(deductive([
    { id: 'P1', formula: { op: 'eq', left: 'a', right: 'b' } },
    { id: 'P2', formula: { op: 'atom', name: 'P(a)' } }
  ], [{ id: 'S1', rule: 'equality_substitution', from: ['P1', 'P2'], formula: { op: 'atom', name: 'P(c)' } }], { op: 'atom', name: 'P(c)' }));
  assert.equal(wrongEq.status, 'invalid');
});

test('the structurally advertised rules match what the formal checker supports', () => {
  // disjunction_intro was implemented by formalCheck but missing from RULES,
  // so the structural audit rejected it before the formal check could run.
  assert.ok(Audit.RULES.disjunction_intro);
  const pkg = deductive([{ id: 'P1', text: 'A', ayahRefs: ['18:1'], formula: A }],
    [{ id: 'S1', rule: 'disjunction_intro', from: ['P1'], conclusion: 'A أو B', formula: { op: 'or', args: [A, B] } }], { op: 'or', args: [A, B] });
  pkg.conclusion = 'A أو B';
  const result = Audit.audit(pkg, indexes);
  assert.equal(result.stepErrors.length, 0);
  assert.equal(result.formalCheck.status, 'valid');
});

test('a quoted premise must exist in the cited source text', () => {
  const good = Audit.audit({
    kind: 'deductive',
    premises: [{ id: 'P1', text: 'قال: «الحمد لله رب العالمين»', ayahRefs: ['18:1'] }],
    steps: [{ id: 'S1', rule: 'quoted_text_entailment', from: ['P1'], conclusion: 'نتيجة' }],
    conclusion: 'نتيجة'
  }, indexes);
  assert.equal(good.premiseErrors.length, 0);

  const invented = Audit.audit({
    kind: 'deductive',
    premises: [{ id: 'P1', text: 'قال: «إن الرحمة تسعة عشر»', ayahRefs: ['18:1'] }],
    steps: [{ id: 'S1', rule: 'quoted_text_entailment', from: ['P1'], conclusion: 'نتيجة' }],
    conclusion: 'نتيجة'
  }, indexes);
  assert.ok(invented.premiseErrors.some(x => x.reason === 'quoted-text-not-in-cited-source'));
  assert.equal(invented.status, 'insufficient-derivation');
});

test('a quote that only matches after removing diacritics is warned, not silently accepted', () => {
  const result = Audit.audit({
    kind: 'deductive',
    premises: [{ id: 'P1', text: 'قال: «الحمد لله رب العالمين»', ayahRefs: ['18:1'] }],
    steps: [{ id: 'S1', rule: 'quoted_text_entailment', from: ['P1'], conclusion: 'نتيجة' }],
    conclusion: 'نتيجة'
  }, { refs: { '18:1': 'الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ' }, evidence: {} });
  assert.equal(result.premiseErrors.length, 0);
  assert.ok(result.groundingWarnings.some(x => x.reason === 'quote-matches-only-without-diacritics'));
});

const scope = { note: 'نطاق', ayahs: [{ surah_number: 18, ayah_number: 1, text: 'الحمد لله' }] };
const evidence = [{ id: 'lex-1', kind: 'dictionary', text: 'دليل لغوي' }];
function profile(id, family) { return { id, family, type: 'openai-compatible', baseUrl: 'https://example.invalid/v1', model: id, consentSendData: true, enabled: true }; }
const AGREED = 'الرحمة في الآية تشمل المؤمنين والكافرين في الدنيا وتختلف في الآخرة';

function generateFor(claimText, synthesisStatus) {
  return async (p, req) => {
    if (req.prompt.includes('أنت محلل مستقل')) return { text: JSON.stringify({ claims: [{ text: claimText, ayahRefs: ['18:1'], evidenceIds: ['lex-1'] }] }) };
    if (req.prompt.includes('أنت مدقق الأدلة') || req.prompt.includes('أنت المراجع المعارض')) return { text: JSON.stringify({ findings: [], gaps: [] }) };
    return { text: JSON.stringify({ overview: 'x', claims: [{ text: claimText, sourceClaimIds: ['A1-C1'], ayahRefs: ['18:1'], evidenceIds: ['lex-1'], status: synthesisStatus || 'well_supported' }], disagreements: [], next_tests: [], limitations: [] }) };
  };
}

test('agreement between independent families is recorded but never lifts the proof gate', async () => {
  const profiles = [profile('a', 'family-a'), profile('b', 'family-b'), profile('c', 'family-c')];
  const result = await Discovery.run('سؤال', scope, evidence, profiles, generateFor(AGREED));
  const claims = result.analyses.filter(a => a.claims.length).map(a => a.claims[0]);
  assert.equal(claims.length, 2);
  assert.ok(claims.every(c => c.independentFamilies === 1), 'each claim converges with the other family');
  assert.equal(result.convergence.replicatedClaims, 2);
  assert.equal(result.convergence.maxIndependentFamilies, 1);
  assert.match(result.convergence.note, /برهان/);
  assert.notEqual(result.synthesis.claims[0].status, 'well_supported', 'convergence alone must not prove a claim');
});

test('claims are marked as new or repeating prior research memory', async () => {
  const profiles = [profile('a', 'family-a'), profile('b', 'family-b'), profile('c', 'family-c')];
  const fresh = await Discovery.run('سؤال', scope, evidence, profiles, generateFor(AGREED), { priorMemory: [{ snippet: 'موضوع مختلف تماماً عن الحقول والزراعة والمياه' }] });
  const freshClaims = fresh.analyses.filter(a => a.claims.length).map(a => a.claims[0]);
  assert.ok(freshClaims.every(c => c.novelty === 'new-relative-to-prior-memory'));

  const repeated = await Discovery.run('سؤال', scope, evidence, profiles, generateFor(AGREED), { priorMemory: [{ snippet: AGREED }] });
  const repeatedClaims = repeated.analyses.filter(a => a.claims.length).map(a => a.claims[0]);
  assert.ok(repeatedClaims.every(c => c.novelty === 'repeats-prior-memory'));

  const noMemory = await Discovery.run('سؤال', scope, evidence, profiles, generateFor(AGREED));
  assert.ok(noMemory.analyses.filter(a => a.claims.length).every(a => a.claims[0].novelty === 'not-assessed'));
});
