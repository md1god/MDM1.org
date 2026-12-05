/* Structured inference audit: checks traceability, not semantic truth. */
(function(root,factory){var api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MufassirInferenceAudit=api;}(typeof self!=='undefined'?self:this,function(){
'use strict';
var RULES={modus_ponens:1,modus_tollens:1,universal_instantiation:1,conjunction_intro:1,conjunction_elim:1,disjunction_elim:1,biconditional_elim:1,equality_substitution:1,definition_expansion:1,quoted_text_entailment:1};
function clean(x,n){return String(x==null?'':x).trim().slice(0,n||1200);}
function audit(pkg,indexes){
 indexes=indexes||{refs:{},evidence:{}};
 if(!pkg||typeof pkg!=='object')return {status:'insufficient-derivation',reason:'missing-structured-derivation',proof:false};
 var kind=['deductive','inductive','abductive','analogical'].indexOf(pkg.kind)>=0?pkg.kind:'unspecified';
 var premises=Array.isArray(pkg.premises)?pkg.premises.slice(0,30):[];
 var ids={},premiseErrors=[];
 premises.forEach(function(p,i){var id=clean(p.id,80)||('P'+(i+1));ids[id]=1;
   var refs=Array.isArray(p.ayahRefs)?p.ayahRefs.map(String):[],ev=Array.isArray(p.evidenceIds)?p.evidenceIds.map(String):[];
   if(!clean(p.text,1000)||(!refs.length&&!ev.length)||refs.some(function(x){return !indexes.refs[x];})||ev.some(function(x){return !indexes.evidence[x];}))
     premiseErrors.push({id:id,reason:'premise-not-grounded-in-supplied-evidence'});
 });
 var steps=Array.isArray(pkg.steps)?pkg.steps.slice(0,40):[],stepIds={},stepErrors=[];
 steps.forEach(function(s,i){var id=clean(s.id,80)||('S'+(i+1)),rule=clean(s.rule,80),from=Array.isArray(s.from)?s.from.map(String):[];
   if(!clean(s.conclusion,1000)||!RULES[rule]||!from.length||from.some(function(x){return !ids[x]&&!stepIds[x];}))
     stepErrors.push({id:id,reason:'invalid-or-untraceable-inference-step'});
   stepIds[id]=1;
 });
 var conclusion=clean(pkg.conclusion,1600),last=steps.length?clean(steps[steps.length-1].id,80):'';
 if(!conclusion)stepErrors.push({reason:'missing-conclusion'});
 if(steps.length&&last&&steps[steps.length-1].conclusion&&clean(steps[steps.length-1].conclusion,1000)!==conclusion)
   stepErrors.push({reason:'final-step-does-not-match-conclusion'});
 var assumptions=Array.isArray(pkg.assumptions)?pkg.assumptions.slice(0,20).map(function(x){return clean(x,600);}):[];
 var counterexamples=Array.isArray(pkg.counterexamples)?pkg.counterexamples.slice(0,20).map(function(x){return clean(x,600);}):[];
 var falsificationTests=Array.isArray(pkg.falsificationTests)?pkg.falsificationTests.slice(0,20).map(function(x){return clean(x,600);}):[];
 if(!steps.length)stepErrors.push({reason:'no-explicit-inference-steps'});
 var grounded=premises.length>0&&steps.length>0&&premiseErrors.length===0&&stepErrors.length===0;
 var status=!grounded?'insufficient-derivation':(kind==='deductive'?'traceable-deduction-needs-formal-review':'non-deductive-inference-not-proof');
 return {status:status,kind:kind,proof:false,groundedPremises:premises.length-premiseErrors.length,totalPremises:premises.length,
   stepCount:steps.length,premiseErrors:premiseErrors,stepErrors:stepErrors,assumptions:assumptions,
   counterexamples:counterexamples,falsificationTests:falsificationTests,
   limitations:['هذا فحص بنيوي للمقدمات والإحالات وقواعد الاستدلال المعلنة؛ لا يثبت صحة المحتوى الدلالي أو سلامة تطبيق القاعدة.','الاستقراء والاستنباط التفسيري والقياس والفرض التفسيري لا تُسمّى برهاناً قطعياً.'],
   note:status==='traceable-deduction-needs-formal-review'?'مقدمات مرتبطة بمصادر وخطوات معلنة؛ يلزم فحص منطقي ودلالي مستقل قبل أي وصف بالبرهان.':'لا يوجد برهان مكتمل؛ النتيجة استدلال غير قطعي أو أن سلسلة الاشتقاق غير مكتملة.'};
}
function auditClaims(analyses,indexes){(analyses||[]).forEach(function(a){(a.claims||[]).forEach(function(c){c.inferenceAudit=audit(c.inference,indexes);});});return analyses;}
return {audit:audit,auditClaims:auditClaims,RULES:RULES};
}));
