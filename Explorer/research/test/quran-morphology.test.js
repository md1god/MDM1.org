'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../quran-morphology.js');
const header = 'surah_index,verse_index,word_index,tanzil_imlaay,tanzil_uthmani,lex,stemgloss,pos,root,stem,prc0';
const csv = header + '\n' +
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
  assert.equal(result.wordCoverage,40);
  assert.equal(result.matched[0].script,'imlaay');
  assert.deepEqual(result.matched[0].scripts,['imlaay','uthmani']);
  assert.equal(result.scriptCoverage.imlaay.matchedAyahs,1);
  assert.equal(result.scriptCoverage.uthmani.matchedAyahs,1);
  assert.equal(result.scriptCoverage.both.matchedAyahs,1);
  assert.equal(result.matched[0].words[0].root,'س.م.ي');
  assert.equal(result.matched[0].words[0].sourceRow,2);
  assert.equal(result.matched[0].words[1].pos,'noun_prop');
  assert.equal(result.mismatchSamples.length,1);
  assert.equal(result.mismatchReasons.missing_dataset_verse,1);
  assert.match(result.note,/لا تُخمّن/);
});

test('coverage audit classifies missing verses, duplicate and gapped indices, token mismatches and orphan rows', () => {
  const rows = [
    '1,1,1,الف,الف,الف,gloss,noun,root,stem,0',
    '1,1,1,باء,باء,باء,gloss,noun,root,stem,0',
    '1,2,1,جيم,جيم,جيم,gloss,noun,root,stem,0',
    '1,2,3,دال,دال,دال,gloss,noun,root,stem,0',
    '1,3,1,مختلف,مختلف,مختلف,gloss,noun,root,stem,0',
    '9,1,1,خارج,خارج,خارج,gloss,noun,root,stem,0',
    'x,1,1,باطل,باطل,باطل,gloss,noun,root,stem,0'
  ];
  const source = header + '\n' + rows.join('\n');
  const corpus = {surahs:[
    {number:1,name:'سورة',ayahs:[
      {number:1,text:'الف باء'}, {number:2,text:'جيم دال'},
      {number:3,text:'هاء واو'}, {number:4,text:'ياء نون'}
    ]},
    {number:2,name:'أخرى',ayahs:[{number:1,text:'لام ميم'}]}
  ]};
  const result = M.align(corpus,source);
  assert.equal(result.stats.datasetRows,7);
  assert.equal(result.stats.validDatasetRows,6);
  assert.equal(result.stats.invalidCoordinateRows,1);
  assert.equal(result.stats.orphanDatasetRows,1);
  assert.equal(result.stats.duplicateWordRows,1);
  assert.equal(result.stats.corpusAyahs,5);
  assert.equal(result.stats.unmatchedAyahs,5);
  assert.equal(result.mismatchReasons.duplicate_word_index,1);
  assert.equal(result.mismatchReasons.non_contiguous_word_index,1);
  assert.equal(result.mismatchReasons.token_sequence_mismatch,1);
  assert.equal(result.mismatchReasons.missing_dataset_verse,2);
  assert.equal(result.surahCoverage.length,2);
  assert.equal(result.surahCoverage[0].coverage,0);
});

test('unsupported script characters are not folded into Arabic letters', () => {
  const arabicYa = String.fromCodePoint(0x064A);
  const otherYa = String.fromCodePoint(0x06CC);
  const sourceCsv = csv.replace('بسم,بسم', 'ف' + otherYa + ',ف' + otherYa);
  const corpus = { surahs:[{number:1,ayahs:[{number:1,text:'ف' + arabicYa + ' اللَّهِ'}]}] };
  const result = M.align(corpus, sourceCsv);
  assert.equal(result.stats.matchedAyahs,0);
  assert.equal(result.stats.unmatchedAyahs,1);
  assert.equal(result.mismatchReasons.token_sequence_mismatch,1);
});

test('invalid corpus and incomplete CSV fail explicitly', () => {
  assert.throws(() => M.align(null,csv), /استورد/);
  assert.throws(() => M.align({surahs:[]},'surah_index,verse_index\n1,1'), /أعمدة/);
});


test('script comparison counts each independently and preserves both-script matches', () => {
  const corpus = { surahs:[{number:1,ayahs:[{number:1,text:'بسمة'}]}] };
  const source = header + '\n' +
    '1,1,1,بسم,بسمة,بسمة,gloss,noun,root,stem,0\n';
  const result = M.align(corpus, source);
  assert.equal(result.stats.matchedAyahs,1);
  assert.equal(result.scriptCoverage.imlaay.matchedAyahs,0);
  assert.equal(result.scriptCoverage.uthmani.matchedAyahs,1);
  assert.deepEqual(result.matched[0].scripts,['uthmani']);
});

test('matched-word filters search normalized word, root, lex, POS and script fields with paging', () => {
  const corpus = { surahs:[{number:1,ayahs:[{number:1,text:'بِسْمِ اللَّهِ'}]}] };
  const result = M.align(corpus,csv);
  const filtered = M.filterMatchedWords(result.matched, { word:'الله', root:'أ.ل.ه', pos:'noun_prop', script:'uthmani' });
  assert.equal(filtered.total,1);
  assert.equal(filtered.rows[0].text,'الله');
  assert.equal(filtered.rows[0].wordIndex,2);
  assert.equal(filtered.rows[0].sourceRow,3);
  const page = M.filterMatchedWords(result.matched, {}, { limit:1, offset:1 });
  assert.equal(page.total,2);
  assert.equal(page.rows.length,1);
  assert.equal(page.offset,1);
  assert.equal(page.truncated,false);
});
