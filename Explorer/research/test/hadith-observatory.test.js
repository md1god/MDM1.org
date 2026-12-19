'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../hadith-observatory.js');
const L = require('../letter-systems.js');

const fixture = {
  collection: { id: 'sample', name_ar: 'مصنّف تجريبي', name_en: 'Sample', scraped_at: '2026-02-05T00:00:00Z' },
  books: [{ book_number: 1, name_ar: 'كتاب الاختبار', hadiths: [
    { hadith_number: '1', reference: 'Sample 1', matn_ar: 'إنما الأعمال بالنيات', text_ar: 'حدثنا راوٍ: إنما الأعمال بالنيات', isnad_ar: 'حدثنا راوٍ', narrator: 'عمر', source_grade: 'sahih', grade_ar: 'صحيح (مصدر تجريبي)', url_source: 'https://sunnah.com/sample:1' },
    { hadith_number: '2', reference: 'Sample 2', matn_ar: 'محمد رسول الله', text_ar: 'محمد رسول الله', source_grade: null }
  ] }]
};

test('imports collection metadata, matn, isnad, references, and explicit grades', () => {
  const parsed = H.parseCollection(fixture);
  assert.equal(parsed.importedCount, 2);
  assert.equal(parsed.records[0].matnAr, 'إنما الأعمال بالنيات');
  assert.equal(parsed.records[0].isnadAr, 'حدثنا راوٍ');
  assert.equal(parsed.records[0].sourceGrade, 'sahih');
  assert.equal(parsed.records[1].sourceGrade, '');
});

test('flat collection JSON is supported and missing Arabic text is skipped', () => {
  const parsed = H.parseCollection({ collection: { id: 'flat', name_ar: 'مجموعة' }, hadiths: [{ hadith_number: '1', text_ar: 'نص عربي' }, { hadith_number: '2', text_en: 'English only' }] });
  assert.equal(parsed.importedCount, 1);
  assert.equal(parsed.records[0].matnAr, '');
  assert.equal(parsed.records[0].textAr, 'نص عربي');
  assert.equal(parsed.skippedCount, 1);
});

test('search normalizes Arabic forms and preserves the source record', () => {
  const corpus = H.combineCollections([H.parseCollection(fixture)]);
  const result = H.search(corpus, 'إنما الأعمال');
  assert.equal(result.totalMatches, 1);
  assert.equal(result.matches[0].reference, 'Sample 1');
  assert.equal(result.matches[0].urlSource, 'https://sunnah.com/sample:1');
});

test('grade counts do not infer a grade when source grade is absent', () => {
  const stats = H.summarize(H.combineCollections([H.parseCollection(fixture)]));
  assert.equal(stats.explicitSourceGrades.sahih, 1);
  assert.equal(stats.explicitSourceGrades.ungraded, 1);
  assert.equal(stats.ungradedCount, 1);
});

test('abjad collision search returns numeric matches without semantic claims', () => {
  const corpus = H.combineCollections([H.parseCollection(fixture)]);
  const result = H.findAbjadMatches(corpus, 'محمد', L);
  assert.equal(result.target.value, 92);
  assert.ok(result.matches.every(x => x.value === 92));
  assert.match(result.note, /لا يثبت/);
});

test('invalid collection input is rejected', () => {
  assert.throws(() => H.parseCollection({ books: [] }), /collection/);
});
