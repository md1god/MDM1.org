/* Local provenance audit: detects duplication and content reuse; never assigns source reliability. */
(function(root,factory){var api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MufassirSourceIndependence=api;}(typeof self!=='undefined'?self:this,function(){
 'use strict';
 function textOf(s){return String(s&&(s.text||s.snippet||s.excerpt||s.content||s.rawContent||s.title)||'');}
 function hostOf(s){try{var u=new URL(String(s&&(s.sourceUrl||s.url)||''));return u.protocol==='https:'?u.hostname.toLowerCase().replace(/^www\./,''):'';}catch(e){return '';}}
 function normalizeUrl(s){try{var u=new URL(String(s&&(s.sourceUrl||s.url)||''));if(u.protocol!=='https:')return null;u.hash='';Array.from(u.searchParams.keys()).forEach(function(k){if(/^(utm_.+|fbclid|gclid|mc_cid|mc_eid|ref_src|source)$/i.test(k))u.searchParams.delete(k);});u.searchParams.sort();var path=u.pathname.replace(/\/+$/,'')||'/';return u.hostname.toLowerCase().replace(/^www\./,'')+path+(u.search||'');}catch(e){return null;}}
 function normalizeText(value){return String(value||'').normalize('NFKC').toLowerCase().replace(/[\u0640\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g,'').replace(/[\u200B-\u200F\u202A-\u202E]/g,'').replace(/[.,;:!?،؛؟"'“”‘’()\[\]{}<>…\-—_]/g,' ').replace(/\s+/g,' ').trim();}
 function groupsBy(items,keyFn,minSize){var map=new Map();items.forEach(function(item,index){var key=keyFn(item,index);if(!key)return;if(!map.has(key))map.set(key,[]);map.get(key).push(index);});return Array.from(map.entries()).filter(function(x){return x[1].length>=(minSize||2);}).map(function(x){return {key:x[0],sourceIndices:x[1]};});}
 function audit(sources){
  sources=Array.isArray(sources)?sources:[];
  var rows=sources.map(function(s,i){return {index:i,host:hostOf(s),url:normalizeUrl(s),text:normalizeText(textOf(s)),rawUrl:String(s&&(s.sourceUrl||s.url)||'')};});
  var uniqueHosts=Array.from(new Set(rows.map(function(x){return x.host;}).filter(Boolean))).sort();
  var duplicateUrlGroups=groupsBy(rows,function(x){return x.url;},2).map(function(g){return {normalizedUrl:g.key,sourceIndices:g.sourceIndices,hosts:Array.from(new Set(g.sourceIndices.map(function(i){return rows[i].host;}).filter(Boolean))).sort()};});
  var sameHostGroups=groupsBy(rows,function(x){return x.host;},2).map(function(g){return {host:g.key,sourceIndices:g.sourceIndices};});
  var matchingContentGroups=groupsBy(rows,function(x){return x.text.length>=100?x.text:null;},2).map(function(g){var hosts=Array.from(new Set(g.sourceIndices.map(function(i){return rows[i].host;}).filter(Boolean))).sort();return {sourceIndices:g.sourceIndices,hosts:hosts,crossHost:hosts.length>1,normalizedLength:g.key.length};}).filter(function(g){return g.crossHost;});
  var usableText=rows.filter(function(x){return x.text.length>=100;}).length;
  var assessment=!rows.length?'no-sources':duplicateUrlGroups.length?'duplicate-urls-found':matchingContentGroups.length?'matching-content-across-hosts':uniqueHosts.length<=1?'single-host-only':usableText<2?'insufficient-content-for-comparison':'domain-diversity-only';
  var warnings=[];
  if(duplicateUrlGroups.length)warnings.push('توجد روابط مكررة بعد إزالة معاملات التتبع؛ لا تُحتسب كأدلة منفصلة.');
  if(sameHostGroups.length)warnings.push('توجد عدة نتائج من النطاق نفسه؛ تعدد الصفحات لا يثبت استقلال المصدر.');
  if(matchingContentGroups.length)warnings.push('عُثر على نص متطابق عبر نطاقات مختلفة؛ قد يكون إعادة نشر أو نقلاً مشتركاً، ولا يثبت استقلال الأصل.');
  if(uniqueHosts.length>1)warnings.push('تعدد النطاقات وحده لا يثبت استقلال الملكية أو المصدر الأولي.');
  if(rows.length&&usableText<2)warnings.push('المحتوى النصي المتاح قصير أو غير كافٍ لمقارنة إعادة النشر بدقة.');
  warnings.push('هذا فحص بنيوي للمصدر والرابط والنص فقط؛ لم يُتحقق آلياً من الملكية أو سلسلة الاقتباس أو موثوقية الناشر.');
  return {sourceCount:rows.length,uniqueHostCount:uniqueHosts.length,uniqueHosts:uniqueHosts,duplicateUrlGroups:duplicateUrlGroups,sameHostGroups:sameHostGroups,matchingContentGroups:matchingContentGroups,assessment:assessment,warnings:warnings,hasReliabilityScore:false};
 }
 return {audit:audit,normalizeUrl:normalizeUrl,normalizeText:normalizeText};
}));
