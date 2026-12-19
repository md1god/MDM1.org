'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const L=require('../letter-systems.js');
const corpus={surahs:[{number:1,ayahs:[{number:1,text:'محمد احمد اب ج'},{number:2,text:'ب د و ح'}]},{number:2,ayahs:[{number:1,text:'احمد محمد'}]}]};
test('Mashriqi abjad table gives the documented value for Muhammad',()=>{const r=L.analyzeWord('مُحَمَّد');assert.equal(r.value,92);assert.equal(r.digitalRoot,2);assert.equal(r.letterCount,4);assert.equal(r.system,L.ABJAD_NAME);assert.match(r.note,/لا يثبت/);});
test('normalization is explicit and auditable',()=>{assert.equal(L.analyzeWord('إِبْرَاهِيم').value,L.analyzeWord('ابراهيم').value);assert.equal(L.analyzeWord('رحمة').value,L.analyzeWord('رحمه').value);assert.equal(L.analyzeWord('abc').letterCount,0);});
test('same-value corpus search returns exact numeric collisions and references',()=>{const r=L.findSameValue(corpus,'اب',{limit:10});assert.equal(r.target.value,3);assert.ok(r.matches.every(x=>x.value===3));assert.ok(r.matches.some(x=>x.word==='ج'));assert.match(r.note,/لا يعني/);});
test('3x3 magic square audit checks rows columns and diagonals',()=>{const r=L.auditSquare([[8,1,6],[3,5,7],[4,9,2]]);assert.equal(r.ok,true);assert.equal(r.isMagic,true);assert.equal(r.magicConstant,15);assert.equal(r.isNormal,true);assert.equal(r.normalSquareValid,true);assert.deepEqual(r.rowSums,[15,15,15]);});
test('square audit rejects malformed and non-magic grids',()=>{assert.equal(L.auditSquare([[1,2],[3]]).ok,false);const r=L.auditSquare([[1,2],[3,5]]);assert.equal(r.isMagic,false);assert.equal(r.normalSquareValid,false);});

test('permutation null audit is deterministic and reports both collision statistics',()=>{const a=L.permutationAudit(corpus,'اب',{runs:100,seed:42});const b=L.permutationAudit(corpus,'اب',{runs:100,seed:42});assert.deepEqual(a,b);assert.equal(a.ok,true);assert.equal(a.runs,100);assert.equal(a.seed,42);assert.equal(a.observedMatches,L.findSameValue(corpus,'اب',{limit:100}).matchCount);assert.ok(a.distinctWordTypes.empiricalP>0&&a.distinctWordTypes.empiricalP<=1);assert.ok(a.weightedOccurrences.empiricalP>0&&a.weightedOccurrences.empiricalP<=1);assert.ok(a.distinctWordTypes.holmAdjustedP>=a.distinctWordTypes.empiricalP);assert.ok(a.weightedOccurrences.holmAdjustedP>=a.weightedOccurrences.empiricalP);assert.equal(a.pValueResolution,0.009901);assert.match(a.note,/ليست احتمال صحة معنى/);});
test('permutation null audit clamps run count and rejects empty terms',()=>{assert.equal(L.permutationAudit(corpus,'!!!',{runs:10}).ok,false);assert.equal(L.permutationAudit(corpus,'اب',{runs:99999}).runs,5000);});

const T=require('../letter-traditions.js');
test('Mashriqi and Maghribi tables differ only on the six documented Arabic letters',()=>{
 const changed=T.compareTables().filter(x=>x.changed);
 assert.deepEqual(changed.map(x=>[x.letter,x.mashriqi,x.maghribi]),[
  ['س',60,300],['ش',300,1000],['ص',90,60],['ض',800,90],['ظ',900,800],['غ',1000,900]
 ]);
 assert.equal(T.compareTables().length,28);
 assert.deepEqual(T.ARABIC_28,T.compareTables().map(x=>x.letter));
});
test('Arabic words are calculated independently under both Abjad variants',()=>{
 const r=T.compareWord('مُحَمَّد');
 assert.equal(r.mashriqi.value,92);
 assert.equal(r.maghribi.value,92);
 assert.equal(r.mashriqi.complete,true);
});
test('letters outside the 28-letter Arabic alphabet never receive a complete total',()=>{
 const r=T.compareWord('محمدabc');
 assert.equal(r.mashriqi.value,null);
 assert.equal(r.maghribi.value,null);
 assert.deepEqual(r.unrecognizedLetters,['a','b','c']);
 assert.equal(r.mashriqi.partialValue,92);
});
test('normalization supports Arabic orthographic variants without non-Arabic letter folding',()=>{
 assert.equal(T.compareWord('إبراهيم').mashriqi.value,T.compareWord('ابراهيم').mashriqi.value);
 assert.equal(T.compareWord('رحمة').mashriqi.value,T.compareWord('رحمه').mashriqi.value);
 assert.deepEqual(T.compareWord('abc').unrecognizedLetters,['a','b','c']);
});
