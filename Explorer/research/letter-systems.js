/* Explorer Letter Systems Observatory — reproducible abjad measurements and square audits. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirLetterSystems = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var ALGORITHM = 'letter-systems-v1';
  var ABJAD_NAME = 'Mashriqi abjad order (explicit table; normalized Arabic forms)';
  var VALUES = {'ا':1,'ب':2,'ج':3,'د':4,'ه':5,'و':6,'ز':7,'ح':8,'ط':9,'ي':10,'ك':20,'ل':30,'م':40,'ن':50,'س':60,'ع':70,'ف':80,'ص':90,'ق':100,'ر':200,'ش':300,'ت':400,'ث':500,'خ':600,'ذ':700,'ض':800,'ظ':900,'غ':1000};
  function fold(value) {
    return String(value == null ? '' : value).normalize('NFKC')
      .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
      .replace(/[آأإٱٲٳٵ]/g, 'ا').replace(/[ىیئ]/g, 'ي').replace(/ؤ/g, 'و').replace(/ة/g, 'ه');
  }
  function analyzeWord(value) {
    var source=String(value==null?'':value), normalized=fold(source), letters=[], ignored=[], total=0;
    Array.from(normalized).forEach(function(ch){
      if(Object.prototype.hasOwnProperty.call(VALUES,ch)){letters.push({letter:ch,value:VALUES[ch]});total+=VALUES[ch];}
      else if(/\p{L}/u.test(ch)) ignored.push(ch);
    });
    return {algorithm:ALGORITHM,system:ABJAD_NAME,source:source,normalized:normalized,letters:letters,ignoredLetters:ignored,
      letterCount:letters.length,value:total,digitalRoot:total>0?1+((total-1)%9):0,
      note:'حساب وصفي وفق جدول أبجد المشرقي المعلن وتطبيع الحروف الموثق؛ لا يثبت قيمة دلالية أو علاقة غيبية أو قصدية.'};
  }
  function tokenize(text){return fold(text).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);}
  function findSameValue(corpus,term,options){
    options=options||{};var target=analyzeWord(term),limit=Math.max(1,Math.min(100,Number(options.limit)||20));
    if(!target.letterCount)return {target:target,matches:[],totalDistinctWords:0,note:'لا توجد حروف أبجدية قابلة للحساب.'};
    var words=Object.create(null);
    (corpus&&Array.isArray(corpus.surahs)?corpus.surahs:[]).forEach(function(s){
      (s.ayahs||[]).forEach(function(a){tokenize(a.text).forEach(function(w){
        var e=words[w]||(words[w]={word:w,occurrences:0,ayahs:Object.create(null),surahs:Object.create(null)});
        e.occurrences++;e.ayahs[s.number+':'+a.number]=true;e.surahs[s.number]=true;
      });});
    });
    var matches=Object.keys(words).map(function(k){var e=words[k],v=analyzeWord(k);return {word:k,value:v.value,occurrences:e.occurrences,ayahCount:Object.keys(e.ayahs).length,surahCount:Object.keys(e.surahs).length,sampleRefs:Object.keys(e.ayahs).slice(0,8)};})
      .filter(function(e){return e.value===target.value&&e.word!==target.normalized;})
      .sort(function(a,b){return b.occurrences-a.occurrences||a.word.localeCompare(b.word);});
    return {algorithm:ALGORITHM,system:ABJAD_NAME,target:target,totalDistinctWords:Object.keys(words).length,matchCount:matches.length,matches:matches.slice(0,limit),truncated:matches.length>limit,
      note:'تساوي المجموع العددي لا يعني ترادفاً أو اشتقاقاً أو صلة دلالية. النتائج تتأثر بالتطبيع واختيار جدول القيم.'};
  }
  function auditSquare(input){
    var grid=Array.isArray(input)?input:[],n=grid.length,errors=[];
    if(n<2||n>15)errors.push('يجب أن يكون حجم المربع بين 2 و15.');
    if(!grid.every(function(row){return Array.isArray(row)&&row.length===n;}))errors.push('يجب أن يكون المربع n×n بلا خلايا ناقصة.');
    var values=[];
    if(!errors.length)grid.forEach(function(row){row.forEach(function(cell){var v=Number(cell);if(!Number.isFinite(v))errors.push('كل خلية يجب أن تحتوي رقماً منتهياً.');values.push(v);});});
    if(errors.length)return {ok:false,errors:errors,isMagic:false,size:n};
    var rows=grid.map(function(row){return row.reduce(function(s,x){return s+Number(x);},0);});
    var cols=Array.from({length:n},function(_,c){return grid.reduce(function(s,row){return s+Number(row[c]);},0);});
    var diags=[grid.reduce(function(s,row,i){return s+Number(row[i]);},0),grid.reduce(function(s,row,i){return s+Number(row[n-1-i]);},0)];
    var sums=rows.concat(cols,diags),constant=sums[0],magic=sums.every(function(x){return Math.abs(x-constant)<1e-9;});
    var sorted=values.slice().sort(function(a,b){return a-b;}),normal=sorted.every(function(v,i){return v===i+1;}),expected=n*(n*n+1)/2;
    return {ok:true,size:n,isMagic:magic,magicConstant:magic?constant:null,rowSums:rows,columnSums:cols,diagonalSums:diags,isNormal:normal,
      expectedNormalConstant:expected,normalSquareValid:magic&&normal&&Math.abs(constant-expected)<1e-9,uniqueCellCount:new Set(values).size,
      note:'هذا تدقيق رياضي لتساوي المجاميع؛ لا يثبت أي أثر خارق أو خاصية علاجية أو تنبؤية للمربع.'};
  }
  return {ALGORITHM:ALGORITHM,ABJAD_NAME:ABJAD_NAME,VALUES:VALUES,fold:fold,analyzeWord:analyzeWord,findSameValue:findSameValue,auditSquare:auditSquare};
}));
