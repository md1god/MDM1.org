'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Store=require('../store.js');
const {KB}=require('../kb.js');
const Embed=require('../embed.js');
const Memory=require('../workspace-memory.js');
const Audit=require('../inference-audit.js');
const Sources=require('../research-sources.js');
const Research=require('../research.js');
const enc=s=>new TextEncoder().encode(s);
function setup(){const store=new Store.Store(new Store.MemoryBackend());const kb=new KB(store,Embed.createEmbedder({type:'builtin'}));return {store,kb};}

test('workspace memory preserves model-specific notes and prior source snapshots',()=>{
 const entry=Memory.fromDiscovery('سؤال',{analyses:[{id:'A1',family:'Qwen',model:'qwen-1',summary:'تحليل مستقل',unknowns:['غير محسوم'],rejected:[{}],claims:[{id:'c1',text:'فرضية',ayahRefs:['18:1'],evidenceIds:['e1']}]}],modelFamilies:[{family:'Qwen',model:'qwen-1'}],synthesis:{overview:'تركيب',claims:[],disagreements:[],nextTests:[]}},[{id:'e1',kind:'hadith-record',sourceType:'hadith',file:'الدرر',url:'https://dorar.net/h/x',snippet:'نص الحديث',narrator:'راوٍ',grader:'ناقد',grade:'حسن',takhrij:'أخرجه فلان'}],'run-1');
 const saved=Memory.normalizeEntry('p',entry);assert.equal(saved.modelNotes[0].family,'Qwen');assert.equal(saved.modelNotes[0].summary,'تحليل مستقل');assert.equal(saved.sourceSnapshots[0].grade,'حسن');assert.equal(saved.sourceSnapshots[0].url,'https://dorar.net/h/x');
});

test('workspace memory records are append-only project-scoped and retrievable through RAG',async()=>{
 const {store,kb}=setup(),memory=new Memory.WorkspaceMemory(store,kb);
 await memory.recordRun('p1',{id:'r1',question:'ما معنى الرحمة؟',text:'فرضية سابقة عن الرحمة',claims:[{id:'c1',text:'الرحمة مرتبطة بالرأفة',ayahRefs:['1:1'],evidenceIds:['q1']}]});
 await memory.recordRun('p2',{id:'r2',question:'سؤال آخر',text:'ذاكرة مشروع آخر'});
 const got=await memory.retrieve('p1','الرحمة',{k:5});
 assert.equal(got.count,1);assert.ok(got.hits.length>=1);assert.equal(got.hits[0].isEvidence,false);
 assert.equal((await memory.list('p2')).length,1);
});

test('workspace memory sync writes ledger only under Memory and imports external records',async()=>{
 const {store,kb}=setup(),memory=new Memory.WorkspaceMemory(store,kb);
 const files={};
 const fsx={
  async mkdir(p){assert.equal(p,'Memory');},
  async list(p){if(p==='Memory')return Object.prototype.hasOwnProperty.call(files,Memory.FILE.split('/')[1])?[{name:Memory.FILE.split('/')[1],kind:'file'}]:[];return [];},
  async readText(p){if(!files[p])throw Object.assign(new Error('missing'),{code:'NOT_FOUND'});return files[p];},
  async writeText(p,v,opts){assert.equal(opts.overwrite,true);files[p]=v;return {ok:true};}
 };
 await memory.recordRun('p',{id:'r1',question:'سؤال',text:'نتيجة'},fsx);
 assert.ok(files[Memory.FILE].includes('"id":"r1"'));
 const imported=await memory.importText('p',files[Memory.FILE]);
 assert.equal(imported.added,0);
 assert.equal((await memory.list('p')).length,1);
});

test('workspace sync failure keeps IndexedDB memory retrievable and marks sync pending',async()=>{
 const {store,kb}=setup(),memory=new Memory.WorkspaceMemory(store,kb);
 const badFs={async mkdir(){throw new Error('permission denied');}};
 const saved=await memory.recordRun('p',{id:'r1',question:'رحمة',text:'ذاكرة محلية'},badFs);
 assert.equal(saved.entry.id,'r1');assert.equal(saved.workspace.synced,false);assert.match(saved.workspace.error,/permission denied/);
 const retrieved=await memory.retrieve('p','رحمة',{fs:badFs,k:5});assert.ok(retrieved.hits.length>=1);assert.match(retrieved.warning,/السجل المحلي/);
});

test('malformed workspace ledger is rejected rather than overwritten',()=>{
 assert.throws(()=>Memory.parseLines('{"id":"x","projectId":"p"}\nnot-json'),e=>e.code==='MEMORY_CORRUPT');
});

test('shared workspace ledger preserves entries belonging to other projects',async()=>{
 const {store,kb}=setup(),memory=new Memory.WorkspaceMemory(store,kb);const files={};
 const fsx={async mkdir(){},async list(){return files[Memory.FILE]? [{name:Memory.FILE.split('/')[1],kind:'file'}]:[];},async readText(){return files[Memory.FILE];},async writeText(p,v){files[p]=v;}};
 await memory.recordRun('p1',{id:'one',question:'q1'},fsx);
 await memory.recordRun('p2',{id:'two',question:'q2'},fsx);
 const rows=Memory.parseLines(files[Memory.FILE]);assert.equal(rows.length,2);assert.deepEqual(rows.map(x=>x.projectId).sort(),['p1','p2']);
});

test('deductive audit distinguishes grounded derivation from proof',()=>{
 const indexes={refs:{'18:1':true},evidence:{e1:true}};
 const good=Audit.audit({kind:'deductive',premises:[{id:'P1',text:'مقدمة',ayahRefs:['18:1'],evidenceIds:[]}],
  steps:[{id:'S1',rule:'quoted_text_entailment',from:['P1'],conclusion:'نتيجة'}],conclusion:'نتيجة',
  assumptions:[],counterexamples:[],falsificationTests:['اختبار مضاد']},indexes);
 assert.equal(good.status,'traceable-deduction-needs-formal-review');assert.equal(good.proof,false);
});

test('formal checker accepts valid modus ponens only as a checked logical scheme',()=>{
 const A={op:'atom',name:'A'},B={op:'atom',name:'B'};
 const result=Audit.audit({kind:'deductive',premises:[
  {id:'P1',text:'A',ayahRefs:['18:1'],formula:A},
  {id:'P2',text:'A implies B',evidenceIds:['e1'],formula:{op:'implies',left:A,right:B}}
 ],steps:[{id:'S1',rule:'modus_ponens',from:['P1','P2'],conclusion:'B',formula:B}],
 conclusion:'B',conclusionFormula:B}, {refs:{'18:1':true},evidence:{e1:true}});
 assert.equal(result.formalCheck.status,'valid');
 assert.equal(result.status,'formal-scheme-valid-source-semantics-unverified');
 assert.equal(result.proof,false);
});
test('formal checker rejects a modus ponens step with a mismatched conclusion',()=>{
 const A={op:'atom',name:'A'},B={op:'atom',name:'B'},C={op:'atom',name:'C'};
 const result=Audit.audit({kind:'deductive',premises:[
  {id:'P1',text:'A',ayahRefs:['18:1'],formula:A},
  {id:'P2',text:'A implies B',evidenceIds:['e1'],formula:{op:'implies',left:A,right:B}}
 ],steps:[{id:'S1',rule:'modus_ponens',from:['P1','P2'],conclusion:'C',formula:C}],
 conclusion:'C',conclusionFormula:C},{refs:{'18:1':true},evidence:{e1:true}});
 assert.equal(result.formalCheck.status,'invalid');
 assert.equal(result.status,'invalid-formal-inference');
 assert.equal(result.proof,false);
});
test('formal checker marks unsupported proof rules as partial, never proven',()=>{
 const A={op:'atom',name:'A'},B={op:'atom',name:'B'};
 const result=Audit.formalCheck({premises:[{id:'P1',formula:A}],steps:[{id:'S1',rule:'quoted_text_entailment',from:['P1'],formula:B}],conclusionFormula:B});
 assert.equal(result.status,'partial');
});
test('inference audit rejects unsupported premises and invalid rules',()=>{
 const bad=Audit.audit({kind:'deductive',premises:[{id:'P1',text:'مقدمة بلا سند',ayahRefs:['99:99']}],
  steps:[{id:'S1',rule:'intuition',from:['P1'],conclusion:'نتيجة'}],conclusion:'نتيجة'},{refs:{},evidence:{}});
 assert.equal(bad.status,'insufficient-derivation');assert.equal(bad.premiseErrors.length,1);assert.equal(bad.stepErrors.length,1);
});

test('web and hadith evidence remain separate research categories',()=>{
 assert.equal(Research.categorize('مقتطف','موقع بحث','web'),Research.CATEGORY.WEB_SOURCE);
 assert.equal(Research.categorize('نص','Sunnah.com','hadith'),Research.CATEGORY.HADITH);
});

test('Tavily web results retain original URL and are never marked verified',async()=>{
 const fetch=async(url,init)=>({ok:true,status:200,text:async()=>JSON.stringify({results:[{title:'Primary source',url:'https://example.org/a',content:'Snippet',raw_content:'Full text',score:0.9}]})});
 const src=Sources.create({fetch,secrets:{getSecret:async()=> 'tvly-test'}});
 const rows=await src.searchWeb('test',{maxResults:2});
 assert.equal(rows.length,1);assert.equal(rows[0].url,'https://example.org/a');assert.equal(rows[0].verified,false);assert.equal(rows[0].text,'Full text');assert.equal(rows[0].domain,'example.org');assert.ok(rows[0].retrievedAt);
});

test('Tavily rejects unsafe and non-HTTPS result URLs',async()=>{
 const fetch=async()=>({ok:true,status:200,text:async()=>JSON.stringify({results:[{title:'Unsafe',url:'javascript:alert(1)',content:'bad'},{title:'HTTP',url:'http://example.org/a',content:'bad'},{title:'Good',url:'https://example.org/good',content:'ok'}]})});
 const src=Sources.create({fetch,secrets:{getSecret:async()=> 'tvly-test'}});const rows=await src.searchWeb('test');assert.equal(rows.length,1);assert.equal(rows[0].url,'https://example.org/good');
});

test('hadith API results preserve source grading as reported metadata',async()=>{
 const fetch=async(url,init)=>({ok:true,status:200,text:async()=>JSON.stringify({data:[{id:'h1',text:'نص الحديث',narrator:'راوٍ',muhaddith:'ناقد',source:'كتاب',page_or_number:'12',grade:'حسن',degree:2,takhrij:'أخرجه فلان',url:'https://dorar.net/h/h1'}]})});
 const src=Sources.create({fetch,secrets:{getSecret:async()=> 'dorar-token'}});
 const result=await src.searchHadith('نص الحديث');
 assert.equal(result.evidence.length,1);assert.equal(result.evidence[0].grade,'حسن');assert.equal(result.evidence[0].narrator,'راوٍ');assert.equal(result.evidence[0].grader,'ناقد');assert.equal(result.evidence[0].takhrij,'أخرجه فلان');assert.equal(result.evidence[0].degree,2);assert.equal(result.evidence[0].pageOrNumber,'12');assert.equal(result.evidence[0].verified,false);
});

test('prior-research memory never appears in ordinary KB searches (not evidence)',async()=>{
 const {store,kb}=setup(),memory=new Memory.WorkspaceMemory(store,kb);
 await memory.recordRun('p1',{id:'r9',question:'ما معنى الرحمة؟',text:'فرضية سابقة عن الرحمة'});
 const plain=await kb.search('p1','الرحمة',{k:8});
 assert.equal(plain.filter(h=>String(h.file||'').indexOf('Explorer-Memory-')===0).length,0);
 const viaMemory=await memory.retrieve('p1','الرحمة',{k:8});
 assert.ok(viaMemory.hits.length>=1);assert.equal(viaMemory.hits[0].isEvidence,false);
});

test('forget removes one memory record from rows, RAG index and workspace ledger only for that project',async()=>{
 const {store,kb}=setup(),memory=new Memory.WorkspaceMemory(store,kb);
 await memory.recordRun('p1',{id:'a1',question:'ما معنى الرحمة؟',text:'فرضية سابقة عن الرحمة'});
 await memory.recordRun('p1',{id:'a2',question:'سؤال ثان',text:'نص ثان'});
 await memory.recordRun('p2',{id:'a1',question:'مشروع آخر',text:'يجب أن يبقى'});
 const r=await memory.forget('p1','a1');
 assert.equal(r.removed,true);
 assert.deepEqual((await memory.list('p1')).map(x=>x.id),['a2']);
 assert.equal((await memory.list('p2')).length,1);
 const got=await memory.retrieve('p1','الرحمة',{k:8});
 assert.equal(got.hits.filter(h=>/a1/.test(String(h.source))).length,0);
});

test('workspace memory redacts secrets before storing and the queue survives a failed run',async()=>{
 const {store,kb}=setup(),memory=new Memory.WorkspaceMemory(store,kb);
 const fakeKey='sk-or-v1-'+'abcdefghijklmnop'+'1234567890';
 await memory.recordRun('p1',{id:'sec1',question:'سؤالي فيه '+fakeKey,text:'نتيجة '+fakeKey,claims:[{id:'c1',text:'ادعاء '+fakeKey}]});
 const entries=await memory.list('p1');
 assert.equal(entries.length,1);
 assert.ok(!JSON.stringify(entries).includes(fakeKey),'secret must not be stored in workspace memory');
 assert.ok(entries[0].question.includes('[سرّ محجوب]'));
 const realPut=store.put.bind(store);let failOnce=true;
 store.put=async(...args)=>{if(failOnce){failOnce=false;throw new Error('simulated put failure');}return realPut(...args);};
 await assert.rejects(()=>memory.recordRun('p1',{id:'boom',question:'فاشل'}));
 const saved=await memory.recordRun('p1',{id:'after',question:'بعد الفشل'});
 assert.equal(saved.entry.id,'after');
 assert.ok((await memory.list('p1')).some(x=>x.id==='after'));
 const badFs={async mkdir(){throw new Error('permission denied');}};
 const miss=await memory.retrieve('absent-project','سؤال',{fs:badFs});
 assert.match(String(miss.warning||''),/السجل المحلي/);
});

test('a saved run comparison is stored as a non-evidence memory record and survives listing', async () => {
  const { WorkspaceMemory } = require('../workspace-memory.js');
  const store = new (require('../store.js').Store)(new (require('../store.js').MemoryBackend)());
  const wm = new WorkspaceMemory(store, null);
  const r = await wm.recordRun('p1', { recordType: 'run_comparison', status: 'unresolved', question: 'مقارنة: أ ↔ ب', text: '# مقارنة بين بحثين', sourceRunId: 'a,b' }, null);
  assert.equal(r.entry.recordType, 'run_comparison');
  const list = await wm.list('p1');
  assert.equal(list.length, 1);
  assert.equal(list[0].recordType, 'run_comparison');
  assert.match(list[0].note, /ليست دليلاً/);
});
