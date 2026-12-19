'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const L=require('../letter-systems.js');
const corpus={surahs:[{number:1,ayahs:[{number:1,text:'محمد احمد'},{number:2,text:'ب د و ح'}]},{number:2,ayahs:[{number:1,text:'احمد محمد'}]}]};
test('Mashriqi abjad gives Muhammad 92',{},{});
test('Mashriqi abjad table gives the documented value for Muhammad',()=>{const r=L.analyzeWord('مُحَمَّد');assert.equal(r.value,92);assert.equal(r.digitalRoot,2);assert.equal(r.letterCount,4);assert.equal(r.system,L.ABJAD_NAME);assert.match(r.note,/لا يثبت/);});
test('normalization is explicit and auditable',()=>{assert.equal(L.analyzeWord('إِبْرَاهِيم').value,L.analyzeWord('ابراهيم').value);assert.equal(L.analyzeWord('رحمة').value,L.analyzeWord('رحمه').value);assert.equal(L.analyzeWord('abc').letterCount,0);});
test('same-value corpus search returns exact numeric collisions and references',()=>{const r=L.findSameValue(corpus,'محمد',{limit:10});assert.equal(r.target.value,92);assert.ok(r.matches.every(x=>x.value===92));assert.ok(r.matches.some(x=>x.word==='احمد'));assert.equal(r.matches.find(x=>x.word==='احمد').surahCount,2);assert.match(r.note,/لا يعني/);});
test('3x3 magic square audit checks rows columns and diagonals',()=>{const r=L.auditSquare([[8,1,6],[3,5,7],[4,9,2]]);assert.equal(r.ok,true);assert.equal(r.isMagic,true);assert.equal(r.magicConstant,15);assert.equal(r.isNormal,true);assert.equal(r.normalSquareValid,true);assert.deepEqual(r.rowSums,[15,15,15]);});
test('square audit rejects malformed and non-magic grids',()=>{assert.equal(L.auditSquare([[1,2],[3]]).ok,false);const r=L.auditSquare([[1,2],[3,5]]);assert.equal(r.isMagic,false);assert.equal(r.normalSquareValid,false);});
