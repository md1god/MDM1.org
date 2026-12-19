'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const CT = require('../corpus-tools.js');
const Discovery = require('../discovery-orchestrator.js');
const Report = require('../discovery-report.js');

const corpus = { surahs: [
  { number: 1, ayahs: [{ number: 1, text: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ' }, { number: 2, text: 'الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ' }] },
  { number: 2, ayahs: [{ number: 1, text: 'الم' }, { number: 2, text: 'الله الرحمن الله' }] }
] };

test('count compares the model-claimed number with the real count in the text (diacritics/alef-insensitive, whole words)', () => {
  const ok = CT.run(corpus, { type: 'count', term: 'الله', expected: 3 });
  assert.equal(ok.status, 'confirmed'); assert.equal(ok.actual, 3);
  const bad = CT.run(corpus, { type: 'count', term: 'الله', expected: 5 });
  assert.equal(bad.status, 'contradicted'); assert.equal(bad.actual, 3);
  assert.equal(CT.run(corpus, { type: 'count', term: 'الله', scope: { surah: 2 } }).actual, 2);
  assert.equal(CT.run(corpus, { type: 'count', term: 'رحم', mode: 'word' }).actual, 0, 'whole word does not match inside other words');
  assert.equal(CT.run(corpus, { type: 'count', term: 'رحم', mode: 'substring' }).actual, 2);
});

test('normalization folds Arabic alif-maqsura only and preserves other letters', () => {
  const outsideAlphabet = String.fromCodePoint(0x6CC);
  assert.equal(CT.norm('ى'), 'ي');
  assert.equal(CT.norm(outsideAlphabet), outsideAlphabet);
  assert.notEqual(CT.norm(outsideAlphabet), 'ي');
  const probe = { surahs: [{ number: 1, ayahs: [{ number: 1, text: outsideAlphabet }] }] };
  assert.equal(CT.run(probe, { type: 'count', term: 'ي' }).actual, 0);
});

test('cooccur and exists measure presence only; invalid or corpus-less checks never throw', () => {
  assert.equal(CT.run(corpus, { type: 'cooccur', terms: ['الله', 'الرحمن'], unit: 'ayah' }).actual, 2);
  assert.equal(CT.run(corpus, { type: 'cooccur', terms: ['الله', 'الرحمن'], unit: 'surah' }).actual, 2);
  assert.equal(CT.run(corpus, { type: 'exists', term: 'الم', ayahRef: '2:1' }).status, 'confirmed');
  assert.equal(CT.run(corpus, { type: 'exists', term: 'الم', ayahRef: '1:1' }).status, 'contradicted');
  assert.equal(CT.run(corpus, { type: 'bogus' }).status, 'invalid');
  assert.equal(CT.run(null, { type: 'count', term: 'x' }).status, 'no-corpus');
  assert.doesNotThrow(() => CT.sanitizeChecks('junk'));
  assert.equal(CT.sanitizeChecks([{ type: 'count' }, { type: 'count', term: 'ا' }]).length, 1);
});

test('discovery evaluates analyst checks against the corpus, flags contradictions, and exports them', async () => {
  const scope = { note: 'ن', ayahs: [{ surah_number: 1, ayah_number: 1, text: 'بسم' }] };
  const p = (id, family) => ({ id, family, type: 'openai-compatible', baseUrl: 'https://' + id + '.invalid/v1', model: id, consentSendData: true, enabled: true });
  let analystPrompt = '';
  const generate = async (prof, req) => {
    if (req.prompt.includes('أنت محلل مستقل')) { analystPrompt = req.prompt; return { text: JSON.stringify({ summary: 's', claims: [{ text: 'لفظ الجلالة يرد 5 مرات', ayahRefs: ['1:1'], evidenceIds: [], checks: [{ type: 'count', term: 'الله', expected: 5 }, { type: 'nonsense' }] }] }), provider: 'p', model: prof.model }; }
    return { text: '{}', provider: 'p', model: prof.model };
  };
  const result = await Discovery.run('سؤال', scope, [], [p('a', 'fam-a'), p('b', 'fam-b'), p('c', 'fam-c')], generate, { corpus });
  const claim = result.analyses.find((a) => a.claims.length).claims[0];
  assert.equal(claim.checks.length, 1, 'invalid check dropped');
  assert.equal(claim.checkResults[0].status, 'contradicted');
  assert.equal(claim.checkResults[0].actual, 3);
  assert.ok(analystPrompt.includes('checks'), 'analysts are told how to attach checks');
  assert.ok(Report.build('سؤال', result, {}).includes('فحص النص'));
  const noCorpus = await Discovery.run('سؤال', scope, [], [p('a', 'fam-a'), p('b', 'fam-b'), p('c', 'fam-c')], generate, {});
  assert.equal(noCorpus.analyses.find((a) => a.claims.length).claims[0].checkResults, undefined);
});

test('check budget caps work per run, reuses identical checks, and marks skipped ones explicitly', () => {
  const claims = Array.from({ length: 10 }, (_, i) => ({ checks: [{ type: 'count', term: 'الله' }, { type: 'count', term: 'كلمة' + i }] }));
  const analyses = [{ claims }];
  CT.runChecks(corpus, analyses, { maxChecks: 5 });
  const all = claims.flatMap((c) => c.checkResults);
  assert.equal(all.filter((r) => r.status === 'skipped').length, 6, '1 shared check + 4 distinct fit the budget of 5; the other 6 are skipped');
  assert.ok(all.some((r) => r.status === 'skipped'));
  assert.equal(all[0], all[2], 'identical check is computed once and reused');
  assert.match(CT.describe(all.find((r) => r.status === 'skipped')), /لم يُنفّذ/);
});
