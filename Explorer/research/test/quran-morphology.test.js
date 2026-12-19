'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../quran-morphology.js');
const csv = 'surah_index,verse_index,word_index,tanzil_imlaay,tanzil_uthmani,lex,stemgloss,pos,root,stem,prc0\n' +
  '1,1,1,بسم,بسم,"اسم,معرف",in/by_the_name_of,noun,س.م.ي,بِسْمِ,0\n' +
  '1,1,2,الله,الله,اللّٰه,Allah,noun_prop,أ.ل.ه,اللَّهِ,0\n';
test('CSV parser supports quoted commas, escaped quotes and CRLF', () => {
  const rows = M.parseCSV('surah_index,verse_index,word_index,tanzil_imlaay,tanzil_uthmani,lex,stemgloss,pos,root,stem\r\n1,1,1,بسم,بسم,"اسم,معرف","""quoted""" ,noun,س.م.ي,بسم\r\n');
  assert.equal(rows[0].lex, 'اسم,معرف');
  assert.equal(rows[0].stemgloss, '"quoted" ');
  assert.throws(() => M.parseCSV('a,b\n1,2'), /أعمدة/);
});
test('alignment accepts only exact complete verse token sequences and preserves source fields', () => {
  const corpus = { surahs:[{number:1,ayahs:[{number:1,text:'بِسْمِ اللَّهِ'},{number:2,text:'كلمة غير موجودة'}]}] };
  const result = M.align(corpus,csv);
  assert.equal(result.stats.matchedAyahs,1);
  assert.equal(result.stats.matchedWords,2);
  assert.equal(result.coverage,50);
  assert.equal(result.matched[0].script,'imlaay');
  assert.equal(result.matched[0].words[0].root,'س.م.ي');
  assert.equal(result.matched[0].words[1].pos,'noun_prop');
  assert.equal(result.mismatches.length,0);
  assert.match(result.note,/لا تُخمّن/);
});
test('invalid corpus and incomplete CSV fail explicitly', () => {
  assert.throws(() => M.align(null,csv), /استورد/);
  assert.throws(() => M.align({surahs:[]},'surah_index,verse_index\n1,1'), /أعمدة/);
});

test('alignment does not fold unsupported script characters into Arabic letters', () => {
  const arabicYa = String.fromCodePoint(0x064A);
  const otherYa = String.fromCodePoint(0x06CC);
  const sourceCsv = csv.replace('بسم,بسم', 'ف' + otherYa + ',ف' + otherYa);
  const corpus = { surahs:[{number:1,ayahs:[{number:1,text:'ف' + arabicYa + ' اللَّهِ'}]}] };
  const result = M.align(corpus, sourceCsv);
  assert.equal(result.stats.matchedAyahs, 0);
  assert.equal(result.stats.unmatchedAyahs, 1);
  assert.equal(result.mismatches.length, 1);
});
