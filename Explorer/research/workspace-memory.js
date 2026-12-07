/* Explorer workspace research memory.
 * Append-only research ledger mirrored into the user's selected workspace folder.
 * Memory is prior research context, never primary evidence or a truth source.
 */
(function(root,factory){
  var api=factory();
  if(typeof module==='object'&&module.exports) module.exports=api;
  else root.MufassirWorkspaceMemory=api;
}(typeof self!=='undefined'?self:this,function(){
  'use strict';
  var FILE='Memory/Explorer-research-memory-v1.jsonl';
  var DOC='Explorer-Memory-';
  var VALID_STATUS={candidate:1,unsubstantiated:1,plausible:1,challenged:1,rejected:1,unresolved:1,human_accepted:1,human_rejected:1};
  function clean(v,n){return String(v==null?'':v).trim().slice(0,n||3000);}
  function redactText(v){try{var util=(typeof window!=='undefined'&&window.MufassirUtil)||(typeof require==='function'?require('./util.js'):null);return util&&util.redactSecrets?util.redactSecrets(String(v==null?'':v)).text:String(v==null?'':v);}catch(e){return String(v==null?'':v);}}
  function redactEntry(entry){
    if(!entry||typeof entry!=='object')return entry;
    var out=Object.assign({},entry);
    ['question','text'].forEach(function(k){if(typeof out[k]==='string')out[k]=redactText(out[k]);});
    if(Array.isArray(out.claims))out.claims=out.claims.map(function(c){var x=Object.assign({},c);if(typeof x.text==='string')x.text=redactText(x.text);if(Array.isArray(x.premises))x.premises=x.premises.map(redactText);return x;});
    ['disagreements','nextTests','reviewerFindings'].forEach(function(k){if(Array.isArray(out[k]))out[k]=out[k].map(redactText);});
    if(Array.isArray(out.modelNotes))out.modelNotes=out.modelNotes.map(function(x){var y=Object.assign({},x);if(typeof y.summary==='string')y.summary=redactText(y.summary);if(Array.isArray(y.unknowns))y.unknowns=y.unknowns.map(redactText);return y;});
    if(Array.isArray(out.sourceSnapshots))out.sourceSnapshots=out.sourceSnapshots.map(function(x){var y=Object.assign({},x);if(typeof y.excerpt==='string')y.excerpt=redactText(y.excerpt);if(typeof y.title==='string')y.title=redactText(y.title);return y;});
    return out;
  }
  function parseLines(text){
    var rows=[],bad=[];
    String(text||'').split(/\r?\n/).forEach(function(line,i){
      if(!line.trim())return;
      try{var x=JSON.parse(line);if(x&&x.id&&x.projectId)rows.push(x);else bad.push(i+1);}
      catch(e){bad.push(i+1);}
    });
    if(bad.length)throw Object.assign(new Error('ملف ذاكرة Explorer يحتوي أسطراً غير صالحة؛ لم يتم استبداله لتجنب فقد البيانات.'),{code:'MEMORY_CORRUPT',lines:bad});
    return rows;
  }
  function normalizeEntry(projectId,input){
    input=input||{};
    var status=VALID_STATUS[input.status]?input.status:'candidate';
    var entry = {
      id:clean(input.id,180)||('memory-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8)),
      projectId:projectId,recordType:clean(input.recordType||'research_run',80),
      status:status,created:input.created||new Date().toISOString(),
      question:clean(input.question,1600),text:clean(input.text,5000),
      claims:Array.isArray(input.claims)?input.claims.slice(0,80).map(function(c){return {
        id:clean(c.id,180),text:clean(c.text,1800),kind:clean(c.kind||'hypothesis',60),
        status:VALID_STATUS[c.status]?c.status:'candidate',
        family:clean(c.family,100),model:clean(c.model,180),
        ayahRefs:Array.isArray(c.ayahRefs)?c.ayahRefs.map(function(x){return clean(x,30)}).slice(0,40):[],
        evidenceIds:Array.isArray(c.evidenceIds)?c.evidenceIds.map(function(x){return clean(x,180)}).slice(0,40):[],
        premises:Array.isArray(c.premises)?c.premises.slice(0,12).map(function(x){return clean(x,600)}):[],
        inferenceAudit:c.inferenceAudit||null
      };}):[],
      evidenceRefs:Array.isArray(input.evidenceRefs)?input.evidenceRefs.slice(0,120):[],
      disagreements:Array.isArray(input.disagreements)?input.disagreements.slice(0,40).map(function(x){return clean(x,900)}):[],
      nextTests:Array.isArray(input.nextTests)?input.nextTests.slice(0,40).map(function(x){return clean(x,900)}):[],
      reviewerFindings:Array.isArray(input.reviewerFindings)?input.reviewerFindings.slice(0,40).map(function(x){return clean(x,900)}):[],
      modelFamilies:Array.isArray(input.modelFamilies)?input.modelFamilies.slice(0,30):[],
      modelNotes:Array.isArray(input.modelNotes)?input.modelNotes.slice(0,30).map(function(x){return {family:clean(x.family,100),provider:clean(x.provider,100),model:clean(x.model,180),status:clean(x.status,80),summary:clean(x.summary,1800),unknowns:Array.isArray(x.unknowns)?x.unknowns.slice(0,20).map(function(v){return clean(v,500);}):[],rejectedCount:Number(x.rejectedCount)||0};}):[],
      sourceSnapshots:Array.isArray(input.sourceSnapshots)?input.sourceSnapshots.slice(0,120).map(function(x){return {id:clean(x.id,180),kind:clean(x.kind,60),sourceType:clean(x.sourceType,60),title:clean(x.title||x.file,300),url:clean(x.url,1200),excerpt:clean(x.snippet||x.text,2200),narrator:clean(x.narrator,200),grader:clean(x.grader,200),grade:clean(x.grade,300),takhrij:clean(x.takhrij,1200),domain:clean(x.domain,180),retrievedAt:clean(x.retrievedAt,80),sourceStatus:clean(x.sourceStatus,120)};}):[],
      sourceRunId:clean(input.sourceRunId,180),humanDecision:input.humanDecision||null,
      note:'ذاكرة بحث سابقة؛ ليست دليلاً أولياً ولا تُثبت صحة أي ادعاء.'
    };
    return redactEntry(entry);
  }
  function WorkspaceMemory(store,kb){this.store=store;this.kb=kb;this._queue=Promise.resolve();}
  WorkspaceMemory.prototype.list=async function(projectId){
    var rows=await this.store.byProject('logs',projectId);
    return rows.filter(function(x){return x.recordType==='workspace-memory'&&x.memoryEntry;})
      .map(function(x){return x.memoryEntry;}).sort(function(a,b){return String(a.created).localeCompare(String(b.created));});
  };
  WorkspaceMemory.prototype._persistIndex=async function(projectId,entries){
    if(!this.kb||!entries.length)return {indexed:0};
    var indexed=0,unchanged=0;
    for(var i=0;i<entries.length;i++){
      var entry=entries[i];
      var name=DOC+encodeURIComponent(entry.id)+'.txt';
      var content=JSON.stringify({
        id:entry.id,created:entry.created,recordType:entry.recordType,status:entry.status,question:entry.question,
        text:entry.text,claims:entry.claims,disagreements:entry.disagreements,nextTests:entry.nextTests,
        reviewerFindings:entry.reviewerFindings,modelFamilies:entry.modelFamilies,modelNotes:entry.modelNotes,
        sourceSnapshots:entry.sourceSnapshots,evidenceRefs:entry.evidenceRefs,note:entry.note
      });
      var result=await this.kb.indexDocument(projectId,{name:name,sourceKey:'__explorer_workspace_memory__/'+projectId+'/'+encodeURIComponent(entry.id)+'.txt',text:content},{size:1000,overlap:120});
      if(result.status==='unchanged')unchanged++;else if(result.doc)indexed++;
    }
    return {indexed:indexed,unchanged:unchanged,total:entries.length};
  };
  WorkspaceMemory.prototype.syncToWorkspace=async function(projectId,fsx){
    if(!fsx) return {synced:false,reason:'workspace-not-linked'};
    var entries=await this.list(projectId);
    await fsx.mkdir('Memory');
    var existing='';
    try{
      var list=await fsx.list('Memory');
      if(list.some(function(x){return x.name==='Explorer-research-memory-v1.jsonl'&&x.kind!=='directory';}))
        existing=await fsx.readText(FILE);
    }catch(e){if(e&&e.code!=='NOT_FOUND'&&e.name!=='NotFoundError')throw e;}
    var disk=parseLines(existing);
    var merged={},rows=[];
    disk.concat(entries).forEach(function(x){if(!x||!x.projectId||!x.id)return;merged[x.id]=x;});
    Object.keys(merged).forEach(function(k){rows.push(merged[k]);});
    rows=rows.map(redactEntry);
    rows.sort(function(a,b){return String(a.created).localeCompare(String(b.created));});
    var payload=rows.map(function(x){return JSON.stringify(x);}).join('\n')+(rows.length?'\n':'');
    if(payload!==existing) await fsx.writeText(FILE,payload,{overwrite:true,confirm:true});
    var currentRows=rows.filter(function(x){return x.projectId===projectId;});
    for(var i=0;i<currentRows.length;i++) await this.store.put('logs',{id:'memory:'+projectId+':'+currentRows[i].id,projectId:projectId,recordType:'workspace-memory',memoryEntry:redactEntry(currentRows[i]),t:currentRows[i].created});
    var indexed=await this._persistIndex(projectId,currentRows);
    return {synced:true,path:FILE,count:currentRows.length,totalWorkspaceRecords:rows.length,index:indexed};
  };
  WorkspaceMemory.prototype.retrieve=async function(projectId,query,options){
    options=options||{};
    var entries=await this.list(projectId);
    var syncWarning=null;
    if(options.fs){try{await this.syncToWorkspace(projectId,options.fs);entries=await this.list(projectId);}catch(e){syncWarning='تعذرت مزامنة ذاكرة مساحة العمل؛ سيُستخدم السجل المحلي: '+clean(e.message,300);entries=await this.list(projectId);}}
    if(!entries.length)return {hits:[],warning:syncWarning,count:0};
    await this._persistIndex(projectId,entries);
    var hits=[];
    if(this.kb) hits=await this.kb.search(projectId,query,{mode:options.mode||'hybrid',k:options.k||8,includeMemory:true,filter:function(c){return String(c.file||'').indexOf(DOC)===0;}});
    return {hits:hits.map(function(h){return {memoryId:h.chunkId,source:h.file,snippet:h.snippet,text:h.text,score:h.score,kind:'prior-research-memory',isEvidence:false};}),
      count:entries.length,warning:syncWarning,note:'النتائج من أبحاث سابقة؛ ليست مصادر إثبات. يجب الرجوع إلى مصادرها الأصلية.'};
  };
  WorkspaceMemory.prototype.recordRun=function(projectId,input,fsx){
    var self=this;
    this._queue=this._queue.catch(function(){}).then(async function(){
      var entry=normalizeEntry(projectId,input);
      await self.store.put('logs',{id:'memory:'+projectId+':'+entry.id,projectId:projectId,recordType:'workspace-memory',memoryEntry:entry,t:entry.created});
      var entries=await self.list(projectId);
      var index=null,indexError=null;try{index=await self._persistIndex(projectId,entries);}catch(e){indexError=clean(e.message,300);}
      var sync=fsx?{synced:false,reason:'sync-pending'}:{synced:false,reason:'workspace-not-linked'};
      if(fsx){try{sync=await self.syncToWorkspace(projectId,fsx);}catch(e){sync={synced:false,error:clean(e.message,300)};}}
      return {entry:entry,index:index,indexError:indexError,workspace:sync};
    });
    return this._queue;
  };
  /* Explicit user deletion of one memory record: local row, its RAG index document, and (if linked) its line in the workspace ledger. */
  WorkspaceMemory.prototype.forget=function(projectId,entryId,fsx){
    var self=this;
    this._queue=this._queue.catch(function(){}).then(async function(){
      var id=clean(entryId,180);if(!id)return {removed:false,reason:'no-id'};
      var rowId='memory:'+projectId+':'+id,had=false;
      var rows=await self.store.byProject('logs',projectId);
      had=rows.some(function(x){return x.id===rowId;});
      await self.store.del('logs',rowId);
      if(self.kb){
        var docs=await self.kb.listDocs(projectId),key='__explorer_workspace_memory__/'+projectId+'/'+encodeURIComponent(id)+'.txt';
        for(var i=0;i<docs.length;i++) if(docs[i].sourceKey===key) await self.kb.removeDocument(projectId,docs[i].id);
      }
      var workspace={synced:false,reason:'workspace-not-linked'};
      if(fsx){
        try{
          var existing='';
          try{var list=await fsx.list('Memory');if(list.some(function(x){return x.name==='Explorer-research-memory-v1.jsonl'&&x.kind!=='directory';}))existing=await fsx.readText(FILE);}catch(e){if(e&&e.code!=='NOT_FOUND'&&e.name!=='NotFoundError')throw e;}
          var kept=parseLines(existing).filter(function(x){return x&&!(x.projectId===projectId&&x.id===id);});
          var payload=kept.map(function(x){return JSON.stringify(x);}).join('\n')+(kept.length?'\n':'');
          if(existing&&payload!==existing) await fsx.writeText(FILE,payload,{overwrite:true,confirm:true});
          workspace={synced:true};
        }catch(e){workspace={synced:false,error:clean(e.message,300)};}
      }
      return {removed:had,workspace:workspace};
    });
    return this._queue;
  };
  WorkspaceMemory.prototype.importText=async function(projectId,text){
    var incoming=parseLines(text),existing=await this.list(projectId),known={};
    existing.forEach(function(x){known[x.id]=1;});
    var added=0;
    for(var i=0;i<incoming.length;i++){var x=incoming[i];if(x.projectId!==projectId||known[x.id])continue;
      await this.store.put('logs',{id:'memory:'+projectId+':'+x.id,projectId:projectId,recordType:'workspace-memory',memoryEntry:redactEntry(x),t:x.created});known[x.id]=1;added++;}
    var entries=await this.list(projectId);var index=await this._persistIndex(projectId,entries);
    return {added:added,count:entries.length,index:index};
  };
  function fromDiscovery(question,result,evidence,runId){
    var claims=[];
    (result&&result.analyses||[]).forEach(function(a){(a.claims||[]).forEach(function(c){claims.push({
      id:c.id||a.id+'-'+claims.length,text:c.text,kind:c.kind,status:'candidate',family:a.family,model:a.model,
      ayahRefs:c.ayahRefs||[],evidenceIds:c.evidenceIds||[],premises:c.premises||[],inferenceAudit:c.inferenceAudit||null
    });});});
    (result&&result.synthesis&&result.synthesis.claims||[]).forEach(function(c,i){claims.push({
      id:'synthesis-'+i,text:c.text,kind:'synthesis',status:c.status==='rejected'?'rejected':(c.status==='disputed'?'challenged':'unresolved'),
      ayahRefs:c.ayahRefs||[],evidenceIds:c.evidenceIds||[],premises:[],inferenceAudit:null
    });});
    return {id:runId,recordType:'research_run',status:'candidate',question:question,text:(result&&result.synthesis&&result.synthesis.overview)||'',
      claims:claims,evidenceRefs:(evidence||[]).map(function(e){return {id:e.chunkId||e.id||null,kind:e.kind||null,source:e.file||e.source||null,url:e.url||null,location:e.location||e.section||null};}),
      disagreements:result&&result.synthesis?result.synthesis.disagreements||[]:[],
      nextTests:result&&result.synthesis?result.synthesis.nextTests||[]:[],
      reviewerFindings:[].concat(result&&result.verification&&result.verification.findings||[],result&&result.adversarial&&result.adversarial.findings||[]).map(function(x){return x.text;}),
      modelFamilies:result&&result.modelFamilies||[],
      modelNotes:(result&&result.analyses||[]).map(function(a){return {family:a.family,provider:a.provider,model:a.model,status:a.status,summary:a.summary,unknowns:a.unknowns||[],rejectedCount:(a.rejected||[]).length};}),
      sourceSnapshots:(evidence||[]).map(function(e){return {id:e.chunkId||e.id,kind:e.kind,sourceType:e.sourceType,title:e.file||e.title,url:e.url,snippet:e.snippet||e.text,narrator:e.narrator,grader:e.grader,grade:e.grade,takhrij:e.takhrij,domain:e.domain,retrievedAt:e.retrievedAt,sourceStatus:e.sourceStatus};})};
  }
  return {WorkspaceMemory:WorkspaceMemory,FILE:FILE,DOC:DOC,parseLines:parseLines,normalizeEntry:normalizeEntry,fromDiscovery:fromDiscovery};
}));
