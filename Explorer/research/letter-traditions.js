/* Explorer Letter Traditions — Arabic-only Mashriqi and Maghribi Abjad comparison. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirLetterTraditions = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var ARABIC_28 = Array.from('ابتثجحخدذرزسشصضطظعغفقكلمنهوي');
  var MASHRIQI = {'ا':1,'ب':2,'ج':3,'د':4,'ه':5,'و':6,'ز':7,'ح':8,'ط':9,'ي':10,'ك':20,'ل':30,'م':40,'ن':50,'س':60,'ع':70,'ف':80,'ص':90,'ق':100,'ر':200,'ش':300,'ت':400,'ث':500,'خ':600,'ذ':700,'ض':800,'ظ':900,'غ':1000};
  var MAGHRIBI = Object.assign({}, MASHRIQI, {'س':300,'ش':1000,'ص':60,'ض':90,'ظ':800,'غ':900});
  function fold(value) {
    return String(value == null ? '' : value).normalize('NFKC')
      .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
      .replace(/[آأإٱٲٳٵ]/g, 'ا').replace(/[ىئ]/g, 'ي')
      .replace(/ؤ/g, 'و').replace(/ة/g, 'ه');
  }
  function compareWord(value) {
    var source=String(value==null?'':value), normalized=fold(source);
    var chars=Array.from(normalized).filter(function(ch){return ch.toLowerCase() !== ch.toUpperCase();});
    var unrecognized=chars.filter(function(ch){return !Object.prototype.hasOwnProperty.call(MASHRIQI,ch);});
    var recognized=chars.filter(function(ch){return Object.prototype.hasOwnProperty.call(MASHRIQI,ch);});
    function sum(table){return recognized.reduce(function(total,ch){return total+table[ch];},0);}
    var complete=chars.length>0&&unrecognized.length===0;
    return {
      algorithm:'letter-traditions-v1',source:source,normalized:normalized,
      mashriqi:{value:complete?sum(MASHRIQI):null,partialValue:sum(MASHRIQI),complete:complete},
      maghribi:{value:complete?sum(MAGHRIBI):null,partialValue:sum(MAGHRIBI),complete:complete},
      recognizedArabicLetters:recognized,unrecognizedLetters:unrecognized,
      note:complete?'مجموعان وصفيان وفق جدولي أبجد الشرقي والغربي المنشورين؛ اختلاف القيمة تابع لاختلاف الجدول.':
        'لا يعرض مجموعاً نهائياً عند وجود حروف خارج الأبجدية العربية ذات القيم المحددة؛ partialValue مجموع الحروف العربية المعروفة فقط.'
    };
  }
  function compareTables() {
    return ARABIC_28.map(function(letter){
      return {letter:letter,mashriqi:MASHRIQI[letter],maghribi:MAGHRIBI[letter],changed:MASHRIQI[letter]!==MAGHRIBI[letter]};
    });
  }
  return {
    ALGORITHM:'letter-traditions-v1',
    SOURCES:{
      abjad:'George, Alain (2009), Calligraphy, Colour and Light in the Blue Qur’an, Journal of Qur’anic Studies 11(1), pp. 75–125, DOI:10.3366/E146535910900059X.'
    },
    ARABIC_28:ARABIC_28.slice(),
    MASHRIQI:Object.assign({},MASHRIQI),MAGHRIBI:Object.assign({},MAGHRIBI),
    fold:fold,compareWord:compareWord,compareTables:compareTables
  };
}));
