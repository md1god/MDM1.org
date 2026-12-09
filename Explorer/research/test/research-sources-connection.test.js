'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Sources=require('../research-sources.js');

function create(name,key,fetch){
 const names={tavily:'researchSource:tavily',dorar:'researchSource:dorar',sunnah:'researchSource:sunnah'};
 return Sources.create({fetch,secrets:{getSecret:async k=>k===names[name]?key:null}});
}
test('Tavily connection test performs a real Search API-shaped request and validates response',async()=>{
 let seen;
 const src=create('tavily','tvly-test',async(url,init)=>{seen={url,init};return {ok:true,status:200,text:async()=>JSON.stringify({results:[{url:'https://example.org'}]})};});
 const result=await src.testConnection('tavily');
 assert.equal(result.ok,true);assert.equal(seen.url,'https://api.tavily.com/search');assert.equal(seen.init.headers.Authorization,'Bearer tvly-test');
});
test('Dorar connection test uses the documented endpoint and Bearer token',async()=>{
 let seen;
 const src=create('dorar','dorar-test',async(url,init)=>{seen={url,init};return {ok:true,status:200,text:async()=>JSON.stringify({data:[]})};});
 const result=await src.testConnection('dorar');
 assert.equal(result.ok,true);assert.match(seen.url,/dorar\.net\/api\/v1\/hadith\/search\?q=/);assert.equal(seen.init.headers.Authorization,'Bearer dorar-test');
});
test('Sunnah.com connection test uses documented collections endpoint and X-API-Key',async()=>{
 let seen;
 const src=create('sunnah','sunnah-test',async(url,init)=>{seen={url,init};return {ok:true,status:200,text:async()=>JSON.stringify({data:[]})};});
 const result=await src.testConnection('sunnah');
 assert.equal(result.ok,true);assert.equal(seen.url,'https://api.sunnah.com/v1/collections?limit=1');assert.equal(seen.init.headers['X-API-Key'],'sunnah-test');
});
test('source connection test reports missing key and never fabricates success',async()=>{
 const src=Sources.create({fetch:async()=>{throw new Error('must not call network');},secrets:{getSecret:async()=>null}});
 const result=await src.testConnection('tavily');assert.equal(result.ok,false);assert.match(result.error,/غير محفوظ/);
});
test('testAllConnections returns independent outcomes and preserves failures',async()=>{
 const src=Sources.create({fetch:async(url)=>({ok:url.includes('tavily'),status:url.includes('tavily')?200:403,text:async()=>url.includes('tavily')?JSON.stringify({results:[]}):'forbidden'}),secrets:{getSecret:async name=>name.endsWith('tavily')?'tvly-test':name.endsWith('dorar')?'dorar-test':'sunnah-test'}});
 const report=await src.testAllConnections();assert.equal(report.ok,false);assert.equal(report.results.length,3);assert.equal(report.results.filter(x=>x.ok).length,1);
});

test('searchHadith skips disabled connectors rather than calling them',async()=>{
 let calls=0;
 const src=Sources.create({fetch:async()=>{calls++;throw new Error('network must not be called');},secrets:{getSecret:async()=> 'test-key'}});
 const result=await src.searchHadith('ordinary hadith phrase',{useDorar:false,useSunnah:false});
 assert.equal(calls,0);assert.equal(result.evidence.length,0);assert.ok(result.warnings.some(x=>x.includes('الدرر')));
});

test('server relay takes precedence over browser vault for source tests and searches',async()=>{
 const calls=[];
 const relay={enabled:()=>true,call:async(action,payload)=>{calls.push({action,payload});if(action==='test_source')return {ok:true,latencyMs:12,resultCount:1};if(action==='search_web')return {results:[{url:'https://example.org/a',title:'Example',content:'snippet'}]};if(action==='search_dorar')return {data:[{hadith:'متن حديث',rawi:'راوٍ'}]};if(action==='fetch_sunnah')return {data:[{collection:'Sahih al-Bukhari',hadithNumber:'1',hadith:[{lang:'ar',body:'نص الحديث',urn:'urn:1'}]}]};throw new Error('unexpected action');}};
 const src=Sources.create({relay,secrets:{getSecret:async()=>null},fetch:async()=>{throw new Error('direct browser fetch must not run');}});
 assert.equal((await src.testConnection('tavily')).ok,true);
 assert.equal((await src.searchWeb('q')).length,1);
 const dorarResult = await src.searchDorar('q');
 assert.equal(dorarResult.length,1);
 assert.ok(dorarResult[0].text.includes('\n'), 'hadith fields are separated by real newlines');
 assert.ok(!dorarResult[0].text.includes('\\n'), 'no literal backslash-n');
 assert.equal((await src.fetchSunnahReference('bukhari:1')).length,1);
 assert.deepEqual(calls.map(x=>x.action),['test_source','search_web','search_dorar','fetch_sunnah']);
 assert.equal(calls[1].payload.consent,true);assert.equal(calls[2].payload.consent,true);assert.equal(calls[3].payload.consent,true);
});

test('external searches redact secrets before the query leaves the browser or relay',async()=>{
 const keyText='sk-or-v1-'+'abcdefghijklmnop'+'1234567890';
 const sent=[];
 const src=Sources.create({fetch:async(url,init)=>{sent.push({url,body:init.body||''});return {ok:true,status:200,text:async()=>JSON.stringify({results:[],data:[]})};},secrets:{getSecret:async()=> 'test-key'}});
 await src.searchWeb('use '+keyText+' now');
 await src.searchDorar('token: '+keyText);
 const raw=JSON.stringify(sent.map(x=>x.body))+' '+sent.map(x=>decodeURIComponent(x.url)).join(' ');
 assert.ok(!raw.includes(keyText),'secret must not be sent');
 assert.ok(raw.includes('[سرّ محجوب]'),'redaction marker must be present');
 const relayed=[];
 const relaySrc=Sources.create({relay:{enabled:()=>true,call:async(action,payload)=>{relayed.push(payload);return action==='search_web'?{results:[]}:{data:[]};}},secrets:{getSecret:async()=>null},fetch:async()=>{throw new Error('direct fetch must not run');}});
 await relaySrc.searchWeb(keyText);
 await relaySrc.searchDorar(keyText);
 assert.ok(!JSON.stringify(relayed).includes(keyText),'relay must not receive the secret');
 assert.ok(JSON.stringify(relayed).includes('[سرّ محجوب]'),'relay must receive the redacted query');
});
