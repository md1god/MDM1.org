/* Optional, user-configured external research sources. No hidden crawling or fabricated citations. */
(function(root,factory){var api=factory(root);if(typeof module==='object'&&module.exports)module.exports=api;else root.MufassirResearchSources=api;}(typeof self!=='undefined'?self:this,function(root){
'use strict';
function clean(x,n){return String(x==null?'':x).trim().slice(0,n||3000);}
function redact(x){var util=root.MufassirUtil||(typeof require==='function'?require('./util.js'):null);return util&&util.redactSecrets?util.redactSecrets(String(x==null?'':x)).text:String(x==null?'':x);}
function safeUrl(raw,allowed){var u=new URL(raw);if(u.protocol!=='https:'||allowed.indexOf(u.hostname)<0)throw new Error('مصدر خارجي غير مسموح أو ليس HTTPS');return u;}
function hash(s){var h=2166136261;for(var i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(16);}
function textField(o,keys){for(var i=0;i<keys.length;i++)if(o&&typeof o[keys[i]]==='string'&&o[keys[i]].trim())return o[keys[i]].trim();return '';}
function sourceUrl(raw){try{var u=new URL(String(raw||''));if(u.protocol!=='https:'||u.username||u.password)return '';return u.href;}catch(e){return '';}}
function sourceDomain(raw){try{return new URL(raw).hostname.toLowerCase();}catch(e){return '';}}
function create(options){
 options=options||{};var secrets=options.secrets,fetcher=options.fetch||((typeof fetch==='function')?fetch:null),relay=options.relay||root.ExplorerRelay;
 function relayEnabled(){return !!(relay&&typeof relay.enabled==='function'&&relay.enabled());}
 async function secret(name){if(!secrets||!secrets.getSecret)throw new Error('خزنة المفاتيح غير متاحة');return secrets.getSecret(name);}
 async function request(url,init){if(!fetcher)throw new Error('fetch غير متاح');var res=await fetcher(url,init);var body=await res.text();var data;try{data=JSON.parse(body);}catch(e){data=null;}if(!res.ok)throw new Error('HTTP '+res.status+': '+clean(body,500));if(!data)throw new Error('استجابة المصدر ليست JSON صالحاً');return data;}
 async function searchWeb(query,opts){
  opts=opts||{};var q=redact(clean(query,400));var body={query:q,search_depth:opts.depth||'advanced',max_results:Math.max(1,Math.min(10,opts.maxResults||6)),include_answer:false,include_raw_content:true};
  var data;if(relayEnabled())data=await relay.call('search_web',{query:q,maxResults:body.max_results,depth:body.search_depth,consent:true});else{var key=await secret('researchSource:tavily');if(!key)throw new Error('مفتاح Tavily غير مضبوط في الإعدادات.');data=await request('https://api.tavily.com/search',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},body:JSON.stringify(body)});}
  var results=Array.isArray(data.results)?data.results:[];
  return results.map(function(x,i){var url=sourceUrl(x.url);if(!url)return null;return {id:'web:'+hash(url),chunkId:'web:'+hash(url),
    kind:'web-source',sourceType:'web',file:clean(x.title,300)||'Web result',title:clean(x.title,300),url:url,
    snippet:clean(x.content,1800),text:clean(x.raw_content||x.content,6000),score:Number(x.score)||0,domain:sourceDomain(url),
    published:x.published_date||null,retrievedAt:new Date().toISOString(),verified:false,sourceStatus:'retrieved-not-verified'};}).filter(Boolean);
 }
 async function searchDorar(query,opts){
  opts=opts||{};var q=redact(clean(query,200));var data;if(relayEnabled())data=await relay.call('search_dorar',{query:q,limit:Math.max(1,Math.min(10,opts.limit||8)),consent:true});else{var token=await secret('researchSource:dorar');if(!token)throw new Error('رمز الوصول إلى API الدرر غير مضبوط. اطلب الوصول الرسمي أولاً.');var url='https://dorar.net/api/v1/hadith/search?q='+encodeURIComponent(q)+'&limit='+Math.max(1,Math.min(10,opts.limit||8));data=await request(url,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'}});}
  var hits=Array.isArray(data.data)?data.data:(Array.isArray(data.results)?data.results:[]);
  return hits.map(function(x,i){
    var body=textField(x,['hadith','text','hadith_text','matn','body','ar_text']);
    var rawi=textField(x,['rawi','narrator','narrator_name']);var muhaddith=textField(x,['muhaddith','scholar','grader']);
    var source=textField(x,['source','book','collection']);var grade=textField(x,['grade','hukm','grading','summary']);
    var urlValue=sourceUrl(textField(x,['url','link','hadith_url']));
    var takhrij=textField(x,['takhrij','references','sources']);
    var pageOrNumber=textField(x,['page_or_number','number','page']);
    return {id:'dorar:'+hash(JSON.stringify(x)),chunkId:'dorar:'+hash(JSON.stringify(x)),kind:'hadith-record',sourceType:'hadith',
      file:'الدرر السنية — الموسوعة الحديثية',title:source||'نتيجة حديث من الدرر',url:urlValue,
      snippet:clean(body||JSON.stringify(x),1800),text:clean([body,rawi?'الراوي: '+rawi:'',muhaddith?'المحدّث: '+muhaddith:'',source?'المصدر: '+source:'',pageOrNumber?'رقم/صفحة: '+pageOrNumber:'',grade?'الحكم المنقول: '+grade:'',takhrij?'التخريج: '+takhrij:''].filter(Boolean).join('\\n'),6000),raw:x,
      narrator:rawi,grader:muhaddith,grade:grade,takhrij:takhrij,pageOrNumber:pageOrNumber,domain:sourceDomain(urlValue),retrievedAt:new Date().toISOString(),degree:typeof x.degree==='number'?x.degree:null,hadithId:clean(x.id,100),includes:Array.isArray(x.includes)?x.includes.slice(0,10):[],services:x.services||null,verified:false,sourceStatus:'api-result-requires-source-level-review'};
  });
 }
 async function fetchSunnahReference(reference){
  var match=String(reference||'').trim().match(/^([a-z0-9-]+):([0-9]+)$/i);if(!match)throw new Error('صيغة المرجع يجب أن تكون collection:number مثل bukhari:1');
  var data;if(relayEnabled())data=await relay.call('fetch_sunnah',{reference:match[1]+':'+match[2],consent:true});else{var key=await secret('researchSource:sunnah');if(!key)throw new Error('مفتاح Sunnah.com API غير مضبوط.');var url='https://api.sunnah.com/v1/hadiths/refs?refs='+encodeURIComponent(match[1]+':'+match[2]);data=await request(url,{method:'GET',headers:{'X-API-Key':key,Accept:'application/json'}});}
  var rows=Array.isArray(data.data)?data.data:[];
  return rows.map(function(x){var lang=Array.isArray(x.hadith)?x.hadith.filter(function(h){return h.lang==='ar';})[0]||x.hadith[0]:null;
    return {id:'sunnah:'+clean(lang&&lang.urn||x.hadithNumber,80),chunkId:'sunnah:'+clean(lang&&lang.urn||x.hadithNumber,80),
      kind:'hadith-record',sourceType:'hadith',file:'Sunnah.com',title:clean(x.collection,180)+' · '+clean(x.hadithNumber,60),
      url:'https://sunnah.com/'+encodeURIComponent(match[1])+'/'+encodeURIComponent(match[2]),domain:'sunnah.com',retrievedAt:new Date().toISOString(),
      snippet:clean(lang&&lang.body,1800),text:clean(lang&&lang.body,6000),
      grades:lang&&Array.isArray(lang.grades)?lang.grades:[],verified:false,sourceStatus:'api-record-retrieved-grade-needs-context-review'};
  });
 }

 async function testConnection(name){
  var started=Date.now();
  try{
   if(relayEnabled()){
    var remote=await relay.call('test_source',{source:name});
    if(!remote||remote.ok!==true)throw new Error(remote&&remote.error||'اختبار المصدر عبر الوسيط لم ينجح.');
    return {source:name,ok:true,latencyMs:Number(remote.latencyMs)||Date.now()-started,resultCount:Number(remote.resultCount)||0,endpoint:'Supabase Edge Relay'};
   }

   var data,endpoint;
   if(name==='tavily'){
    var key=await secret('researchSource:tavily');if(!key)throw new Error('مفتاح Tavily غير محفوظ في الخزنة.');
    endpoint='https://api.tavily.com/search';
    data=await request(endpoint,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},body:JSON.stringify({query:'Explorer API connectivity check',search_depth:'basic',max_results:1,include_answer:false,include_raw_content:false})});
    if(!data||!Array.isArray(data.results))throw new Error('استجابة Tavily لا تطابق مخطط Search API المتوقع.');
    return {source:name,ok:true,latencyMs:Date.now()-started,resultCount:data.results.length,endpoint:endpoint};
   }
   if(name==='dorar'){
    var token=await secret('researchSource:dorar');if(!token)throw new Error('رمز API الدرر غير محفوظ. يلزم قبول طلب الوصول من الدرر السنية.');
    endpoint='https://dorar.net/api/v1/hadith/search?q='+encodeURIComponent('الله')+'&limit=1';
    data=await request(endpoint,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'}});
    if(!data||(!Array.isArray(data.data)&&!Array.isArray(data.results)))throw new Error('استجابة الدرر لا تطابق مخطط الموسوعة الحديثية.');
    return {source:name,ok:true,latencyMs:Date.now()-started,resultCount:(data.data||data.results).length,endpoint:'https://dorar.net/api/v1/hadith/search'};
   }
   if(name==='sunnah'){
    var apiKey=await secret('researchSource:sunnah');if(!apiKey)throw new Error('مفتاح Sunnah.com غير محفوظ. يلزم طلب مفتاح API من Sunnah.com.');
    endpoint='https://api.sunnah.com/v1/collections?limit=1';
    data=await request(endpoint,{method:'GET',headers:{'X-API-Key':apiKey,Accept:'application/json'}});
    if(!data||!Array.isArray(data.data))throw new Error('استجابة Sunnah.com لا تطابق مخطط Collections API.');
    return {source:name,ok:true,latencyMs:Date.now()-started,resultCount:data.data.length,endpoint:endpoint};
   }
   throw new Error('اسم مصدر غير معروف.');
  }catch(e){
   var message=redact(clean(e&&e.message||e,500)).replace(/Bearer\s+[^\s]+/gi,'Bearer [محجوب]').replace(/tvly-[A-Za-z0-9_-]+/g,'[مفتاح محجوب]');
   var hint=/EXPLORER_ALLOWED_EMAILS|قائمة السماح/.test(message)?'أضف بريد حساب Google الظاهر في فحص البوابة إلى سر EXPLORER_ALLOWED_EMAILS.':/Failed to fetch|NetworkError|CORS|Load failed/i.test(message)?(relayEnabled()?'تعذر الوصول إلى بوابة Explorer الخادمية؛ تحقق من جلسة Google ورابط Edge Function وCSP.':'تعذر على المتصفح الوصول إلى الواجهة؛ قد يكون السبب CORS أو CSP أو DNS أو انقطاع الشبكة، وليس بالضرورة مفتاحاً خاطئاً.'):/HTTP 401|HTTP 403/i.test(message)?'رفض المزود المصادقة أو صلاحية الحساب؛ راجع المفتاح أو موافقة الوصول.':/HTTP 429/i.test(message)?'تم تجاوز حد الطلبات أو الرصيد؛ راجع الحصة والفوترة.':/HTTP 5[0-9]{2}/i.test(message)?'عطل مؤقت لدى المزود؛ أعد الاختبار لاحقاً.':null;
   return {source:name,ok:false,latencyMs:Date.now()-started,error:message,hint:hint};
  }
 }
 async function testAllConnections(names){
  var requested=Array.isArray(names)&&names.length?names:['tavily','dorar','sunnah'];
  var uniqueNames=requested.filter(function(x,i,a){return ['tavily','dorar','sunnah'].indexOf(x)>=0&&a.indexOf(x)===i;});
  var results=await Promise.all(uniqueNames.map(testConnection));
  return {ok:results.length>0&&results.every(function(x){return x.ok;}),results:results};
 }
 async function searchHadith(query,opts){
  opts=opts||{};var results=[],warnings=[];
  if(opts.useDorar!==false){try{results=results.concat(await searchDorar(query,opts));}catch(e){warnings.push('الدرر السنية: '+clean(e.message,350));}}else{warnings.push('موصل الدرر السنية غير مفعّل؛ تم تجاوز البحث النصي.');}
  var refs=String(query||'').match(/\b(?:bukhari|muslim|abudawud|tirmidhi|nasai|ibnmajah):[0-9]+\b/ig)||[];
  if(refs.length&&opts.useSunnah===false)warnings.push('موصل Sunnah.com غير مفعّل؛ لم يُسترجع المرجع المحدد.');
  if(opts.useSunnah!==false){for(var i=0;i<refs.length;i++){try{results=results.concat(await fetchSunnahReference(refs[i]));}catch(e){warnings.push('Sunnah.com: '+clean(e.message,350));}}}
  return {evidence:results,warnings:warnings};
 }
 return {searchWeb:searchWeb,searchDorar:searchDorar,fetchSunnahReference:fetchSunnahReference,searchHadith:searchHadith,testConnection:testConnection,testAllConnections:testAllConnections};
}
return {create:create};
}));
