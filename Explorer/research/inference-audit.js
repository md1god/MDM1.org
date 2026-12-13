/* Structured inference audit: checks traceability, not semantic truth. */
(function(root,factory){var api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MufassirInferenceAudit=api;}(typeof self!=='undefined'?self:this,function(){
'use strict';
var RULES={modus_ponens:1,modus_tollens:1,universal_instantiation:1,conjunction_intro:1,conjunction_elim:1,disjunction_intro:1,disjunction_elim:1,biconditional_elim:1,equality_substitution:1,definition_expansion:1,quoted_text_entailment:1};
function clean(x,n){return String(x==null?'':x).trim().slice(0,n||1200);}

function formulaKey(node,depth,budget){
 depth=depth||0;budget=budget||{n:0};
 if(depth>24||++budget.n>300||!node||typeof node!=='object')throw new Error('invalid-formula-tree');
 var op=clean(node.op,20);
 if(op==='atom'){var name=clean(node.name,100);if(!name)throw new Error('empty-atom');return 'a:'+name;}
 if(op==='not')return 'not('+formulaKey(node.arg,depth+1,budget)+')';
 if(op==='implies'||op==='iff'){
  if(!node.left||!node.right)throw new Error('missing-binary-operand');
  return op+'('+formulaKey(node.left,depth+1,budget)+','+formulaKey(node.right,depth+1,budget)+')';
 }
 if(op==='forall'||op==='exists'){
  var variable=clean(node.variable,40);
  if(!variable||!node.arg)throw new Error('invalid-quantifier');
  return op+'('+variable+','+formulaKey(node.arg,depth+1,budget)+')';
 }
 if(op==='eq'){
  var eqLeft=clean(node.left,80),eqRight=clean(node.right,80);
  if(!eqLeft||!eqRight)throw new Error('invalid-equality');
  return 'eq('+eqLeft+','+eqRight+')';
 }
 if(op==='and'||op==='or'){
  if(!Array.isArray(node.args)||node.args.length<2||node.args.length>8)throw new Error('invalid-nary-operands');
  return op+'('+node.args.map(function(x){return formulaKey(x,depth+1,budget);}).sort().join(',')+')';
 }
 throw new Error('unsupported-formula-operator:'+op);
}
function sameFormula(a,b){try{return formulaKey(a)===formulaKey(b);}catch(e){return false;}}
/* Textual, token-boundary substitution used by universal instantiation and
 * equality substitution. It is deliberately shallow: compound terms and
 * capture-avoiding renaming are NOT implemented, so the checker only accepts
 * simple identifier terms. */
function replaceToken(text,variable,term){
 return String(text==null?'':text).split(/([^\p{L}\p{N}_]+)/u).map(function(token){return token===variable?term:token;}).join('');
}
function substituteTerm(node,variable,term,depth){
 depth=depth||0;if(depth>24||!node||typeof node!=='object')throw new Error('invalid-substitution');
 var op=node.op;
 if(op==='atom')return {op:'atom',name:replaceToken(node.name,variable,term)};
 if(op==='not')return {op:'not',arg:substituteTerm(node.arg,variable,term,depth+1)};
 if(op==='implies'||op==='iff')return {op:op,left:substituteTerm(node.left,variable,term,depth+1),right:substituteTerm(node.right,variable,term,depth+1)};
 if(op==='and'||op==='or')return {op:op,args:node.args.map(function(x){return substituteTerm(x,variable,term,depth+1);})};
 if(op==='forall'||op==='exists'){if(node.variable===variable)return node;return {op:op,variable:node.variable,arg:substituteTerm(node.arg,variable,term,depth+1)};}
 if(op==='eq')return {op:'eq',left:replaceToken(node.left,variable,term),right:replaceToken(node.right,variable,term)};
 throw new Error('unsupported-formula-operator:'+op);
}
function formalCheck(pkg){
 if(!pkg||!Array.isArray(pkg.premises)||!Array.isArray(pkg.steps)||!pkg.conclusionFormula)
  return {status:'not-provided',checkedSteps:0,errors:[],note:'لا توجد صيغ منطقية منظمة كافية للفحص الآلي.'};
 var known={},errors=[],checked=0,unsupported=[];
 try{
  pkg.premises.forEach(function(p,i){if(!p.formula)throw new Error('premise-formula-missing:'+i);known[clean(p.id,80)||('P'+(i+1))]=p.formula;formulaKey(p.formula);});
  pkg.steps.forEach(function(s,i){
   var id=clean(s.id,80)||('S'+(i+1)),from=Array.isArray(s.from)?s.from.map(String):[],src=from.map(function(x){return known[x];});
   if(!src.length||src.some(function(x){return !x;})){errors.push({id:id,reason:'unresolved-formal-premise'});known[id]=s.formula;return;}
   try{formulaKey(s.formula);}catch(e){errors.push({id:id,reason:'invalid-step-formula'});known[id]=s.formula;return;}
   var valid=false,rule=clean(s.rule,80);
   if(rule==='modus_ponens'&&src.length===2){for(var a=0;a<2;a++)for(var b=0;b<2;b++)if(a!==b&&src[b].op==='implies'&&sameFormula(src[a],src[b].left)&&sameFormula(s.formula,src[b].right))valid=true;}
   else if(rule==='modus_tollens'&&src.length===2){for(var a=0;a<2;a++)for(var b=0;b<2;b++)if(a!==b&&src[a].op==='implies'&&src[b].op==='not'&&sameFormula(src[b].arg,src[a].right)&&s.formula.op==='not'&&sameFormula(s.formula.arg,src[a].left))valid=true;}
   else if(rule==='conjunction_intro'&&src.length>=2){var remaining=s.formula.op==='and'&&Array.isArray(s.formula.args)?s.formula.args.slice():[];valid=remaining.length===src.length&&src.every(function(x){var at=remaining.findIndex(function(y){return sameFormula(x,y);});if(at<0)return false;remaining.splice(at,1);return true;});}
   else if(rule==='conjunction_elim'&&src.length===1&&src[0].op==='and'){valid=src[0].args.some(function(x){return sameFormula(x,s.formula);});}
   else if(rule==='disjunction_intro'&&src.length===1&&s.formula.op==='or'){valid=s.formula.args.some(function(x){return sameFormula(x,src[0]);});}
   else if(rule==='biconditional_elim'&&src.length===2){for(var a=0;a<2;a++)for(var b=0;b<2;b++)if(a!==b&&src[a].op==='iff'&&((sameFormula(src[b],src[a].left)&&sameFormula(s.formula,src[a].right))||(sameFormula(src[b],src[a].right)&&sameFormula(s.formula,src[a].left))))valid=true;}
   else if(rule==='disjunction_elim'&&src.length===3){
    for(var d1=0;d1<3;d1++)for(var d2=0;d2<3;d2++)for(var d3=0;d3<3;d3++){
     if(d1===d2||d1===d3||d2===d3)continue;
     var dis=src[d1],imp1=src[d2],imp2=src[d3];
     if(dis.op==='or'&&dis.args.length===2&&imp1.op==='implies'&&imp2.op==='implies'&&
        sameFormula(imp1.right,s.formula)&&sameFormula(imp2.right,s.formula)&&
        ((sameFormula(imp1.left,dis.args[0])&&sameFormula(imp2.left,dis.args[1]))||(sameFormula(imp1.left,dis.args[1])&&sameFormula(imp2.left,dis.args[0]))))valid=true;
    }
   }
   else if(rule==='definition_expansion'&&src.length===2){for(var a2=0;a2<2;a2++)for(var b2=0;b2<2;b2++)if(a2!==b2&&src[a2].op==='iff'&&((sameFormula(src[b2],src[a2].left)&&sameFormula(s.formula,src[a2].right))||(sameFormula(src[b2],src[a2].right)&&sameFormula(s.formula,src[a2].left))))valid=true;}
   else if(rule==='universal_instantiation'&&src.length===1){
    var instTerm=clean(s.term,80);
    if(instTerm&&src[0].op==='forall'){try{if(sameFormula(substituteTerm(src[0].arg,src[0].variable,instTerm),s.formula))valid=true;}catch(e){}}
   }
   else if(rule==='equality_substitution'&&src.length===2){
    for(var a3=0;a3<2;a3++)for(var b3=0;b3<2;b3++)if(a3!==b3&&src[a3].op==='eq'){
     try{if(sameFormula(substituteTerm(src[b3],src[a3].left,src[a3].right),s.formula)||sameFormula(substituteTerm(src[b3],src[a3].right,src[a3].left),s.formula))valid=true;}catch(e){}
    }
   }
   else unsupported.push({id:id,rule:rule});
   if(!valid&&!unsupported.some(function(x){return x.id===id;}))errors.push({id:id,reason:'formal-rule-schema-mismatch'});
   else if(valid)checked++;
   known[id]=s.formula;
  });
  if(!sameFormula(pkg.steps[pkg.steps.length-1]&&pkg.steps[pkg.steps.length-1].formula,pkg.conclusionFormula))errors.push({reason:'formal-conclusion-mismatch'});
 }catch(e){errors.push({reason:clean(e.message,180)});}
 return {status:errors.length?'invalid':(unsupported.length?'partial':'valid'),checkedSteps:checked,errors:errors,unsupported:unsupported,
  note:errors.length?'فشل التحقق من مطابقة خطوة أو أكثر للمخطط المنطقي المعلن.':unsupported.length?'بعض قواعد الاستدلال لا يدعمها الفاحص المنطقي الحالي.':'كل الخطوات المدعومة تطابق مخططات الاستدلال المنطقي المحددة؛ ولا يثبت ذلك صحة تحويل النص إلى صيغ أو صحة المقدمات المصدرية.'};
}

function audit(pkg,indexes){
 indexes=indexes||{refs:{},evidence:{}};
 if(!pkg||typeof pkg!=='object')return {status:'insufficient-derivation',reason:'missing-structured-derivation',proof:false};
 var kind=['deductive','inductive','abductive','analogical'].indexOf(pkg.kind)>=0?pkg.kind:'unspecified';
 var premises=Array.isArray(pkg.premises)?pkg.premises.slice(0,30):[];
 var ids={},premiseErrors=[],groundingWarnings=[];
 var normSpace=function(x){return String(x==null?'':x).replace(/\s+/g,' ').trim();};
 var bareArabic=function(x){return normSpace(x).replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ]/g,'');};
 var quoted=function(text){var out=[],re=/[«“"]([^»”"]{8,400})[»”"]/g,m;while((m=re.exec(String(text||''))))out.push(m[1]);return out;};
 premises.forEach(function(p,i){var id=clean(p.id,80)||('P'+(i+1));ids[id]=1;
   var refs=Array.isArray(p.ayahRefs)?p.ayahRefs.map(String):[],ev=Array.isArray(p.evidenceIds)?p.evidenceIds.map(String):[];
   if(!clean(p.text,1000)||(!refs.length&&!ev.length)||refs.some(function(x){return !indexes.refs[x];})||ev.some(function(x){return !indexes.evidence[x];}))
     premiseErrors.push({id:id,reason:'premise-not-grounded-in-supplied-evidence'});
   /* A quoted passage in a premise must exist in the cited source text. This
    * only runs when the caller supplied text (not just existence flags). */
   var texts=[];refs.forEach(function(x){if(typeof indexes.refs[x]==='string')texts.push(indexes.refs[x]);});
   ev.forEach(function(x){if(typeof indexes.evidence[x]==='string')texts.push(indexes.evidence[x]);});
   quoted(p.text).forEach(function(q){
     if(!texts.length)return;
     if(texts.some(function(t){return normSpace(t).indexOf(normSpace(q))>=0;}))return;
     if(texts.some(function(t){return bareArabic(t).indexOf(bareArabic(q))>=0;})){groundingWarnings.push({id:id,reason:'quote-matches-only-without-diacritics'});return;}
     premiseErrors.push({id:id,reason:'quoted-text-not-in-cited-source'});
   });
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
 var formal=kind==='deductive'?formalCheck(pkg):{status:'not-applicable',checkedSteps:0,errors:[],unsupported:[],note:'الاستقراء والاستدلال التفسيري لا يتحولان إلى برهان صوري بمجرد صياغتهما منطقياً.'};
 var status=!grounded?'insufficient-derivation':(kind!=='deductive'?'non-deductive-inference-not-proof':formal.status==='invalid'?'invalid-formal-inference':formal.status==='valid'?'formal-scheme-valid-source-semantics-unverified':'traceable-deduction-needs-formal-review');
 return {status:status,kind:kind,proof:false,groundedPremises:premises.length-premiseErrors.length,totalPremises:premises.length,
   stepCount:steps.length,premiseErrors:premiseErrors,stepErrors:stepErrors,groundingWarnings:groundingWarnings,formalCheck:formal,assumptions:assumptions,
   counterexamples:counterexamples,falsificationTests:falsificationTests,
   limitations:['هذا فحص بنيوي للمقدمات والإحالات وقواعد الاستدلال المعلنة؛ لا يثبت صحة المحتوى الدلالي أو سلامة تطبيق القاعدة.','الاستقراء والاستنباط التفسيري والقياس والفرض التفسيري لا تُسمّى برهاناً قطعياً.'],
   note:status==='formal-scheme-valid-source-semantics-unverified'?'المخططات المنطقية المدعومة صحيحة شكلياً؛ لكن لا يزال يلزم التحقق من أن النصوص والمقدمات تمثل هذه الصيغ فعلاً.':status==='invalid-formal-inference'?'الاشتقاق يحتوي خطوة لا تطابق قاعدة الاستدلال المعلنة.':status==='traceable-deduction-needs-formal-review'?'مقدمات مرتبطة بمصادر وخطوات معلنة؛ لكن الفحص الصوري غير مكتمل أو يتضمن قواعد غير مدعومة.':'لا يوجد برهان مكتمل؛ النتيجة استدلال غير قطعي أو أن سلسلة الاشتقاق غير مكتملة.'};
}
function auditClaims(analyses,indexes){(analyses||[]).forEach(function(a){(a.claims||[]).forEach(function(c){c.inferenceAudit=audit(c.inference,indexes);});});return analyses;}
return {audit:audit,auditClaims:auditClaims,RULES:RULES,formalCheck:formalCheck,formulaKey:formulaKey};
}));
