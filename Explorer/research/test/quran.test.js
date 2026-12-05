'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Quran = require('../quran.js');
const counts = [7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];
function corpus() {
  return {
    schema_version: 1, ayah_count: 6236, source: { sha256: 'a'.repeat(64), size_bytes: 100 },
    surahs: counts.map((count, i) => ({
      number: i + 1, name: 'سورة ' + (i + 1), ayah_count: count,
      basmala_display: i !== 0 && i !== 8,
      ayahs: Array.from({ length: count }, (_, j) => ({
        number: j + 1,
        text: i === 0 && j === 0 ? 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ' :
          (i === 1 && j === 0 ? 'الم ذلك الكتاب لا ريب فيه' : 'نص تجريبي ' + (i + 1) + ':' + (j + 1))
      }))
    }))
  };
}
test('validates corpus sequence and totals', () => {
  const c = corpus();
  assert.equal(Quran.validateCorpus(c).ok, true);
  c.surahs[2].ayahs[0].number = 9;
  assert.equal(Quran.validateCorpus(c).ok, false);
});
test('retrieves surah, ayah and local context', () => {
  const c = corpus();
  assert.equal(Quran.getSurah(c, 2).name, 'سورة 2');
  assert.equal(Quran.getAyah(c, 2, 1).text, 'الم ذلك الكتاب لا ريب فيه');
  assert.equal(Quran.getContext(c, 2, 2, 1).length, 3);
  assert.deepEqual(Quran.getContext(c, 999, 1, 1), []);
});
test('search ignores Arabic diacritics without changing stored text', () => {
  const c = corpus();
  const r = Quran.search(c, 'بسم الله الرحمن الرحيم', 10);
  assert.equal(r[0].surah_number, 1);
  assert.equal(r[0].ayah_number, 1);
  assert.match(r[0].text, /بِسْمِ/);
});
test('search returns exact phrase before partial matches', () => {
  const c = corpus();
  const r = Quran.search(c, 'ذلك الكتاب لا ريب فيه', 10);
  assert.equal(r[0].surah_number, 2);
  assert.equal(r[0].match_type, 'phrase');
});

test('exact Quran quote verifier accepts every original ayah and rejects altered text', () => {
  const c = corpus();
  for (const surah of c.surahs) {
    for (const ayah of surah.ayahs) {
      assert.equal(Quran.verifyQuote(c, surah.number, ayah.number, ayah.text).ok, true);
      assert.equal(Quran.verifyQuote(c, surah.number, ayah.number, ayah.text + 'م').ok, false);
    }
  }
  assert.equal(Quran.verifyQuote(c, 1, 1, 'بِسْمِ اللَّهِ').ok, true);
  assert.equal(Quran.verifyQuote(c, 1, 1, 'بِسْمِ اللهِ').ok, false);
  assert.equal(Quran.verifyQuote(c, 1, 2, 'غير موجود').status, 'quote_rejected');
  assert.equal(Quran.verifyQuote(c, 999, 1, 'نص').status, 'invalid_reference');
});
test('rejects missing or invalid source checksum', () => {
  const c = corpus();
  c.source.sha256 = null;
  assert.equal(Quran.validateCorpus(c).ok, false);
});


test('rejects per-surah count drift even when total remains 6236', () => {
  const c = corpus();
  c.surahs[0].ayahs.pop();
  c.surahs[0].ayah_count--;
  c.surahs[1].ayahs.push({ number: c.surahs[1].ayahs.length + 1, text: 'آية منقولة للاختبار' });
  c.surahs[1].ayah_count++;
  c.ayah_count = c.surahs.reduce((n, s) => n + s.ayah_count, 0);
  assert.equal(c.ayah_count, 6236);
  assert.equal(Quran.validateCorpus(c).ok, false);
});

test('quote verifier rejects empty, whitespace-only, and too-short fragments', () => {
  const c = corpus();
  assert.equal(Quran.verifyQuote(c, 1, 1, '').status, 'empty_quote');
  assert.equal(Quran.verifyQuote(c, 1, 1, '   ').status, 'empty_quote');
  assert.equal(Quran.verifyQuote(c, 2, 1, 'الم').ok, true);
  assert.equal(Quran.verifyQuote(c, 2, 1, 'ال').status, 'quote_too_short');
  assert.equal(Quran.verifyQuote(c, 2, 1, 'م').status, 'quote_too_short');
  assert.equal(Quran.verifyQuote(c, 2, 1, '   الم   ').ok, true);

  // Short Quranic openings remain verifiable when they are complete standalone text.
  const shortCorpus = corpus();
  shortCorpus.surahs[0].ayahs[0].text = 'ص';
  shortCorpus.surahs[0].ayahs[1].text = 'طه';
  assert.equal(Quran.verifyQuote(shortCorpus, 1, 1, 'ص').ok, true);
  assert.equal(Quran.verifyQuote(shortCorpus, 1, 2, 'طه').ok, true);
});

test('runtime Quran reference resolution verifies each verse before exposing its text', () => {
  const c = corpus();
  const refs = [
    { surah_number: 2, ayah_number: 1 },
    { surah_number: 999, ayah_number: 1 },
    { surah_number: 2, ayah_number: 1.5 }
  ];
  const resolved = Quran.verifyReferences(c, refs);
  assert.equal(resolved.valid.length, 1);
  assert.equal(resolved.valid[0].text, 'الم ذلك الكتاب لا ريب فيه');
  assert.equal(resolved.valid[0].verification, 'exact_substring');
  assert.equal(resolved.rejected.length, 2);

  c.surahs[1].ayahs[0].text = 'نص تم العبث به';
  const tampered = Quran.verifyReferences(c, [refs[0]]);
  assert.equal(tampered.valid.length, 1);
  assert.equal(tampered.valid[0].text, 'نص تم العبث به');
  // The exact-match verifier verifies consistency with the currently loaded corpus,
  // not external authenticity or provenance; provenance remains explicitly unasserted.
});
