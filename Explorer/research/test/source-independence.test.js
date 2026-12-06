'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Audit=require('../source-independence.js');
const long='هذا نص عربي طويل لاختبار تطابق المحتوى بين مصدرين مختلفين، ويجب أن يكشف التطبيع التشكيل والتطويل مع الحفاظ على حقيقة أن النطاقين ليسا بالضرورة مصدرين مستقلين. '.repeat(2);
test('normalizes tracking parameters and groups duplicate URLs',()=>{
 const r=Audit.audit([{sourceUrl:'https://www.example.org/a?utm_source=x&id=1#top',text:'short'},{sourceUrl:'https://example.org/a?id=1&utm_campaign=y',text:'short'}]);
 assert.equal(r.duplicateUrlGroups.length,1);assert.equal(r.assessment,'duplicate-urls-found');
 assert.notEqual(Audit.normalizeUrl({sourceUrl:'https://example.org/a?source=primary'}),Audit.normalizeUrl({sourceUrl:'https://example.org/a?source=secondary'}));
});
test('detects exact long content reused across different hosts without claiming independence',()=>{
 const r=Audit.audit([{sourceUrl:'https://one.example/a',text:long},{sourceUrl:'https://two.example/b',text:long}]);
 assert.equal(r.matchingContentGroups.length,1);assert.equal(r.matchingContentGroups[0].crossHost,true);assert.equal(r.assessment,'matching-content-across-hosts');assert.equal(r.hasReliabilityScore,false);
});
test('groups same-host results separately from duplicate URLs',()=>{
 const r=Audit.audit([{sourceUrl:'https://example.org/a',text:'a'},{sourceUrl:'https://www.example.org/b',text:'b'}]);
 assert.equal(r.sameHostGroups.length,1);assert.equal(r.duplicateUrlGroups.length,0);assert.equal(r.assessment,'single-host-only');
});
test('Arabic diacritics and tatweel normalization reveals identical content',()=>{
 const a='هٰذَا نَصٌّ عَرَبِيٌّ طَوِيلٌ للاختبار وكشف النقل المشترك بين النطاقات المختلفة دون ادعاء الاستقلال. '.repeat(2);
 const b='هذا نص عربي طـويل للاختبار وكشف النقل المشترك بين النطاقات المختلفة دون ادعاء الاستقلال. '.repeat(2);
 const r=Audit.audit([{sourceUrl:'https://a.example/x',text:a},{sourceUrl:'https://b.example/y',text:b}]);
 assert.equal(r.matchingContentGroups.length,1);
});
test('short snippets do not trigger exact-content reuse warnings',()=>{
 const r=Audit.audit([{sourceUrl:'https://a.example/x',text:'same snippet'},{sourceUrl:'https://b.example/y',text:'same snippet'}]);
 assert.equal(r.matchingContentGroups.length,0);assert.equal(r.assessment,'insufficient-content-for-comparison');
});
test('empty input is reported without inventing sources',()=>{
 const r=Audit.audit([]);assert.equal(r.sourceCount,0);assert.equal(r.assessment,'no-sources');
});
