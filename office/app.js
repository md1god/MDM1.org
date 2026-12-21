let D = {
  agents:[], providerConfig:{}, knowledgeFiles:[], exports:[], auditLog:[], sandboxFiles:[], playbooks:[], snapshots:[], memoryStats:{totalMemories:0,byAgent:{}},
  outgoingWebhooks:{}, telegramEnabled:false,
  state:{ directChats:{}, teamChat:[], tasks:[], approvals:[], webhooks:[], usageStats:{totalTokens:0,totalCostUsd:0,byAgent:{}}, meetingActive:false, meetingAttendees:[], internalMemos:[], kpiReviews:[], financialLedger:[], schedules:[], gamification:{}, customers:[], votes:[], emergencyMode:false, incidents:[], simulations:[], requestLedger:[], approvalUndo:[], sopPacks:[] }
};
let selectedAgentId = null;
let geminiChat = false;
let assistantSession = null;
let assistantSessions = [];
let auditSearchTimer = null;
let staffQuery = '';
let staffSearchReady = false;
let lastPendingApprovalIds = null;
let deepParamsHandled = false;
const BASE_TITLE = document.title;
const SL = { available:'متاح', working:'يعمل', waiting_approval:'ينتظر موافقة', offline:'غير متصل' };
const ROOMS = [
  { id:'exec-hr', title:'👑 الإدارة التنفيذية والموارد البشرية', zones:['executive','hr-training'] },
  { id:'fin-sec', title:'💰 قسم المالية والأمان', zones:['finance-security'] },
  { id:'mkt', title:'📣 التسويق والمحتوى والإبداع', zones:['marketing'] },
  { id:'sales-support', title:'🤝 المبيعات وخدمة العملاء', zones:['sales-support'] },
  { id:'res-eng', title:'🌐 مختبر البحث والخبراء والمطورين', zones:['research-lab','engineering-audit'] },
  { id:'legal', title:'⚖️ الشؤون القانونية والامتثال', zones:['legal'] }
];
const VP = { 'general-manager':{pitch:1.16,rate:1.02}, 'content-creator':{pitch:1.05,rate:1.08}, 'sales-customer-success':{pitch:1.08,rate:1.04}, 'hr-manager':{pitch:1.15,rate:1}, 'ai-trainer':{pitch:1.1,rate:1.05}, 'executive-assistant':{pitch:1.2,rate:1.08}, 'accountant':{pitch:1.05,rate:.96}, 'marketing-lead':{pitch:.95,rate:1.08}, 'security-officer':{pitch:.8,rate:.94}, 'web-research-team':{pitch:1,rate:1.05}, 'auditors-experts-devs':{pitch:.88,rate:1}, 'legal-accountant':{pitch:1,rate:.95}, 'legal-advisor':{pitch:.9,rate:1} };

async function api(u,o={}){const r=await fetch(u,{headers:{'Content-Type':'application/json'},...o});const d=await r.json();if(!r.ok)throw new Error(d.error||'Request failed');return d}
/* Unified safe-escaping helpers (office/office-sanitize.js). Local fallbacks keep
   app.js working standalone; both escape the same set of characters. */
function esc(s){if(window.MDM1Sanitize&&window.MDM1Sanitize.esc)return window.MDM1Sanitize.esc(s);return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')}
const escAttr=esc;
/* Safe inside a double-quoted HTML attribute whose value also contains a
   single-quoted JavaScript string. HTML-escape first, then JS-escape. */
function jsAttr(s){if(window.MDM1Sanitize&&window.MDM1Sanitize.jsAttr)return window.MDM1Sanitize.jsAttr(s);return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/\r|\n/g,' ')}
function safeUrl(u){if(window.MDM1Sanitize&&window.MDM1Sanitize.safeUrl)return window.MDM1Sanitize.safeUrl(u);return /^https:\/\//i.test(String(u||''))||/^http:\/\/(?:[^@\s]+\.)?onion(?:[:\/]|$)/i.test(String(u||''))?String(u||''):''}
function sanitizeHtml(h){if(window.MDM1Sanitize&&window.MDM1Sanitize.sanitizeHtml)return window.MDM1Sanitize.sanitizeHtml(h);return esc(h)}
const activeTab=()=>document.querySelector('.nav-item.active')?.dataset.tab||'today';

async function bootstrap(){
  const prevIds=lastPendingApprovalIds||new Set((D.state.approvals||[]).filter(a=>a.status==='pending').map(a=>a.id));
  D=await api('/api/bootstrap');
  try{await api('/api/payments/events');}catch(e){/* Stripe sync needs Google auth and a deployed relay; never block Office startup. */}
  if((D.state.paymentEventIds||[]).length) D=await api('/api/bootstrap');
  if(!selectedAgentId&&D.agents.length)selectedAgentId=D.agents[0].id;
  notifyNewApprovals(prevIds);
  renderGlobal();renderActiveTab(activeTab());
  if(!staffSearchReady){
    staffSearchReady=true;
    clearAutofilledStaffSearch();
    /* Chrome can restore an old form value a tick after the first render.
       Clear it too, unless the owner has already focused the field to type. */
    setTimeout(clearAutofilledStaffSearch,0);
  }
  handleDeepParams();
  renderOfficeV2();
  try{const s=await api('/api/assistant/session');assistantSessions=Array.isArray(s.sessions)?s.sessions:[];if(s.session)assistantSession=s.session;if(activeTab()==='chat')renderAssistantChat();}catch(e){}
}
/* The runtime reports when a provider's real chat health changes (e.g. Zen
   lists models but CORS blocks generation). Refresh the badge/status from the
   new truth without reloading the whole app. */
window.addEventListener('mdm1-provider-change',()=>{bootstrap().catch(e=>console.warn('provider refresh',e))});
window.addEventListener('mdm1-vault-change',()=>{bootstrap().catch(e=>console.warn('vault refresh',e))});

function officeRelay(action,payload){
  if(!window.MDM1Auth||typeof window.MDM1Auth.relay!=='function')return Promise.reject(new Error('اربط حساب Google أولاً.'));
  return window.MDM1Auth.relay(action,payload||{});
}
function officeV2Status(){try{return window.MDM1Auth&&typeof window.MDM1Auth.status==='function'?window.MDM1Auth.status():{};}catch(e){return {};}}
function renderOfficeV2(){
  const s=officeV2Status(),onboarding=document.getElementById('officeV2Onboarding'),cards=document.getElementById('officeV2Connections');if(!onboarding||!cards)return;
  const google=Boolean(s.googleReady),vault=Boolean(window.MDM1Office&&window.MDM1Office.vault&&window.MDM1Office.vault.status&&window.MDM1Office.vault.status().exists);onboarding.style.display='block';
  onboarding.innerHTML=`<h3>🚀 ابدأ هنا — Office Workspace v2</h3><p style="font-size:12px;color:var(--muted)">خطوة واحدة في كل مرة. لا ننفّذ نشرًا أو شراءً تلقائيًا، ولا نعتبر عرضًا أو عودة من Stripe دخلاً.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primary" id="officeV2GoogleBtn">${google?'✅ Google مرتبط':'🔵 ربط حساب Google'}</button><button class="btn btn-secondary" id="officeV2ConnectBtn">🔌 فتح مركز الربط</button><button class="btn btn-secondary" id="officeV2ProductBtn">🛒 فتح عرض PageFoundry</button></div><div style="font-size:12px;margin-top:8px;color:var(--muted)">${google?'الخطوة التالية: خزنة المفاتيح ثم Stripe من مركز الربط.':'ابدأ بحساب Google؛ هوية الحساب مطلوبة للمزامنة وسجل المعاملات.'}</div>`;
  cards.innerHTML=[['Google Workspace',google?'متصل — هوية Google موثقة':'غير متصل','زر الربط يفتح حسابات Google المتاحة في متصفحك.'],['خزنة مزودي النماذج',vault?'منشأة محلياً':'تحتاج إعداداً','المفاتيح تبقى في الخزنة ولا تُكتب في ملفات الموقع.'],['Stripe / PageFoundry','يحتاج إعداد server-side','اضبط الأسرار في Supabase ولا تضعها في static files.'],['الموصلات الرسمية','موافقة قبل الإرسال','Meta وTelegram وموصلات MCP تبقى gated.']].map(x=>`<div class="webhook-card"><strong>${esc(x[0])}</strong><div style="margin:5px 0;color:var(--cyan)">${esc(x[1])}</div><small style="color:var(--muted)">${esc(x[2])}</small></div>`).join('');
  const g=document.getElementById('officeV2GoogleBtn');if(g)g.onclick=()=>{if(!google&&window.MDM1Auth?.signInWithGoogle)window.MDM1Auth.signInWithGoogle();};
  const c=document.getElementById('officeV2ConnectBtn');if(c)c.onclick=()=>{switchTab('integrations');window.MDM1Office?.openConnectionPanel?.();};
  const p=document.getElementById('officeV2ProductBtn');if(p)p.onclick=()=>{window.location.href='../apps/madar-flatfile-studio.html';};
  const open=document.getElementById('openOfficeV2StartBtn');if(open)open.onclick=()=>{switchTab('today');document.getElementById('officeV2Onboarding')?.scrollIntoView({behavior:'smooth'});};
  const ledger=document.getElementById('officeV2Transactions');if(ledger&&google){ledger.textContent='جارٍ تحميل السجل…';officeRelay('stripe_transactions').then(r=>{const rows=r.transactions||[];ledger.innerHTML=rows.length?rows.map(t=>`<div class="approval-card"><strong>${esc(t.product_id)}</strong><span>${esc(t.status)} · ${esc(t.currency||'usd')} ${t.amount_total==null?'':(Number(t.amount_total)/100).toFixed(2)}</span><small>${esc(t.created_at||'')}</small></div>`).join(''):'لا توجد معاملات مسجلة بعد.';}).catch(e=>{ledger.textContent='تعذر تحميل سجل المعاملات: '+e.message;});}
  const q=new URLSearchParams(location.search);if(q.get('start')==='checkout'&&!window.__officeV2CheckoutStarted){window.__officeV2CheckoutStarted=true;setTimeout(startPageFoundryCheckout,400);}
}
async function startPageFoundryCheckout(){try{if(!officeV2Status().googleReady){if(!window.MDM1Auth?.signInWithGoogle)throw new Error('اربط حساب Google من معالج البدء أولاً.');await window.MDM1Auth.signInWithGoogle();return;}const r=await officeRelay('stripe_checkout',{origin:location.origin});if(!r.checkoutUrl)throw new Error('لم يتم إنشاء جلسة Stripe.');location.href=r.checkoutUrl;}catch(e){alert('تعذر بدء الدفع: '+e.message+'\n\nيجب ضبط Stripe في Supabase أولاً إذا ظهر أن الإعداد غير مكتمل.');}}

/* ── Optional approval beep (toggle in the sidebar, remembered per browser) ── */
function lsGet(k,d){try{const v=localStorage.getItem(k);return v===null?d:v}catch(e){return d}}
function lsSet(k,v){try{localStorage.setItem(k,v)}catch(e){}}
let approvalAudioCtx=null;
function playApprovalBeep(){
  if(lsGet('office.approvalSound','1')!=='1')return;
  try{
    approvalAudioCtx=approvalAudioCtx||new (window.AudioContext||window.webkitAudioContext)();
    const o=approvalAudioCtx.createOscillator(), g=approvalAudioCtx.createGain(), t=approvalAudioCtx.currentTime;
    o.type='sine';o.frequency.setValueAtTime(880,t);o.frequency.setValueAtTime(1175,t+.12);
    g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.12,t+.02);g.gain.exponentialRampToValueAtTime(.0001,t+.3);
    o.connect(g);g.connect(approvalAudioCtx.destination);o.start(t);o.stop(t+.32);
  }catch(e){}
}
(function(){
  const t=document.getElementById('approvalSoundToggle');if(!t)return;
  t.checked=lsGet('office.approvalSound','1')==='1';
  t.addEventListener('change',()=>{lsSet('office.approvalSound',t.checked?'1':'0');if(t.checked)playApprovalBeep()});
})();

/* ── Backup reminder: office data lives in this browser, so remind when the
      newest encrypted snapshot is older than 7 days (snooze: 3 days). ── */
const BACKUP_MAX_AGE_DAYS=7, BACKUP_SNOOZE_DAYS=3;
function renderBackupReminder(){
  const el=document.getElementById('backupReminder');if(!el)return;
  const snaps=D.snapshots||[], st=D.state||{};
  const hasData=(st.tasks||[]).length||(st.customers||[]).length||(st.financialLedger||[]).length||(st.internalMemos||[]).length||(D.memoryStats&&D.memoryStats.totalMemories>0);
  const newest=snaps.reduce((m,x)=>Math.max(m,Date.parse(x.createdAt)||0),0);
  const days=newest?Math.floor((Date.now()-newest)/86400000):null;
  const due=(newest?days>=BACKUP_MAX_AGE_DAYS:Boolean(hasData));
  const snoozed=Number(lsGet('office.backupSnoozeUntil','0'))>Date.now();
  if(!due||snoozed){el.classList.add('hidden');el.innerHTML='';return;}
  el.classList.remove('hidden');
  el.innerHTML=`<span>💾 ${newest?`آخر نسخة احتياطية مشفّرة كانت قبل ${days} يوم.`:'لا توجد نسخة احتياطية مشفّرة بعد.'} بيانات المكتب محفوظة في هذا المتصفح فقط؛ لو اتمسحت بيانات الموقع تضيع.</span><button type="button" class="btn btn-primary" id="backupNowBtn">إنشاء نسخة الآن</button><button type="button" class="btn btn-secondary" id="backupLaterBtn">ذكّرني بعد ${BACKUP_SNOOZE_DAYS} أيام</button>`;
  document.getElementById('backupNowBtn').onclick=()=>{switchTab('snapshots');document.getElementById('snapLabel')?.focus()};
  document.getElementById('backupLaterBtn').onclick=()=>{lsSet('office.backupSnoozeUntil',String(Date.now()+BACKUP_SNOOZE_DAYS*86400000));renderBackupReminder()};
}

/* PWA shortcuts and Web Share Target land here. The portal shortcut no longer
   points at portal.html without its required token: it opens the CRM panel. */
function handleDeepParams(){
  if(deepParamsHandled)return;
  const p=new URLSearchParams(location.search);
  const tab=p.get('tab');
  if(tab){const b=[...document.querySelectorAll('.nav-item')].find(x=>x.dataset.tab===tab);if(b)b.click();}
  const shared=[p.get('text'),p.get('url'),p.get('title')].filter(Boolean).map(String).join(' ').trim();
  if(shared){
    const mode=[...document.querySelectorAll('.mode-btn')].find(x=>x.dataset.chatmode==='assistant');
    if(mode)mode.click();
    const inp=document.getElementById('assistantChatInput');
    if(inp){inp.value=shared.slice(0,2000);inp.focus();}
  }
  deepParamsHandled=true;
}

/* Service-worker notification clicks ask the open window to switch tabs in
   place (no reload, no second unlock). Deep links (?tab=) cover the closed
   case through handleDeepParams above. */
window.addEventListener('message',e=>{
  try{
    if(e.data&&e.data.type==='mdm1-office-open-tab'){
      const t=String(e.data.tab||'today').replace(/[^a-z0-9-]/gi,'')||'today';
      switchTab(t);
    }
  }catch(_){}
});

function notifyNewApprovals(prevIds){
  const pending=(D.state.approvals||[]).filter(a=>a.status==='pending');
  const fresh=pending.filter(a=>lastPendingApprovalIds&&!prevIds.has(a.id));
  lastPendingApprovalIds=new Set(pending.map(a=>a.id));
  if(fresh.length){
    document.title=`(${fresh.length}) ⏳ ${BASE_TITLE}`;
    try{window.MDM1Office?.showToast?.(`⏳ ${fresh.length} موافقة جديدة`,'info')}catch(e){}
    playApprovalBeep();
    if('Notification' in window&&Notification.permission==='granted'){
      fresh.forEach(a=>{
        const opts={body:String(a.agentName||'')+' — '+String(a.title||''),icon:'./icon-512.webp',badge:'./icon-512.webp',tag:'approval-'+String(a.id||''),data:{url:'/office/?tab=approvals',tab:'approvals'}};
        const pageNotify=()=>{const n=new Notification('⏳ موافقة جديدة',opts);n.onclick=()=>{try{window.focus()}catch(e){}switchTab('approvals')};};
        try{
          if(navigator.serviceWorker&&navigator.serviceWorker.getRegistration){
            navigator.serviceWorker.getRegistration().then(reg=>{if(reg&&reg.showNotification)reg.showNotification('⏳ موافقة جديدة',opts);else pageNotify()}).catch(()=>{try{pageNotify()}catch(e){}});
          }else pageNotify();
        }catch(e){}
      });
    }
  }else if(document.visibilityState==='visible')document.title=BASE_TITLE;
}

function renderGlobal(){
  renderTopBadges();renderStats();populateSelects();renderBackupReminder();
  const input=document.getElementById('staffSearchInput');if(input&&input.value!==staffQuery)input.value=staffQuery;
}

async function renderCloudMonitor(){
  const summary=document.getElementById('cloudMonitorSummary');
  const list=document.getElementById('cloudMonitorTasks');
  if(!summary||!list)return;
  summary.innerHTML='<div style="color:var(--muted);font-size:12px">جارٍ جلب حالة العامل السحابي...</div>';
  try{
    const m=await window.MDM1Office.cloudMonitor();
    const run=m.lastRun||{};
    const scheduled=m.lastScheduledRun||null;
    const c=m.counts||{};
    const fmtWhen=v=>v?new Date(v).toLocaleString('ar'):'—';
    const stateLabel=r=>!r?'—':(r.status==='completed'
      ?({success:'✅ ناجح',failure:'❌ فاشل'}[r.conclusion]||('⚠️ '+esc(r.conclusion||'غير معروف')))
      :(r.status==='in_progress'?'⏳ قيد التشغيل':esc(r.status||'—')));
    const eventLabel=run.event==='schedule'?'تشغيل تلقائي':(run.event==='workflow_dispatch'?'تشغيل يدوي':(run.event||'—'));
    const runLabel=stateLabel(run);
    /* A workflow with no schedule trigger cannot have a scheduled run: say that
       instead of implying a scheduled job is silently missing. */
    const scheduledLabel=(m.errors&&m.errors.runs)
      ? 'تعذر قراءة تقرير التشغيل: '+esc(m.errors.runs)
      : (scheduled ? stateLabel(scheduled)+(scheduled.conclusion==='failure'&&m.failStale?' (قديم)':'') : 'لا يعمل تلقائيًا — تشغيل يدوي فقط');
    const scheduledAt=scheduled&&scheduled.createdAt?fmtWhen(scheduled.createdAt):'';
    const doctor=m.lastDoctorRun||null;
    const doctorLabel=doctor?stateLabel(doctor):'لم يسجل تشغيل الطبيب بعد';
    const doctorAt=doctor?fmtWhen(doctor.createdAt):'—';
    const doctorEvent=doctor&&doctor.event==='schedule'?'تلقائي':(doctor&&doctor.event==='workflow_dispatch'?'يدوي':'—');
    const doctorLink=doctor&&doctor.htmlUrl?'<a href="'+esc(doctor.htmlUrl)+'" target="_blank" rel="noopener noreferrer" style="font-size:11px">فتح تشغيل الطبيب</a>':'';
    const doctorError=m.errors&&m.errors.doctorRuns?'<div style="font-size:11px;color:#ff9b9b">'+esc(m.errors.doctorRuns)+'</div>':'';
    const okRun=m.lastOkRun||null, failRun=m.lastFailRun||null;
    const staleNote=m.failStale
      ? `<div style="grid-column:1/-1;font-size:12px;color:#fcd34d">⚠️ آخر فشل مسجّل أقدم من 24 ساعة ولا يوجد نجاح بعده؛ يُعرض كسجل تاريخي وليس كحالة حالية.</div>`
      : '';
    const failWhy=failRun&&failRun.failureReason?`<div style="font-size:11px;color:#ff9b9b">سبب آخر فشل: ${esc(failRun.failureReason)}</div>`:'';
    const night=m.nightShift;
    const nightLine=night
      ? `✅ تقرير محفوظ — ${esc(fmtWhen(night.updatedAt))}`
      : 'لا يوجد تقرير ليلي محفوظ على هذه النسخة (يُكتب في فرع shift/log).';
    const shift=m.shiftAgent||{};
    const shiftState=shift.ok?'🟢 متصل الآن':'🔴 تعذر الاتصال';
    const shiftCaps=[
      'AI '+(shift.ai?'مهيأ':'غير مهيأ'),
      'Telegram '+(shift.telegram?'مهيأ':'غير مهيأ'),
      'إشعارات Telegram '+(shift.telegramNotify?'مفعلة':'غير مفعلة'),
      'بريد Sitecheck '+(shift.sitecheckEmail?'مهيأ':'غير مهيأ')
    ].join(' · ');
    const shiftError=shift.error?'<div style="font-size:11px;color:#ff9b9b">'+esc(shift.error)+'</div>':'';
    const shiftStats=shift.stats||{};
    const shiftMetrics=shift.summaryOk
      ? `الفرص ${Number(shiftStats.leads)||0} · تنتظر الموافقة ${Number(shiftStats.needsOwner)||0} · معتمدة بالطابور ${Number(shiftStats.queued)||0} · مسودات البريد ${Number(shiftStats.emailsDrafted)||0} · المواقع ${Number(shiftStats.sites)||0} · الفحوص ${Number(shiftStats.checks)||0}`
      : 'ملخص النشاط غير متاح';
    const scout=shift.lastScout;
    const scoutLine=scout
      ? `آخر بحث: ${fmtWhen(scout.at)} · نتائج ${Number(scout.found)||0} · مسودات ${Number(scout.drafted)||0} · تنتظر قرارك ${Number(scout.needsOwner)||0}${scout.hasErrors?' · توجد أخطاء':''}`
      : 'لا توجد جولة بحث مسجلة بعد';
    const summaryError=shift.summaryError?'<div style="font-size:11px;color:#ff9b9b">'+esc(shift.summaryError)+'</div>':'';
    summary.innerHTML=`<div style="display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">
      <div><small style="color:var(--muted)">حالة آخر تشغيل للعامل</small><div style="font-weight:700">${runLabel}</div><div style="font-size:11px;color:var(--muted)">${esc(eventLabel)} · ${esc(fmtWhen(run.createdAt))}</div></div>
      <div><small style="color:var(--muted)">آخر نجاح</small><div style="font-weight:700">${okRun?'✅ ناجح':'—'}</div><div style="font-size:11px;color:var(--muted)">${esc(okRun?fmtWhen(okRun.createdAt):'لا يوجد')}</div></div>
      <div><small style="color:var(--muted)">آخر فشل</small><div style="font-weight:700">${failRun?('❌ فاشل'+(m.failStale?' (قديم)':'')):'لا يوجد'}</div><div style="font-size:11px;color:var(--muted)">${esc(failRun?fmtWhen(failRun.createdAt):'—')}</div>${failWhy}</div>
      <div><small style="color:var(--muted)">التشغيل التلقائي لطابور المكتب</small><div style="font-weight:700">${scheduledLabel}</div><div style="font-size:11px;color:var(--muted)">${esc(scheduledAt)}</div></div>
      <div><small style="color:var(--muted)">طبيب الأخطاء (Code Scanning)</small><div style="font-weight:700">${doctorLabel}</div><div style="font-size:11px;color:var(--muted)">${esc(doctorEvent)} · ${esc(doctorAt)}</div>${doctorError}${doctorLink}</div>
      <div><small style="color:var(--muted)">عامل Shift Agent السحابي</small><div style="font-weight:700">${shiftState}</div><div style="font-size:11px;color:var(--muted)">Cron مضبوط كل 15 دقيقة · فحص حي: ${esc(fmtWhen(shift.checkedAt))}</div><div style="font-size:11px;margin-top:3px">${esc(shiftCaps)}</div><div style="font-size:11px;margin-top:4px">${esc(shiftMetrics)}</div><div style="font-size:11px;color:var(--muted);margin-top:3px">${esc(scoutLine)}</div>${shiftError}${summaryError}<div><a href="https://shift-agent.dido599999.workers.dev/health" target="_blank" rel="noopener noreferrer" style="font-size:11px">فحص الخدمة</a> · <a href="https://shift-agent.dido599999.workers.dev/public-summary" target="_blank" rel="noopener noreferrer" style="font-size:11px">ملخص النشاط</a></div></div>
      <div><small style="color:var(--muted)">المهام</small><div>منتظرة ${esc(c.pending||0)} · قيد التنفيذ ${esc(c.running||0)} · بانتظار مراجعة المدير ${esc(c.needs_review||0)} · معتمدة/منفذة ${esc(c.done||0)} · فاشلة ${esc(c.failed||0)}</div><small style="color:var(--muted);font-size:11px">انتهاء العامل لا يعني الاعتماد: المسودة بحالة needs_review تنتظر قرارك.</small></div>
      <div><small style="color:var(--muted)">آخر مزامنة</small><div>${esc(m.lastSyncAt?fmtWhen(m.lastSyncAt):'—')}</div></div>
      <div><small style="color:var(--muted)">الوردية الليلية</small><div style="font-size:12px">${nightLine}</div></div>
      <div style="grid-column:1/-1"><small style="color:var(--muted)">المزود والنموذج</small><div>${esc(m.providerLabel||'لا توجد نتيجة بعد')}</div></div>
    </div>${staleNote}`;
    const tasks=Array.isArray(m.tasks)?m.tasks:[];
    list.innerHTML=tasks.length?tasks.slice(0,30).map(t=>{
      const r=t.result||{};
      const queueStatus=String(t.status||'').toLowerCase(), taskStatus=String(r.taskStatus||'').toLowerCase();
      const status=(taskStatus==='failed'||/fail|error/.test(queueStatus))?'فاشلة':
        (/^(done|complete|completed)$/.test(queueStatus)?(taskStatus==='needs_review'?'بانتظار مراجعة المدير':'معتمدة/منفذة'):
        (/^(running|working|claimed|in_progress)$/.test(queueStatus)?'قيد التنفيذ':'منتظرة'));
      const reason=r.error||r.note||'';
      const when=t.completed_at||r.completedAt||t.updated_at||t.created_at;
      return `<div class="approval-item" style="display:block;padding:10px;margin-bottom:8px">
        <div style="display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap"><strong>${esc(t.title||t.taskRef||t.id)}</strong><span>${status}</span></div>
        <div style="font-size:12px;color:var(--muted);margin-top:4px">${esc(r.provider||'—')} / ${esc(r.model||'—')} · محاولات ${esc(t.attempts||0)} · ${esc(when?new Date(when).toLocaleString('ar'):'—')}</div>
        ${r.completedAt?`<div style="font-size:11px;color:var(--muted);margin-top:2px">أنجزها العامل: ${esc(new Date(r.completedAt).toLocaleString('ar'))}</div>`:''}
        ${reason?`<div style="font-size:12px;color:#ff9b9b;margin-top:4px">${esc(reason)}</div>`:''}
      </div>`;
    }).join(''):'<div style="color:var(--muted);font-size:12px">لا توجد مهام في طابور العامل لهذا الحساب.</div>';
  }catch(e){
    summary.innerHTML=`<div style="color:#ff9b9b;font-size:12px">تعذّر جلب حالة العامل: ${esc(e&&e.message||e)}</div>`;
    list.innerHTML='';
  }
}
document.getElementById('refreshCloudMonitorBtn')?.addEventListener('click',renderCloudMonitor);

const TAB_RENDERERS={
  tools:[renderPermissions],
  today:[renderTodayHome],
  office:[renderToday,renderOfficeRooms,renderTasks,renderWorkingTeam],
  chat:[renderChatAgentsList,renderDirectChat,renderTeamChat,renderAssistantChat,renderRequestLedger],
  approvals:[renderApprovals,renderHighRiskApprovals],
  votes:[renderVotes],crm:[renderCRM],kpi:[renderKPI,renderAgentBenchmarks,renderDecisionLog],memos:[renderMemos],
  pnl:[renderPnL],scheduler:[renderSchedules],knowledge:[renderKnowledge],sandbox:[renderSandbox],
  org:[renderOrgChart],audit:[renderAuditCost],integrations:[renderIntegrations],ai:[renderAiCenter],simulator:[renderSimulations],
  playbooks:[renderPlaybooks],snapshots:[renderSnapshots],incident:[renderIncidents],assistant:[renderAssistantChat],cloud:[renderCloudMonitor],
  growth:[renderSocialGrowth]
};
function renderActiveTab(t){(TAB_RENDERERS[t]||[]).forEach(fn=>{try{fn()}catch(e){console.warn('render %s',t,e)}})}

function renderAll(){renderGlobal();Object.keys(TAB_RENDERERS).forEach(renderActiveTab)}

const PROVIDER_NAMES={zen:'OpenCode Zen','opencode-zen':'OpenCode Zen',local:'محلي','opencode-local':'محلي',groq:'Groq',openrouter:'OpenRouter',openai:'OpenAI',gemini:'Google Gemini',cloud:'سحابي',demo:'بدون نموذج'};
function rankLabel(t){return (!t||t==='موظف تنفيذي')?'موظف أساسي':t}
function providerName(p){const k=String(p||'').toLowerCase();return PROVIDER_NAMES[k]||(k?k.charAt(0).toUpperCase()+k.slice(1):'نموذج');}
function renderTopBadges(){
  const c=D.providerConfig||{}, st=D.providerStatus||{}, b=document.getElementById('providerBadge');
  const vault=st.vault||{}, locked=Boolean(vault.needsUnlock||vault.locked);
  const quick=Boolean(st.local&&st.local.quick)&&(!st.hasKey||c.provider==='local');
  const configured=Boolean(st.configured||c.configured||st.hasKey||c.hasKey);
  const live=Boolean(st.hasLiveResponse||c.hasLiveResponse)&&!locked&&!quick;
  const degraded=configured&&!live;
  b.className='provider-badge '+(locked||quick?'offline':degraded?'warn':live?'live':'offline');
  b.textContent=locked?'🔒 الخزنة مقفلة — افتحها':quick?'🟡 سريع (بدون نموذج محلي)':degraded?`🟠 ${providerName(c.provider||st.provider)} · مفتاح محفوظ، لم تُختبر استجابة حية`:live?`🟢 ${providerName(c.provider||st.provider)} · ${c.model||st.model||'تلقائي'}`:'🔴 غير متصل — أضف API';
  b.title=locked?'الخزنة مقفلة — مفاتيحك محفوظة مشفّرة.':quick?'الوضع السريع الآمن يعمل محلياً دون خادم.':degraded
    ? `المزود: ${providerName(c.provider||st.provider)}\nيوجد إعداد أو مفتاح، لكن لم تُسجّل استجابة ناجحة بعد. افتح 🔌 الاتصال واستخدم «اختبار الاتصال»، ثم أرسل سؤالاً قصيراً للتحقق.`
    : live
    ? `المزود: ${providerName(c.provider||st.provider)}\nالنموذج: ${c.model||st.model||'-'}\nاضغط لفتح إعدادات الاتصال.`
    : (st.lastError||'لا يوجد اتصال حي بنموذج. اضغط لفتح 🔑 إضافة API.');
  b.onclick=()=>{if(locked&&window.MDM1Office&&window.MDM1Office.showVaultGate)window.MDM1Office.showVaultGate();else window.MDM1Office&&window.MDM1Office.openConnectionPanel&&window.MDM1Office.openConnectionPanel({focus:'api'});};
  const vb=document.getElementById('vaultBadge');
  if(vb){vb.textContent=locked?'🔒 مقفلة':vault.exists?(vault.unlocked?'🔐 مفتوحة':'🔐 محفوظة'):'🔐 بلا خزنة';vb.className='provider-badge '+(vault.exists?'live':'offline');vb.onclick=b.onclick;}
  const u=D.state.usageStats||{totalTokens:0,totalCostUsd:0};
  document.getElementById('costBadge').textContent=`🪙 ${u.totalTokens} tok | $${Number(u.totalCostUsd||0).toFixed(4)}`;
  document.getElementById('ragBadge').textContent=`🧠 ${(D.memoryStats&&D.memoryStats.totalMemories)||0} ذكرى`;
  document.getElementById('emergencyBanner').classList.toggle('hidden', !D.state.emergencyMode);
  renderProviderNotice(live, st, locked);
}

function renderProviderNotice(live, st, locked){
  const el=document.getElementById('providerNotice'); if(!el)return;
  if(live||locked){if(locked){el.classList.remove('hidden');el.innerHTML='<span>🔐 مفاتيحك محفوظة في خزنة مشفّرة وهي مقفلة الآن. افتح الخزنة لتفعيل المزودين.</span><button type="button" class="btn btn-primary" id="noticeVaultBtn">🔓 فتح الخزنة</button>';const vb=document.getElementById('noticeVaultBtn');if(vb)vb.onclick=()=>window.MDM1Office&&window.MDM1Office.showVaultGate&&window.MDM1Office.showVaultGate();}else{el.classList.add('hidden');el.innerHTML='';}return;}
  el.classList.remove('hidden');
  const configured=Boolean((st&&st.configured)||(st&&st.hasKey));
  el.innerHTML=configured
    ? '<span>⚠️ يوجد إعداد لمزود، لكن لم تُسجّل استجابة حية ناجحة بعد. اختبر الاتصال ثم أرسل سؤالاً قصيراً؛ لن تُعرض إجابة fallback كنموذج حقيقي.</span><button type="button" class="btn btn-primary" id="noticeApiBtn">🔌 فحص الاتصال</button>'
    : '<span>⚠️ لا يوجد اتصال حي بنموذج، فلن ترد الموظفات بذكاء. أضف مفتاحك أنت (Zen / Groq / OpenRouter) أو شغّل النموذج المحلي WebGPU. مفاتيحك أنت فقط هي التي تُستخدم.</span><button type="button" class="btn btn-primary" id="noticeApiBtn">🔑 إضافة مفتاحي الآن</button>';
  const btn=document.getElementById('noticeApiBtn');
  if(btn)btn.onclick=()=>window.MDM1Office&&window.MDM1Office.openConnectionPanel&&window.MDM1Office.openConnectionPanel({focus:'api'});
}

function renderStats(){
  const c={available:0,working:0,waiting_approval:0};
  D.agents.forEach(a=>{c[a.status]=(c[a.status]||0)+1});
  const workingTasks=(D.state.tasks||[]).filter(t=>t.status==='working').length;
  document.getElementById('statAvailable').textContent=c.available;
  document.getElementById('statWorking').textContent=c.working||workingTasks;
  document.getElementById('statWaiting').textContent=c.waiting_approval;
  document.getElementById('statOffline').textContent=c.offline||0;
  const pendingCount=D.state.approvals.filter(a=>a.status==='pending').length;
  document.getElementById('pendingCountBadge').textContent=pendingCount;
  document.getElementById('memoCountBadge').textContent=(D.state.internalMemos||[]).filter(m=>m.read!==true).length;
  const mobBadge=document.getElementById('mobileApprovalBadge');if(mobBadge){mobBadge.textContent=pendingCount;mobBadge.style.display=pendingCount?'':'none';}
}

/* The browser (or a password manager) can refill #staffSearchInput with an old
   snapshot label while no one is typing. That value is not a search request —
   it made all five rooms show "no matching employees" even though the roster
   was loaded. Ignore unfocused input events and clear restored values at boot. */
function clearAutofilledStaffSearch(){
  const input=document.getElementById('staffSearchInput');
  if(!input||!staffSearchReady||document.activeElement===input)return;
  if(input.value||staffQuery){input.value='';staffQuery='';renderOfficeRooms()}
}

function renderOfficeRooms(){
  const mb=document.getElementById('meetingRoomBox'), ma=document.getElementById('meetingAvatars'), att=D.state.meetingAttendees||[];
  const q=staffQuery.trim().toLowerCase();
  const hit=a=>!q||(String(a.name||'')+' '+String(a.department||'')+' '+String(a.id||'')+' '+String(a.zone||'')).toLowerCase().includes(q);
  if(D.state.meetingActive&&att.length){mb.classList.remove('hidden');ma.innerHTML=att.map(id=>D.agents.find(a=>a.id===id)).filter(Boolean).filter(hit).map(a=>`<div class="meeting-seat" data-agent-id="${escAttr(a.id)}"><span style="font-size:20px">${esc(a.avatar)}</span><div><strong style="font-size:12px">${esc(a.name)}</strong><div style="font-size:10px;color:#67e8f9">في الاجتماع...</div></div></div>`).join('');}
  else mb.classList.add('hidden');
  document.getElementById('officeRooms').innerHTML=ROOMS.map(room=>{
    const ag=D.agents.filter(a=>room.zones.includes(a.zone)&&hit(a));
    return `<div class="office-room"><div class="room-title">${esc(room.title)}</div><div class="room-desks">${ag.map(a=>{
      const g=a.gamification||{points:0,rankTitle:'موظف أساسي'};
      return `<div class="desk-card" data-agent-id="${escAttr(a.id)}"><div class="desk-top"><div class="desk-avatar">${esc(a.avatar)}</div><span class="status-pill"><i class="dot ${escAttr(a.status)}"></i> ${esc(SL[a.status]||a.status)}</span></div><strong style="font-size:13px">${esc(a.name)}</strong><div style="font-size:11px;color:var(--cyan)">${esc(a.department||'')}</div><div class="rank-badge">🏆 ${esc(rankLabel(g.rankTitle))} (${esc(g.points)}ن) • 🧠 ${esc(a.memoryCount||0)}</div>${a.bubble?`<div class="speech-bubble">💬 ${esc(a.bubble)}</div>`:''}</div>`;
    }).join('')||'<div class="approval-card">لا يوجد موظفون مطابقون للبحث.</div>'}</div></div>`;
  }).join('');
}

async function endMeeting(){await api('/api/meeting/end',{method:'POST'});await bootstrap()}

const TASK_STATUS_LABEL={queued:'في الطابور',working:'قيد التنفيذ',done:'منجز',needs_review:'يحتاج مراجعة',failed:'فشل'};

function renderToday(){
  const el=document.getElementById('todayCommandCenter'); if(!el)return;
  const st=D.state||{}, tasks=st.tasks||[], approvals=st.approvals||[], memos=st.internalMemos||[];
  const pending=approvals.filter(a=>a.status==='pending').length;
  const unread=memos.filter(m=>m.read!==true).length;
  const queued=tasks.filter(t=>t.status==='queued').length;
  const working=tasks.filter(t=>t.status==='working').length;
  const done=tasks.filter(t=>t.status==='done').length;
  const ledger=st.financialLedger||[], cost=Number((st.usageStats||{}).totalCostUsd||0);
  const revenue=ledger.filter(e=>e.type==='revenue').reduce((s,e)=>s+Number(e.amountUsd||0),0);
  const collected=ledger.filter(e=>e.type==='revenue'&&(e.collected===true||e.source==='stripe_webhook'||/webhook Stripe/i.test(String(e.notes||'')))).reduce((s,e)=>s+Number(e.amountUsd||0),0);
  const expense=ledger.filter(e=>e.type==='expense').reduce((s,e)=>s+Number(e.amountUsd||0),0);
  const customers=st.customers||[], prospects=customers.filter(c=>c.stage==='عميل محتمل').length;
  const negotiating=customers.filter(c=>c.stage==='قيد التفاوض').length;
  const approved=approvals.filter(a=>a.status==='approved'&&(a.actionType==='publish_marketing'||a.actionType==='send_message')).length;
  const provider=(document.getElementById('providerBadge')?.textContent||'غير معروف').trim();
  el.innerHTML=`<div class="today-card"><span>🗓️ اليوم</span><strong>${esc(new Date().toLocaleDateString('ar'))}</strong><small>لوحة تشغيل واحدة لكل الأقسام</small></div>
    <button type="button" class="today-card" data-act="switchTab" data-args="'["approvals"]'"><span>⏳ موافقات</span><strong>${pending}</strong><small>${pending?'تحتاج قرارك':'لا يوجد معلّق'}</small></button>
    <button type="button" class="today-card" data-act="switchTab" data-args="'["memos"]'"><span>📨 بريد غير مقروء</span><strong>${unread}</strong><small>${unread?'افتح البريد الداخلي':'كل الرسائل مقروءة'}</small></button>
    <button type="button" class="today-card" data-act="switchTab" data-args="'["chat"]'"><span>🚀 المهام</span><strong>${working+queued}</strong><small>${queued} بالطابور • ${working} قيد التنفيذ • ${done} منجز</small></button>
    <button type="button" class="today-card revenue-funnel-card" data-act="switchTab" data-args="'["crm"]'"><span>🎯 قمع المبيعات</span><strong>${prospects+negotiating} فرصة</strong><small>${prospects} محتمل • ${negotiating} تفاوض • ${approved} معتمد • محصّل مؤكد $${collected.toFixed(2)} من $${revenue.toFixed(2)} مسجّل</small></button>
    <div class="today-card"><span>📊 صافي الفرق الحسابي</span><strong>$${(revenue-expense-cost).toFixed(2)}</strong><small>مسجّل (ليس نقدًا محصلًا): إيراد ${revenue.toFixed(0)} − مصروف ${expense.toFixed(0)} − APIs ${cost.toFixed(2)}</small></div>
    <div class="today-card"><span>🔌 المزود الحي</span><strong style="font-size:13px;">${esc(provider)}</strong><small>الحالة من الاتصال الفعلي لا قيمة افتراضية</small></div>`;
}


/* ── Today: the one home screen (4 things only) ─────────────────────────── */
const TODAY_CLOUD={at:0,shift:null,steward:null,fix:null,loading:false};
const SITE_KIND_LABEL={'title-too-long':'عناوين صفحات أطول من اللازم','h1-count':'صفحات فيها أكثر من عنوان رئيسي','img-without-alt':'صور بلا نص بديل','failed-workflows-24h':'تشغيلات آلية فشلت خلال 24 ساعة','description-missing-or-short':'أوصاف قصيرة تحتاج كتابة','no-canonical':'صفحات بلا رابط أساسي'};
function todayLoadCloud(){
  if(TODAY_CLOUD.loading||Date.now()-TODAY_CLOUD.at<5*60000)return;
  TODAY_CLOUD.loading=true;
  const get=u=>fetch(u+'?t='+Date.now(),{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null);
  Promise.all([get('../data/office-shift.json'),get('../data/site-steward.json'),get('../data/auto-fix-report.json')]).then(([a,b,c])=>{
    TODAY_CLOUD.shift=a;TODAY_CLOUD.steward=b;TODAY_CLOUD.fix=c;TODAY_CLOUD.at=Date.now();TODAY_CLOUD.loading=false;
    if(activeTab()==='today')renderTodayHome(true);
  }).catch(()=>{TODAY_CLOUD.loading=false;});
}
/* ── Central asset status (read-only): live sites + the committed repo report ── */
const ASSET_SITES=[{url:'https://mdm1.org/',label:'mdm1.org'},{url:'https://md1usd.com/',label:'md1usd.com'},{url:'https://mdm1.org/office/',label:'Office'}];
let assetCenterBusy=false, assetCenterAt=0;
function assetTime(iso){try{return iso?new Date(iso).toLocaleString('ar',{dateStyle:'short',timeStyle:'short'}):'';}catch(e){return '';}}
async function renderAssetCenter(force){
  const box=document.getElementById('assetCenterBox'); if(!box||assetCenterBusy)return;
  if(!force&&Date.now()-assetCenterAt<60000&&box.dataset.done==='1')return;
  assetCenterBusy=true; box.textContent='جارٍ الفحص…';
  /* The browser must not call api.github.com: unauthenticated calls answer 403.
     A scheduled workflow collects the repositories into data/asset-status.json. */
  const site=s=>fetch(s.url,{mode:'no-cors',cache:'no-store'}).then(()=>true,()=>false);
  try{
    const siteResults=await Promise.all(ASSET_SITES.map(site));
    let report=null, reportErr='';
    try{
      const r=await fetch('/data/asset-status.json?t='+Date.now(),{cache:'no-store'});
      if(!r.ok)throw new Error('HTTP '+r.status);
      report=await r.json();
    }catch(e){reportErr=e.message;}
    const lines=[];
    lines.push('المواقع: '+ASSET_SITES.map((s,i)=>s.label+(siteResults[i]?' ✅':' ❌ غير متاح')).join(' | '));
    if(report&&Array.isArray(report.repos)&&report.repos.length){
      report.repos.forEach(x=>{
        if(x.error){lines.push('• '+(x.label||x.id)+': ❌ '+x.error);return;}
        const run=(x.runs||[])[0];
        const runTxt=run?((run.conclusion||run.status)+' — '+run.name+' ('+assetTime(run.created_at)+')'):'لا تشغيلات';
        lines.push('• '+(x.label||x.id)+': '+(x.archived?'مؤرشف':'نشط')+' | فرع افتراضي: '+(x.default_branch||'?')+' | Issues/PRs مفتوحة: '+(x.open_issues_count||0)+' | آخر تشغيل: '+runTxt+' | آخر push: '+assetTime(x.pushed_at));
      });
      lines.push('بيانات المستودعات من تقرير آلي (قراءة فقط) آخر تحديث: '+assetTime(report.generated_at)+' — لا يتم نشر أو تعديل أي شيء.');
    }else{
      lines.push('• المستودعات: لا يوجد تقرير حالة بعد'+(reportErr?' ('+reportErr+')':'')+' — لن أستخدم GitHub API من المتصفح حتى لا يفشل بـ403.');
    }
    box.innerHTML=lines.map(l=>'<div>'+esc(l)+'</div>').join('');
    box.dataset.done='1'; assetCenterAt=Date.now();
  }catch(e){box.textContent='تعذر الفحص: '+e.message;}
  finally{assetCenterBusy=false;}
}
function todaySafeUrl(u){return /^https:\/\/(www\.)?mdm1\.org\//.test(String(u||''))?String(u):'';}
function todayTime(t){try{return new Date(t).toLocaleTimeString('ar',{hour:'2-digit',minute:'2-digit'});}catch(e){return '';}}
function renderPermissions(){
  const el=document.getElementById('permissionsView'); if(!el)return;
  const ag=(D&&D.agents)||[];
  if(!ag.length){el.textContent='لا موظفين بعد.';return;}
  el.innerHTML='<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:.85rem"><thead><tr><th style="text-align:start">الموظف</th><th style="text-align:start">الأدوات المسموحة</th><th style="text-align:start">يحتاج موافقتك قبل</th><th style="text-align:start">ربط خارجي</th></tr></thead><tbody>'+
    ag.map(a=>{const ext=(a.externalAccess||[]).map(x=>typeof x==='string'?x:(x.name||x.id||x.service||'')).filter(Boolean);
      return `<tr style="border-top:1px solid var(--border,#333)"><td>${esc(a.avatar||'')} ${esc(a.name||a.id)}</td><td>${esc((a.allowedTools||[]).join('، ')||'—')}</td><td>${esc((a.requiresApprovalFor||[]).join('، ')||'—')}</td><td>${esc(ext.join('، ')||'لا يوجد')}</td></tr>`;}).join('')+
    '</tbody></table></div><small style="color:var(--muted)">أي إجراء حساس (دفع، نشر، تعيين، عقد…) لا يُنفَّذ قبل موافقتك في «الموافقات».</small>';
}
function renderTodayHome(fromCloud){
  const el=document.getElementById('todayHome'); if(!el)return;
  if(!fromCloud)todayLoadCloud();
  const assetRefreshBtn=document.getElementById('assetCenterRefresh');
  if(assetRefreshBtn)assetRefreshBtn.onclick=()=>renderAssetCenter(true);
  renderAssetCenter();
  const st=D.state||{}, now=Date.now(), day=24*3600*1000;
  const agentCount=(D.agents||[]).length;
  const toolCount=(function(){
    const set=new Set();
    (D.agents||[]).forEach(a=>(a.allowedTools||[]).forEach(t=>{ if(t) set.add(String(t)); }));
    return set.size;
  })();
  const skillCount=(D.agents||[]).reduce((n,a)=>n+(a.skillsMd?1:0),0);
  /* 1 — decisions waiting for you */
  const pend=(st.approvals||[]).filter(a=>a.status==='pending').slice(0,6);
  const pendTotal=(st.approvals||[]).filter(a=>a.status==='pending').length;
  const p1=pend.length?pend.map(i=>{
    const high=i.risk==='high';
    return `<div class="th-item"><div class="th-title">${esc(i.title)}</div><div class="th-meta">${esc(i.agentName||'')}</div>
      <details><summary>التفاصيل</summary><p class="th-body">${esc(String(i.details||'').slice(0,1500))}</p></details>
      <div class="th-actions">${high?`<button class="btn btn-secondary" data-act="switchTab" data-args="'["approvals"]'">مراجعة (خطورة عالية)</button>`:`<button class="btn btn-approve" data-act="decideApproval" data-args="${escAttr(JSON.stringify([i.id,'approved']))}">✓ موافق</button><button class="btn btn-reject" data-act="decideApproval" data-args="${escAttr(JSON.stringify([i.id,'rejected']))}">✕ ارفض</button>`}</div></div>`;
  }).join('')+(pendTotal>pend.length?`<button class="btn btn-secondary" data-act="switchTab" data-args="'["approvals"]'">كل الموافقات (${pendTotal})</button>`:''):'<div class="th-empty">لا شيء ينتظر قرارك الآن ✅</div>';
  /* 2 — latest employee activity (no days, no clock times; repeated messages collapse) */
  const rows=[], seenMsg={};
  ((st.shifts&&st.shifts.log)||[]).forEach(l=>{const t=Date.parse(l.t)||0;rows.push({t,a:l.a,m:l.m});});
  (st.tasks||[]).filter(t=>t.status==='done').forEach(t=>{const a=(D.agents||[]).find(x=>x.id===t.agentId);rows.push({t:Date.parse(t.completedAt)||0,a:a?a.name:t.agentId,m:'أنجز: '+t.title});});
  rows.sort((x,y)=>y.t-x.t);
  const uniq=rows.filter(r=>{const k=(r.a||'')+'|'+(r.m||'');if(seenMsg[k])return false;seenMsg[k]=1;return !/تعذّر تنفيذ المهمة/.test(r.m||'');});
  const p2=uniq.length?`<ul class="th-list">${uniq.slice(0,6).map(r=>`<li><strong>${esc(r.a||'')}</strong> — ${esc(r.m||'')}</li>`).join('')}</ul>`:'<div class="th-empty">الموظفون يبدأون العمل تلقائياً — سيظهر هنا ما أنجزوه.</div>';
  /* 3 — site problems (daily health check) */
  const sItems=(TODAY_CLOUD.steward&&TODAY_CLOUD.steward.items)||[], sIt=sItems[sItems.length-1];
  let p3='<div class="th-empty">لم يصل تقرير الفحص اليومي بعد.</div>';
  if(sIt){
    const f=(sIt.findings||[]);
    p3=`<div class="th-meta">فُحصت ${esc(sIt.pages_checked)} صفحة — ${esc(sIt.pages_with_issues)} فيها ملاحظات</div>`+(f.length?`<ul class="th-list">${f.map(x=>`<li><strong>${esc(x.count)}</strong> ${esc(SITE_KIND_LABEL[x.kind]||x.kind)}</li>`).join('')}</ul>`:'<div class="th-empty">لا مشاكل ✅</div>');
  }
  const fx=TODAY_CLOUD.fix;
  if(fx&&fx.files_changed){
    p3+=`<div class="th-meta">🛠️ أُصلح تلقائيًا: ${esc(fx.files_changed)} ملفًا · ${esc(fx.mode==='write'?'مكتوب':'تجريبي')} · ${esc(todayTime(fx.updated)||'')}</div>`;
  }
  /* 4 — what to sell: the best (latest) researched opportunity */
  const studies=(TODAY_CLOUD.shift&&TODAY_CLOUD.shift.items)||[], b=studies[studies.length-1];
  const link=b?todaySafeUrl(b.url):'';
  const p4=b?`<div class="th-title">${esc(b.title)}</div>
    <div class="th-body">👥 <strong>لمن:</strong> ${esc(b.buyers)}</div><div class="th-body">📦 <strong>ماذا نبيع:</strong> ${esc(b.package)}</div>
    <div class="th-body">💲 <strong>التسعير:</strong> ${esc(b.price_note)}</div><div class="th-body">⚠️ <strong>المخاطر:</strong> ${esc(b.risks)}</div>
    <div class="th-body">🚀 <strong>أول خطوة:</strong> ${esc(b.first_step)}</div>${link?`<a class="btn btn-secondary" href="${escAttr(link)}" target="_blank" rel="noopener">افتح صفحة المنتج</a>`:''}
    <div class="th-meta">دراسة للمساعدة في القرار وليست وعداً بالربح — الطلب الفعلي يُتحقق منه.</div>`:'<div class="th-empty">لم تصل دراسة فرصة بعد — يجهّزها فريق البحث كل 6 ساعات.</div>';
  const card=(icon,title,count,body)=>`<section class="th-card"><h3>${icon} ${title}${count?` <span class="count-badge">${count}</span>`:''}</h3>${body}</section>`;
  el.innerHTML=`<section class="workspace-command-card">
    <div class="workspace-command-copy"><span class="simple-eyebrow">مساحة العمل</span><h2>ما الذي تريد إنجازه اليوم؟</h2><p>اكتب طلبك كما تقوله لوكيلك. سيحوّله المكتب إلى خطة ومهام وموافقات قبل أي إجراء خارجي.</p></div>
    <form id="workspaceCommandForm" class="workspace-command-form"><label class="sr-only" for="workspaceCommandInput">طلب مساحة العمل</label><textarea id="workspaceCommandInput" rows="2" aria-label="طلب مساحة العمل" placeholder="مثال: جهّز حملة لمنتجي، ابحث عن العملاء المحتملين، ثم اعرض المسودة للموافقة…"></textarea><div class="workspace-command-actions"><button type="button" class="btn btn-secondary" data-workspace-prompt="حلّل ما يجب إنجازه اليوم ورتّب لي الأولويات">رتّب يومي</button><button type="button" class="btn btn-secondary" data-workspace-prompt="ابحث عن فرصة منتج أو خدمة يمكن بيعها هذا الأسبوع مع دليل ومخاطر">ابحث عن فرصة</button><button type="submit" class="btn btn-primary">افتح مع المساعد</button></div></form>
  </section><section class="workspace-quick-grid">
    <button type="button" class="workspace-quick" data-workspace-tab="chat" data-workspace-mode="assistant"><span>💬</span><strong>اسأل المساعد</strong><small>محادثة ثم خطة عند الحاجة</small></button>
    <button type="button" class="workspace-quick" data-workspace-modal="taskModal"><span>📌</span><strong>أنشئ مهمة</strong><small>أسندها لوكيل مع موافقة</small></button>
    <button type="button" class="workspace-quick" data-workspace-modal="workflowModal"><span>🚀</span><strong>شغّل مسار مشروع</strong><small>بحث ← تنفيذ ← مراجعة</small></button>
    <button type="button" class="workspace-quick" data-workspace-prompt="أنشئ خطة تسويق ومحتوى قابلة للتنفيذ لمنتجي، واجعل النشر الخارجي بانتظار موافقتي"><span>📣</span><strong>سوّق وانشر</strong><small>مسودات وموافقات قبل النشر</small></button>
    <button type="button" class="workspace-quick" data-workspace-connect="1"><span>🔌</span><strong>اربط خدمة</strong><small>حسابات، مزودون، أدوات</small></button>
    <button type="button" class="workspace-quick" data-workspace-tab="tools"><span>🧩</span><strong>الأدوات والمهارات</strong><small>${agentCount} وكيل · ${toolCount} صلاحية أدوات · ${skillCount} دور معرف</small></button>
  </section>`+card('⏳','موافقات تنتظرك',pendTotal,p1)+card('🤖','آخر ما أنجزه الموظفون',uniq.length||'',p2)+card('🛠️','مشاكل الموقع',sIt?sIt.pages_with_issues:'',p3)+card('💰','ماذا نبيع',0,p4);
  bindWorkspaceHome();
}

function bindWorkspaceHome(){
  const root=document.getElementById('todayHome'); if(!root||root.dataset.workspaceBound==='1')return;
  root.dataset.workspaceBound='1';
  const openAssistant=(prompt)=>{
    switchTab('chat');switchChatMode('assistant');
    const input=document.getElementById('assistantChatInput');
    if(input){input.value=prompt||'';input.focus();}
  };
  root.addEventListener('click',e=>{
    const prompt=e.target.closest('[data-workspace-prompt]');
    if(prompt){openAssistant(prompt.dataset.workspacePrompt);return;}
    const tab=e.target.closest('[data-workspace-tab]');
    if(tab){switchTab(tab.dataset.workspaceTab);if(tab.dataset.workspaceMode)switchChatMode(tab.dataset.workspaceMode);return;}
    const modal=e.target.closest('[data-workspace-modal]');
    if(modal){document.getElementById(modal.dataset.workspaceModal)?.classList.remove('hidden');return;}
    const connect=e.target.closest('[data-workspace-connect]');
    if(connect){window.MDM1Office?.openConnectionPanel?.({focus:'api'});return;}
  });
  root.addEventListener('submit',e=>{
    if(e.target.id!=='workspaceCommandForm')return;
    e.preventDefault();openAssistant(document.getElementById('workspaceCommandInput')?.value.trim()||'');
  });
}

window.addEventListener('mdm1-office-data',()=>{try{bootstrap();}catch(e){}});
async function completeTaskUI(id,status){
  try{await api(`/api/tasks/${encodeURIComponent(id)}/complete`,{method:'POST',body:JSON.stringify({status,result:status==='done'?'تم الإنجاز بواسطة المدير التنفيذي.':'سُجّل كعمل غير مكتمل.'})});await bootstrap().then(()=>initOfficeMonitor()).catch(e=>console.warn('office monitor init',e));}
  catch(e){alert('❌ '+e.message)}
}

function renderTasks(){
  const g=document.getElementById('tasksGrid'), t=D.state.tasks||[];
  g.innerHTML=t.slice(0,8).map(t=>{
    const a=D.agents.find(x=>x.id===t.agentId), status=TASK_STATUS_LABEL[t.status]||esc(t.status||'جديد');
    const actionable=['queued','working','needs_review','failed'].includes(t.status);
    return `<div class="task-card"><div style="display:flex;justify-content:space-between;gap:8px;"><strong>${a?esc(a.avatar)+' '+esc(a.name):esc(t.agentId)}</strong><span class="status-pill">${esc(status)}</span></div><div class="task-title">${esc(t.title)}</div><small class="task-desc">${esc(t.description||'')}</small>${t.result?`<small style="color:var(--muted);white-space:pre-wrap;">${esc(t.result)}</small>`:''}${actionable?`<div class="approval-actions"><button class="btn btn-approve" data-act="completeTaskUI" data-args="${escAttr(JSON.stringify([t.id,'done']))}">✓ تم التنفيذ</button><button class="btn btn-secondary" data-act="completeTaskUI" data-args="${escAttr(JSON.stringify([t.id,'needs_review']))}">مراجعة</button></div>`:''}</div>`;
  }).join('')||'<div class="task-card">لا توجد مهام حالياً.</div>';
}

document.getElementById('tasksGrid')?.addEventListener('click',e=>{
  if(e.target.closest('button,a,input,select,textarea'))return;
  const c=e.target.closest('.task-card');if(c)c.classList.toggle('expanded');
});

function renderWorkingTeam(){
  const el=document.getElementById('workingTeamList'); if(!el)return;
  const tasks=D.state.tasks||[];
  const busy=t=>t.status==='queued'||t.status==='working';
  const active=(D.agents||[]).filter(a=>a.status==='working'||a.status==='waiting_approval'||tasks.some(t=>t.agentId===a.id&&busy(t)));
  if(!active.length){el.innerHTML='<div class="approval-card">لا يوجد فريق يعمل حالياً. كل الموظفين متاحون أو غير متصلين.</div>';return;}
  el.innerHTML=active.map(a=>{
    const mine=tasks.filter(t=>t.agentId===a.id&&busy(t)).slice(0,3);
    const what=mine.length?mine.map(t=>`${esc(t.title)} <small>(${esc(TASK_STATUS_LABEL[t.status]||t.status)})</small>`).join('؛ '):(a.status==='waiting_approval'?'بانتظار موافقتك على مقترح':esc(a.bubble||'لم يُسند إليه عمل محدد بعد'));
    return `<div class="working-team-card"><div class="working-team-head"><span>${esc(a.avatar)} <strong>${esc(a.name)}</strong></span><span class="status-pill"><i class="dot ${escAttr(a.status)}"></i> ${esc(SL[a.status]||a.status)}</span></div><div class="working-team-dept">${esc(a.department||'')}</div><div class="working-team-work">${what}</div></div>`;
  }).join('');
}

function openAgentChat(id){geminiChat=false;selectedAgentId=id;switchTab('chat');switchChatMode('direct');renderChatAgentsList();renderDirectChat()}
function openGeminiChat(){openAgentChat('general-manager');geminiChat=true;renderDirectChat();document.getElementById('directChatInput')?.focus()}
function selectDirectAgent(id){geminiChat=false;selectedAgentId=id;renderChatAgentsList();renderDirectChat()}

function renderChatAgentsList(){document.getElementById('chatAgentsList').innerHTML=D.agents.map(a=>`<button class="chat-agent-btn ${a.id===selectedAgentId?'active':''}" data-act="selectDirectAgent" data-args="${escAttr(JSON.stringify([a.id]))}"><span>${esc(a.avatar)}</span><span style="flex:1">${esc(a.name)}</span><i class="dot ${escAttr(a.status)}"></i></button>`).join('')}

function renderDirectChat(){
  const a=D.agents.find(x=>x.id===selectedAgentId);if(!a)return;
  const g=a.gamification||{points:0,level:1,rankTitle:'موظف أساسي'};
  document.getElementById('directChatHeader').innerHTML=`${esc(a.avatar)} ${esc(a.name)} <small style="color:var(--muted);font-weight:400">(${esc(a.department)} | 🏆 ${esc(rankLabel(g.rankTitle))} • 🧠 ${esc(a.memoryCount||0)} ذكرى)</small>${geminiChat?' <small style="color:var(--muted)">✨ الرد عبر Gemini</small>':''}`;
  const h=D.state.directChats[a.id]||[], el=document.getElementById('directChatMessages');
  const fem=a.id==='executive-assistant';
  el.innerHTML=h.length===0?`<div class="msg assistant"><div class="msg-meta">${esc(a.name)}</div>مرحباً سيادة المدير! أنا ${esc(a.name)}، ${fem?'جاهزة':'جاهز'} لتلقي توجيهاتك.</div>`:h.map(m=>`<div class="msg ${escAttr(m.role)}"><div class="msg-meta">${m.role==='user'?'أنت (CEO)':esc(a.name)}${m.ragUsed?` • 🧠 استرجاع ${m.ragUsed} ذكرى`:''}${m.mode&&m.mode!=='live'?` • ⚠️ ${esc(SL[m.mode]||'رد غير حي')}`:''}</div>${esc(m.text)}</div>`).join('');
  el.scrollTop=el.scrollHeight;
  document.getElementById('agentInspector').innerHTML=`<h4>ملف الموظف (${esc(a.id)})</h4><div class="inspector-block"><strong>الرتبة والنقاط (Gamification)</strong>المستوى: ${esc(g.level)} — ${esc(rankLabel(g.rankTitle))}\nالنقاط: ${esc(g.points)}\nالذاكرة المتجهة: ${esc(a.memoryCount||0)} ذكرى</div><div class="inspector-block"><strong>الصلاحيات</strong>الأدوات: ${esc((a.allowedTools||[]).join(', ')||'-')}\nموافقة: ${esc((a.requiresApprovalFor||[]).join(', ')||'-')}</div><div class="inspector-block"><strong>الدور</strong>${esc(a.roleMd.slice(0,320))}...</div><div class="inspector-block"><strong>المهارات</strong>${esc(a.skillsMd.slice(0,280))}...</div>`;
}

function renderTeamChat(){
  document.getElementById('attendeeCheckboxes').innerHTML=D.agents.map((a,i)=>`<label class="attendee-pill"><input type="checkbox" class="attendee-check" value="${escAttr(a.id)}" ${i<4?'checked':''} /><span>${esc(a.avatar)} ${esc(a.name)}</span></label>`).join('');
  const el=document.getElementById('teamChatMessages');
  el.innerHTML=(D.state.teamChat||[]).map(m=>`<div class="msg ${escAttr(m.role)}"><div class="msg-meta">${esc(m.senderAvatar||'')} ${esc(m.senderName)}</div>${esc(m.text)}</div>`).join('');
  el.scrollTop=el.scrollHeight;
}

function undoControl(i){
  const u=(D.state?.approvalUndo||[]).find(x=>x && x.approvalId===i.id && !x.usedAt && Date.parse(x.expiresAt)>Date.now());
  return u?`<button class="btn btn-secondary" data-act="undoApproval" data-args="${escAttr(JSON.stringify([i.id]))}">↩️ تراجع (حتى ${esc(String(u.expiresAt).slice(11,16))})</button>`:'';
}
const APPROVAL_STATUS_LABEL={approved:'✅ معتمد ومنفّذ',rejected:'❌ مرفوض',blocked:'🚫 محجوب برمجياً',undone:'↩️ تم التراجع'};
/* What the owner should expect after pressing approve: a real task, a
   concrete action, or an explicit manual step. */
function approvalOutcomeLine(actionType){
  const p=window.MDM1DecisionPolicy;
  if(!p||typeof p.approvalOutcomeShort!=='function')return '';
  return `<div style="font-size:11px;color:#93c5fd;margin-top:4px;">بعد الموافقة: ${esc(p.approvalOutcomeShort(actionType))}</div>`;
}
function renderApprovals(){
  const c=document.getElementById('approvalsList'), l=(D.state.approvals||[]).filter(i=>i.risk!=='high');
  const pendN=l.filter(i=>i.status==='pending').length;
  const bulk=pendN>1?`<div class="approval-card"><div style="flex:1"><strong>⏳ ${pendN} طلبات عادية بانتظار قرارك</strong><div style="font-size:12px;color:var(--muted);margin-top:3px;">اعتماد جماعي للطلبات غير عالية الخطورة فقط — كل طلب يُنفّذ كما لو اعتمدته منفرداً، وعالية الخطورة والمالية تبقى قراراً منفرداً صريحاً.</div></div><div class="approval-actions"><button class="btn btn-approve" data-act="decideAllApprovals" data-args="${escAttr(JSON.stringify(['approved']))}">✓ اعتماد الكل العادي (${pendN})</button></div></div>`:'';
  c.innerHTML=bulk+l.map(i=>`<div class="approval-card ${escAttr(i.status)}"><div style="flex:1"><div style="font-size:11px;color:var(--cyan);margin-bottom:3px;">الموظف: <strong>${esc(i.agentName)}</strong> • الخطورة: <strong>${esc(i.risk)}</strong> • الإجراء: <strong>${esc(i.actionType)}</strong></div><h4>${esc(i.title)}</h4><p style="font-size:12px;color:var(--muted);margin-top:3px;white-space:pre-wrap;">${esc(i.details)}</p>${i.securityNote?`<div style="font-size:11px;color:#fcd34d;margin-top:4px;">${esc(i.securityNote)}</div>`:''}${i.status==='pending'?approvalOutcomeLine(i.actionType):''}${i.executionResult?`<div style="font-size:12px;color:#6ee7b7;margin-top:5px;">${esc(i.executionResult)}</div>`:''}${i.packageText?`<div style="margin-top:6px;"><button class="btn btn-secondary" data-act="downloadApprovalPackage" data-args="${escAttr(JSON.stringify([i.id]))}">⬇️ تحميل الحزمة الجاهزة</button></div>`:''}${i.checkoutUrl?`<div class="checkout-link-box"><a class="btn btn-cyan" href="${escAttr(i.checkoutUrl)}" target="_blank" rel="noopener">فتح Checkout</a><button class="btn btn-secondary" data-act="copyCheckoutUrl" data-args="${escAttr(JSON.stringify([i.checkoutUrl]))}">نسخ الرابط</button></div>`:''}</div><div class="approval-actions">${i.status==='pending'?`<button class="btn btn-approve" data-act="decideApproval" data-args="${escAttr(JSON.stringify([i.id,'approved']))}">✓ موافقة</button><button class="btn btn-reject" data-act="decideApproval" data-args="${escAttr(JSON.stringify([i.id,'rejected']))}">✕ رفض</button>`:`<span>${esc(APPROVAL_STATUS_LABEL[i.status]||i.status)}</span>${undoControl(i)}`}</div></div>`).join('')||'<div class="approval-card">لا توجد طلبات متوسطة/منخفضة الخطورة حالياً.</div>';
}

function renderHighRiskApprovals(){
  const c=document.getElementById('highRiskApprovalsList'); if(!c)return;
  const l=(D.state.approvals||[]).filter(i=>i.risk==='high');
  c.innerHTML=l.map(i=>`<div class="approval-card high-risk-card ${escAttr(i.status)}"><div style="flex:1"><div style="font-size:11px;color:#fca5a5;margin-bottom:3px;">🛡️ عالي الخطورة • ${esc(i.agentName)} • ${esc(i.actionType)} • ${i.quality&&i.quality.status?`حكم الجودة: ${esc(i.quality.status)}`:'بانتظار حلقة الجودة'}</div><h4>${esc(i.title)}</h4><p style="font-size:12px;color:var(--muted);margin-top:3px;white-space:pre-wrap;">${esc(i.details)}</p>${i.securityNote?`<div style="font-size:11px;color:#fcd34d;margin-top:4px;">${esc(i.securityNote)}</div>`:''}${i.status==='pending'?approvalOutcomeLine(i.actionType):''}${i.executionResult?`<div style="font-size:12px;color:#6ee7b7;margin-top:5px;">${esc(i.executionResult)}</div>`:''}${i.packageText?`<div style="margin-top:6px;"><button class="btn btn-secondary" data-act="downloadApprovalPackage" data-args="${escAttr(JSON.stringify([i.id]))}">⬇️ تحميل الحزمة الجاهزة</button></div>`:''}${i.checkoutUrl?`<div class="checkout-link-box"><a class="btn btn-cyan" href="${escAttr(i.checkoutUrl)}" target="_blank" rel="noopener">فتح Checkout</a><button class="btn btn-secondary" data-act="copyCheckoutUrl" data-args="${escAttr(JSON.stringify([i.checkoutUrl]))}">نسخ الرابط</button></div>`:''}</div><div class="approval-actions">${i.status==='pending'?`<button class="btn btn-approve" data-act="decideApproval" data-args="${escAttr(JSON.stringify([i.id,'approved',true]))}">⚠️ موافقة صريحة مع تجاوز</button><button class="btn btn-reject" data-act="decideApproval" data-args="${escAttr(JSON.stringify([i.id,'rejected']))}">✕ رفض</button>`:`<span>${esc(APPROVAL_STATUS_LABEL[i.status]||i.status)}</span>${undoControl(i)}`}</div></div>`).join('')||'<div class="approval-card">لا توجد مقترحات عالية الخطورة حالياً.</div>';
}

async function decideApproval(id,d,override){
  const body={decision:d}; if(override===true)body.override=true;
  try{await api(`/api/approvals/${id}/decide`,{method:'POST',body:JSON.stringify(body)});await bootstrap();}
  catch(e){alert('❌ '+e.message)}
}
/* One-tap approval for the backlog of ordinary (non-high-risk) requests.
   Each item still goes through the same server-side decide route, so policy
   guards, execution and the audit log apply exactly as for single approvals. */
let decideAllBusy=false;
async function decideAllApprovals(decision){
  if(decideAllBusy)return;
  const list=(D.state.approvals||[]).filter(i=>i.status==='pending'&&i.risk!=='high');
  if(!list.length){window.MDM1Office?.showToast?.('لا توجد طلبات عادية معلّقة.','info');return;}
  if(!window.confirm(`اعتماد ${list.length} طلباً عاديًا دفعة واحدة؟ كل طلب يُنفّذ كما لو اعتمدته منفرداً، ولن يُنشر شيء على منصات خارجية.`))return;
  decideAllBusy=true;
  let ok=0,fail=0;
  for(const i of list){
    try{await api(`/api/approvals/${i.id}/decide`,{method:'POST',body:JSON.stringify({decision:decision||'approved'})});ok++;}
    catch(e){fail++;}
  }
  decideAllBusy=false;
  await bootstrap();
  window.MDM1Office?.showToast?.(`تم اعتماد ${ok} طلباً${fail?` — تعذّر ${fail}، راجع كلاً منها منفرداً`:''}`,fail?'warn':'ok');
}
async function copyCheckoutUrl(url){
  try{await navigator.clipboard.writeText(url);window.MDM1Office?.showToast?.('تم نسخ رابط Checkout','ok');}
  catch(_){window.prompt('انسخ رابط Checkout:',url)}
}
/* The ready-to-send text now stays inside the approval; download it only when
   the owner asks, instead of dropping a file on every device at approval time. */
function downloadApprovalPackage(id){
  const item=(D.state.approvals||[]).find(x=>x.id===id);
  if(!item||!item.packageText){window.MDM1Office?.showToast?.('لا توجد حزمة جاهزة في هذا الطلب.','warn');return;}
  /* BOM prefix like downloadTextFile: Windows editors open Arabic UTF-8
     text correctly only with it. */
  const blob=new Blob(['\uFEFF'+item.packageText],{type:'text/plain;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download='mdm1-approval-'+String(id).slice(-6)+'.txt';
  document.body.appendChild(a);a.click();document.body.removeChild(a);
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function undoApproval(id){
  if(!confirm('هل تريد التراجع عن الآثار المحلية لهذا القرار؟ لن يُلغى سجل التدقيق، ولن تُلغى أي آثار خارجية حقيقية.'))return;
  try{await api(`/api/approvals/${id}/undo`,{method:'POST',body:'{}'});await bootstrap();window.MDM1Office?.showToast?.('↩️ تم التراجع عن الآثار المحلية','ok');}
  catch(e){alert('❌ '+e.message)}
}

function renderVotes(){
  document.getElementById('voterCheckboxes').innerHTML=D.agents.map((a,i)=>`<label class="attendee-pill"><input type="checkbox" class="voter-check" value="${escAttr(a.id)}" ${['web-research-team','auditors-experts-devs','accountant','security-officer'].includes(a.id)?'checked':''} /><span>${esc(a.avatar)} ${esc(a.name)}</span></label>`).join('');
  const c=document.getElementById('votesList'), l=D.state.votes||[];
  c.innerHTML=l.map(v=>{
    const total=v.ballots.length||1;
    const bars=v.options.map(opt=>{
      const cnt=v.tally[opt]||0, pct=Math.round((cnt/total)*100);
      return `<div class="vote-bar-wrap"><div class="vote-bar-fill" style="width:${pct}%"></div><div class="vote-bar-label"><span>${esc(opt)} ${opt===v.winner?'🏆':''}</span><span>${cnt} أصوات (${pct}%)</span></div></div>`;
    }).join('');
    const details=v.ballots.map(b=>`<div style="font-size:11px;color:var(--muted);margin-top:4px;">${esc(b.avatar)} <strong>${esc(b.agentName)}</strong> ← اختار (<strong>${esc(b.choice)}</strong>): ${esc(b.reason)}</div>`).join('');
    return `<div class="approval-card" style="flex-direction:column;align-items:stretch;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
        <div><span style="font-size:11px;color:var(--cyan);">🗳️ تصويت ديمقراطي • الفائز: <strong>${esc(v.winner)}</strong></span><h4>${esc(v.topic)}</h4></div>
        ${v.convertedToApproval?'<span style="font-size:12px;color:var(--green);">✅ مرفوع للموافقات</span>':`<button class="btn btn-approve" data-act="convertVoteToApproval" data-args="${escAttr(JSON.stringify([v.id]))}">✓ رفع الفائز للاعتماد</button>`}
      </div>
      <div style="margin-top:8px;">${bars}</div>
      <div style="margin-top:8px;border-top:1px solid var(--border);padding-top:6px;">${details}</div>
    </div>`;
  }).join('')||'<div class="approval-card">لم يتم إجراء تصويت ديمقراطي بعد.</div>';
}
async function convertVoteToApproval(id){await api(`/api/votes/${id}/to-approval`,{method:'POST'});await bootstrap();switchTab('approvals')}

function renderCRM(){
  const list=D.state.customers||[];
  const totalContract=list.reduce((s,c)=>s+(c.totalValueUsd||0),0);
  const totalPaid=list.reduce((s,c)=>s+(c.paidUsd||0),0);
  document.getElementById('crmSummary').innerHTML=`
    <div class="pnl-card net"><div>👥 إجمالي العملاء</div><div class="pnl-value">${list.length}</div></div>
    <div class="pnl-card api"><div>📄 قيمة العقود</div><div class="pnl-value">$${totalContract.toFixed(2)}</div></div>
    <div class="pnl-card revenue"><div>💵 المدفوع المسجّل للعملاء</div><div class="pnl-value">$${totalPaid.toFixed(2)}</div></div>
  `;
  document.getElementById('customersList').innerHTML=list.map(c=>`
    <div class="approval-card">
      <div style="flex:1">
        <div style="font-size:11px;color:var(--cyan);">الحالة: <strong>${esc(c.stage)}</strong> • ${esc(c.contactName||'')} (${esc(c.email||'-')})</div>
        <h4>💼 ${esc(c.name)} — ${esc(c.projectTitle)}</h4>
        <div style="font-size:12px;color:var(--muted);margin-top:3px;">العقد: $${esc(c.totalValueUsd||0)} | المدفوع: <strong style="color:var(--green)">$${esc(c.paidUsd||0)}</strong> • ${esc(c.notes)}</div>
      </div>
      <div class="approval-actions">
        <a class="btn btn-cyan" style="text-decoration:none" href="portal.html?t=${encodeURIComponent(c.portalToken||'')}" target="_blank" rel="noopener">🔗 بوابة العميل</a>
        <button class="btn btn-approve" data-act="createCustomerPaymentLink" data-args="${escAttr(JSON.stringify([c.id]))}">🔗 رابط دفع (موافقة)</button>
        ${c.checkoutUrl?`<a class="btn btn-cyan" style="text-decoration:none" href="${escAttr(c.checkoutUrl)}" target="_blank" rel="noopener">فتح Checkout</a><button class="btn btn-secondary" data-act="copyCheckoutUrl" data-args="${escAttr(JSON.stringify([c.checkoutUrl]))}">نسخ الرابط</button>`:''}
        <button class="btn btn-secondary" data-act="sendCustomerMarketing" data-args="${escAttr(JSON.stringify([c.id]))}">📣 متابعة تسويقية</button>
        <button class="btn btn-secondary" data-act="editCustomer" data-args="${escAttr(JSON.stringify([c.id]))}">✏️ تعديل</button>
        <button class="btn btn-reject" data-act="deleteCustomer" data-args="${escAttr(JSON.stringify([c.id]))}">🗑️ حذف</button>
      </div>
    </div>
  `).join('')||'<div class="approval-card">لا يوجد عملاء بعد.</div>';
}
async function createCustomerPaymentLink(id){
  try{
    await api(`/api/customers/${id}/payment-link`,{method:'POST',body:JSON.stringify({})});
    alert('✅ أُضيف طلب إنشاء رابط Checkout إلى الموافقات. لن يُسجّل الإيراد قبل دفع العميل وتحقق Stripe.');
    await bootstrap();switchTab('approvals');
  }catch(e){alert('❌ '+e.message)}
}
async function sendCustomerMarketing(id){
  await api(`/api/customers/${id}/marketing`,{method:'POST'});
  alert('📣 جهّز مسؤول التسويق رسالة المتابعة وأرسلها لقائمة "بانتظار الموافقة"!');
  await bootstrap();switchTab('approvals');
}
function resetCustomerModal(){
  window.__editingCustomerId=null;
  const form=document.getElementById('customerForm'); if(form) form.reset();
  const heading=document.querySelector('#customerModal h3'); if(heading) heading.textContent='💼 إضافة عميل جديد (CRM)';
}
function editCustomer(id){
  const c=(D.state.customers||[]).find(x=>x&&x.id===id); if(!c) return;
  window.__editingCustomerId=id;
  const set=(elId,value)=>{const el=document.getElementById(elId); if(el) el.value=value==null?'':String(value);};
  set('custNameInput',c.name); set('custContactInput',c.contactName); set('custEmailInput',c.email);
  set('custProjectInput',c.projectTitle); set('custValueInput',c.totalValueUsd); set('custNotesInput',c.notes);
  const stage=document.getElementById('custStageSelect'); if(stage) stage.value=c.stage||'عميل محتمل';
  const heading=document.querySelector('#customerModal h3'); if(heading) heading.textContent='💼 تعديل العميل: '+(c.name||'');
  document.getElementById('customerModal').classList.remove('hidden');
}
async function deleteCustomer(id){
  const c=(D.state.customers||[]).find(x=>x&&x.id===id); if(!c) return;
  if(!window.confirm('حذف العميل «'+(c.name||'')+'» نهائيًا من المكتب؟')) return;
  try{ await api('/api/customers/'+encodeURIComponent(id),{method:'DELETE'}); await bootstrap(); }
  catch(e){ alert('❌ '+e.message); }
}
(function(){
  const openBtn=document.getElementById('openCustomerModalBtn');
  if(openBtn) openBtn.addEventListener('click',()=>setTimeout(resetCustomerModal,0));
  const cancelBtn=document.querySelector('#customerModal [data-act="closeModal"]');
  if(cancelBtn) cancelBtn.addEventListener('click',resetCustomerModal);
})();

function renderKPI(){
  const sorted=[...D.agents].sort((a,b)=>(b.gamification?.points||0)-(a.gamification?.points||0));
  document.getElementById('leaderboardGrid').innerHTML=sorted.map((a,i)=>{
    const g=a.gamification||{points:0,level:1,rankTitle:'موظف أساسي',badges:[]};
    return `<div class="task-card"><strong>#${i+1} ${esc(a.avatar)} ${esc(a.name)}</strong><div class="rank-badge">المستوى ${esc(g.level)}: ${esc(rankLabel(g.rankTitle))}</div><div style="margin-top:5px;font-size:13px;color:var(--cyan)">⭐ ${esc(g.points)} نقطة</div><small>${(g.badges||[]).slice(-2).map(esc).join(' • ')}</small></div>`;
  }).join('');
  const l=D.state.kpiReviews||[];
  document.getElementById('kpiList').innerHTML=l.map(r=>`<div class="approval-card"><div><div style="font-size:11px;color:var(--cyan);">📈 ${esc(r.reviewerName)} • ${esc(r.timestamp?.slice(0,10)||'')}</div><p style="font-size:13px;white-space:pre-wrap;margin-top:5px;">${esc(r.report)}</p></div></div>`).join('')||'<div class="approval-card">لم يتم تشغيل تقييم المدربة بعد. اضغط "تشغيل تقييم المدربة الآن" لتوزيع النقاط والترقيات.</div>';
}

function renderDecisionLog(){
  const dl=document.getElementById('decisionLogList'); if(!dl)return;
  const decisions=(D.state.decisionLog||[]).slice(0,30);
  const head=String(D.state.auditChainHead||'0');
  dl.innerHTML=`<div class="approval-card"><div style="flex-direction:column;align-items:stretch;gap:4px;"><div style="font-size:11px;color:var(--muted);">🔗 سلسلة التدقيق (تجزئة متسلسلة): <code>${esc(head)}</code></div><div style="font-size:11px;color:var(--muted);">أي تعديل على سجل سابق يكسر السلسلة.</div></div></div>`+decisions.map(d=>`<div class="approval-card"><div style="flex-direction:column;align-items:stretch;gap:4px;">
    <div style="font-size:11px;color:var(--muted);">🧾 ${esc(d.id)} • ${esc(d.at||'')} • ${d.decision==='approved'?'✅ اعتماد':'❌ رفض'} • خطورة: ${esc(d.risk||'medium')}</div>
    <strong>${esc(d.title||'')}</strong>
    <div style="font-size:12px;">🛡️ حارس المراجعة: <span style="color:${d.redTeam==='NOT_REQUIRED'?'var(--muted)':'#fcd34d'}">${esc(d.redTeam||'غير مسجّل')}</span></div>
    <div style="font-size:12px;">🔬 دليل الجودة: ${esc(d.qualityStatus||'no-qa-report')} ${(d.qualityVerdicts||[]).length?'— '+esc((d.qualityVerdicts||[]).join(' / ')):''}${d.override?' • ⚠️ override=true':''}</div>
    ${d.reason?`<small style="color:var(--muted)">السبب: ${esc(d.reason)}</small>`:''}
  </div></div>`).join('')||'<div class="approval-card">لا توجد قرارات موثّقة بعد. كل موافقة ستُسجَّل بدليل الجودة وسبب التجاوز إن وُجد.</div>';
}

function renderAgentBenchmarks(){
  const el=document.getElementById('agentBenchmarks'); if(!el)return;
  const rows=(D.providerStatus&&D.providerStatus.benchmarks)||[];
  el.innerHTML=D.agents.map(a=>{
    const best=rows.filter(r=>r.role===a.id).sort((x,y)=>(y.score||0)-(x.score||0))[0];
    if(!best)return `<div class="bench-card"><strong>${esc(a.avatar)} ${esc(a.name)}</strong><span style="color:var(--muted)">لم يُختبر نموذج لهذا الدور بعد.</span></div>`;
    return `<div class="bench-card"><strong>${esc(a.avatar)} ${esc(a.name)}</strong><div>${esc(best.provider)} / ${esc(best.model)}</div><div class="${best.passed?'pass':'fail'}">${best.passed?'✅ اجتاز':'❌ لم يجتز'} — ${Number(best.score||0)}/100 <span style="color:var(--muted)">(تقدير إرشادي)</span></div><small style="color:var(--muted)">${esc(String(best.breakdown||'').slice(0,90))}</small></div>`;
  }).join('');
}

function renderMemos(){
  const c=document.getElementById('memosList'), l=(D.state.internalMemos||[]).slice().reverse();
  c.innerHTML=l.map(m=>`<div class="approval-card ${m.read?'read':''}"><div style="flex:1"><div style="font-size:11px;color:var(--cyan);margin-bottom:3px;">${esc(m.fromAvatar)} ${esc(m.fromName)} ← إلى → ${esc(m.toAvatar)} ${esc(m.toName)} • ${esc(m.timestamp?.slice(0,10)||'')} • ${m.read?'✅ مقروء':'🔵 غير مقروء'}</div><h4>📨 ${esc(m.subject)}</h4><p style="font-size:12px;color:var(--muted);margin-top:3px;">${esc(m.body)}</p></div><div class="approval-actions"><button class="btn btn-secondary" data-act="forwardMemoToAssistant" data-args="${escAttr(JSON.stringify([m.id]))}">🧠 أرسل للمساعد</button>${m.read?'':`<button class="btn btn-secondary" data-act="markMemoRead" data-args="${escAttr(JSON.stringify([m.id]))}">✓ مقروء</button>`}</div></div>`).join('')||'<div class="approval-card">لا توجد مذكرات داخلية حالياً.</div>';
}

async function markMemoRead(id){
  try{await api('/api/memos/read',{method:'POST',body:JSON.stringify({id:id})});const m=(D.state.internalMemos||[]).find(x=>x.id===id);if(m)m.read=true;renderStats();renderMemos();}
  catch(e){alert('❌ '+e.message)}
}

async function markAllMemosRead(){
  const ids=(D.state.internalMemos||[]).filter(m=>m.read!==true).map(m=>m.id);
  if(!ids.length)return;
  try{await api('/api/memos/read',{method:'POST',body:JSON.stringify({ids:ids})});ids.forEach(id=>{const m=(D.state.internalMemos||[]).find(x=>x.id===id);if(m)m.read=true;});renderStats();renderMemos();}
  catch(e){alert('❌ '+e.message)}
}

async function forwardMemoToAssistant(id){
  const m=(D.state.internalMemos||[]).find(x=>x.id===id); if(!m)return;
  if(m.read!==true){try{await api('/api/memos/read',{method:'POST',body:JSON.stringify({id:id})});m.read=true;renderStats();renderMemos();}catch(e){}}
  const text='مذكرة داخلية من '+m.fromName+' إلى '+m.toName+' — الموضوع: '+m.subject+'\nالمحتوى: '+(m.body||'');
  switchTab('chat');switchChatMode('assistant');
  const inp=document.getElementById('assistantChatInput'); if(inp)inp.value='';
  await assistantSend(text);
}

function renderKnowledge(){
  document.getElementById('knowledgeEditorList').innerHTML=(D.knowledgeFiles||[]).map((k,i)=>`<div class="k-item"><strong>${esc(k.filename)}</strong><textarea id="k-content-${i}" rows="4">${esc(k.content)}</textarea><button class="btn btn-secondary" data-act="saveKnowledge" data-args="${escAttr(JSON.stringify([k.filename,i]))}">حفظ</button></div>`).join('');
  document.getElementById('exportsList').innerHTML=(D.exports||[]).map(ex=>`<div class="inspector-block"><strong>📄 ${esc(ex.filename)} (${ex.size} bytes)</strong>${esc(ex.preview)}</div>`).join('')||'<div class="inspector-block">لم يتم تصدير ملفات بعد.</div>';
  renderLocalMemory();
}
async function saveKnowledge(fn,i){const c=document.getElementById(`k-content-${i}`).value;await api('/api/knowledge',{method:'POST',body:JSON.stringify({filename:fn,content:c})});alert(`تم حفظ ${fn}`);await bootstrap()}

/* Local Arabic memory: source, expiry and an explicit per-item "forget". */
function renderLocalMemory(){
  const el=document.getElementById('localMemoryList'); if(!el)return;
  const all=(D.state?.localMemories||[]);
  const now=Date.now();
  const active=all.filter(m=>!m.expiresAt||Date.parse(m.expiresAt)>now);
  el.innerHTML=active.map(m=>`<div class="inspector-block"><div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;"><div style="min-width:0;"><strong>${esc(m.source||'مصدر غير محدد')}</strong> <small style="color:var(--muted);">${esc(String(m.createdAt||'').slice(0,10))} → ${esc(String(m.expiresAt||'').slice(0,10))}</small><div style="font-size:12px;line-height:1.7;word-break:break-word;">${esc(m.text)}</div></div><button class="btn btn-secondary" data-act="forgetLocalMemory" data-args="${escAttr(JSON.stringify([m.id]))}">انسَ هذا</button></div></div>`).join('')||'<div class="inspector-block">لا توجد ذاكرة محلية بعد. أضف معلومة لتُستخدم في ردود الموظفين.</div>';
}
async function addLocalMemoryFromForm(e){
  e.preventDefault();
  const text=document.getElementById('localMemoryText').value.trim(); if(!text)return;
  const source=document.getElementById('localMemorySource').value.trim();
  const ttl=document.getElementById('localMemoryTtl').value;
  try{await api('/api/memory',{method:'POST',body:JSON.stringify({text,source,ttlDays:ttl})});document.getElementById('localMemoryForm').reset();document.getElementById('localMemoryTtl').value=90;await bootstrap();}
  catch(err){alert(err.message)}
}
async function forgetLocalMemory(id){try{await api('/api/memory/forget',{method:'POST',body:JSON.stringify({id})});await bootstrap();}catch(e){alert(e.message)}}
async function forgetAllLocalMemories(){if(!confirm('هل تريد مسح كل الذاكرة المحلية على هذا الجهاز؟'))return;try{await api('/api/memory/clear',{method:'POST',body:'{}'});await bootstrap();}catch(e){alert(e.message)}}

function renderPnL(){
  const ledger=D.state.financialLedger||[], u=D.state.usageStats||{totalCostUsd:0};
  const totalRev=ledger.filter(e=>e.type==='revenue').reduce((s,e)=>s+e.amountUsd,0);
  const totalExp=ledger.filter(e=>e.type==='expense').reduce((s,e)=>s+e.amountUsd,0);
  const apiCost=Number(u.totalCostUsd||0), net=totalRev-totalExp-apiCost;
  document.getElementById('pnlSummary').innerHTML=`
    <div class="pnl-card revenue"><div>💰 إجمالي الإيرادات</div><div class="pnl-value">$${totalRev.toFixed(2)}</div></div>
    <div class="pnl-card expense"><div>📉 إجمالي المصروفات</div><div class="pnl-value">$${totalExp.toFixed(2)}</div></div>
    <div class="pnl-card api"><div>🤖 تكاليف APIs</div><div class="pnl-value">$${apiCost.toFixed(4)}</div></div>
    <div class="pnl-card net"><div>📊 صافي الربح</div><div class="pnl-value">${net>=0?'+':''}$${net.toFixed(2)}</div></div>
  `;
  const canvas=document.getElementById('pnlChart'), ctx=canvas.getContext('2d');
  if(ctx){
    const w=canvas.width, h=canvas.height; ctx.clearRect(0,0,w,h);
    const bars=[{label:'إيرادات',val:totalRev,color:'#10b981'},{label:'مصروفات',val:totalExp,color:'#ef4444'},{label:'APIs',val:apiCost,color:'#f59e0b'},{label:'صافي',val:Math.abs(net),color:net>=0?'#06b6d4':'#ef4444'}];
    const maxVal=Math.max(...bars.map(b=>b.val),1), barW=w/bars.length-30;
    bars.forEach((b,i)=>{const bh=(b.val/maxVal)*(h-50),x=i*(barW+30)+20;ctx.fillStyle=b.color;ctx.globalAlpha=.75;ctx.fillRect(x,h-30-bh,barW,bh);ctx.globalAlpha=1;ctx.fillStyle='#eef2ff';ctx.font='bold 12px Cairo';ctx.textAlign='center';ctx.fillText(b.label,x+barW/2,h-14);ctx.fillText(`$${b.val.toFixed(2)}`,x+barW/2,h-32-bh)});
  }
  document.getElementById('ledgerList').innerHTML=ledger.slice().reverse().map(e=>`<div class="approval-card"><div><div style="font-size:11px;color:${e.type==='revenue'?'var(--green)':'var(--red)'};">${e.type==='revenue'?'💰 إيراد':'📉 مصروف'} • ${esc(e.date)}${e.project?` • 📁 ${esc(e.project)}`:''}</div><strong>${esc(e.title)}</strong> — $${Number(e.amountUsd||0).toFixed(2)}<br/><small style="color:var(--muted)">${esc(e.notes)}</small></div></div>`).join('')||'<div class="approval-card">لا توجد قيود مالية.</div>';
  const projects={};
  ledger.forEach(e=>{const key=e.project||'بدون مشروع';if(!projects[key])projects[key]={revenue:0,expense:0};projects[key][e.type==='revenue'?'revenue':'expense']+=Number(e.amountUsd||0);});
  const byAgent=D.state.usageStats?.byAgent||{};
  const apiByProject=Number(u.totalCostUsd||0);
  const projectCards=Object.keys(projects).map(name=>{const p=projects[name], share=p.revenue?Math.min(1,apiByProject/Math.max(1,Object.keys(projects).length)):0, net=p.revenue-p.expense-share;return `<div class="pnl-card"><div>📁 ${esc(name)}</div><div class="pnl-value">$${net.toFixed(2)}</div><small>إيراد ${p.revenue.toFixed(0)} − مصروف ${p.expense.toFixed(0)} − API ~$${share.toFixed(2)}</small></div>`;}).join('');
  const projectBox=document.getElementById('projectProfitability');
  if(projectBox)projectBox.innerHTML=`<h3 style="font-size:14px;margin:12px 0 8px;">🏷️ الربحية لكل مشروع</h3><div class="pnl-summary">${projectCards||'<div class="approval-card">أضف قيداً مالياً ومشروعاً لعرض الربحية.</div>'}</div><p style="font-size:11px;color:var(--muted);margin-top:6px;">تكلفة API موزّعة بالتساوي على المشاريع كتقدير شفاف؛ التكلفة الحقيقية تُسجَّل لكل نموذج في سجل التدقيق.</p>`;
  renderCostForecast();
}

function renderCostForecast(){
  const el=document.getElementById('costForecast'); if(!el)return;
  const now=new Date(), month=now.toISOString().slice(0,7);
  const created=new Date((D.state.meta&&D.state.meta.createdAt)||now.toISOString());
  const days=Math.max(1,(now-created)/86400000);
  const u=D.state.usageStats||{};
  const apiToday=Number(u.totalCostUsd||0);
  const monthlyApi=apiToday/days*30;
  const monthlyExpense=(D.state.financialLedger||[]).filter(e=>e.type==='expense'&&String(e.date||'').slice(0,7)===month).reduce((s,e)=>s+Number(e.amountUsd||0),0);
  const tokensPerDay=Number(u.totalTokens||0)/days;
  el.innerHTML=`<h3 style="font-size:14px;margin-bottom:8px;">📅 توقع تكاليف الشهر الحالي</h3><div class="pnl-summary"><div class="pnl-card api"><div>🤖 واجهات الذكاء</div><div class="pnl-value">$${monthlyApi.toFixed(2)}</div></div><div class="pnl-card expense"><div>📉 مصروفات هذا الشهر</div><div class="pnl-value">$${monthlyExpense.toFixed(2)}</div></div><div class="pnl-card"><div>🪙 توكنات/يوم</div><div class="pnl-value">${Math.round(tokensPerDay)}</div></div><div class="pnl-card net"><div>💵 إجمالي متوقع</div><div class="pnl-value">$${(monthlyApi+monthlyExpense).toFixed(2)}</div></div></div><p style="font-size:11px;color:var(--muted);margin-top:8px;">الحساب مبني على ${days.toFixed(1)} يوم من الاستخدام الفعلي. إذا لم تُسجَّل تكلفة حية فسيظهر $0 بدل رقم وهمي.</p>`;
}

function renderSchedules(){
  document.getElementById('schedulesList').innerHTML=(D.state.schedules||[]).map(s=>`<div class="approval-card"><div style="flex:1"><div style="font-size:11px;color:var(--cyan);">🕐 ${s.frequency==='daily'?'يومي الساعة '+esc(s.targetHour)+':00':'أسبوعي الساعة '+esc(s.targetHour)+':00'}</div><strong>${esc(s.name)}</strong><div style="font-size:12px;color:var(--muted);margin-top:3px;">آخر تشغيل: ${esc(s.lastRunAt||'لم يعمل بعد')} • الحالة: ${esc(s.lastStatus||'جاهز')}</div></div><div class="approval-actions"><label style="font-size:12px;display:flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" ${s.enabled?'checked':''} data-act="toggleSchedule" data-args="${escAttr(JSON.stringify([s.id]))}" data-checked="1" />${s.enabled?'مفعّل':'معطّل'}</label><button class="btn btn-secondary" data-act="triggerSchedule" data-args="${escAttr(JSON.stringify([s.id]))}">▶️ تشغيل الآن</button></div></div>`).join('');
}
async function toggleSchedule(id,enabled){await api('/api/schedules/toggle',{method:'POST',body:JSON.stringify({scheduleId:id,enabled})});await bootstrap()}
async function triggerSchedule(id){
  const btn=event?.target; if(btn){btn.disabled=true;btn.textContent='⏳...';}
  try{await api('/api/schedules/run-now',{method:'POST',body:JSON.stringify({scheduleId:id})});await bootstrap();}
  finally{if(btn){btn.disabled=false;btn.textContent='▶️ تشغيل الآن';}}
}
async function runHrWorkloadCheckNow(){
  const r=await api('/api/hr/check-workload',{method:'POST'});
  if(r.proposalsCount>0){alert(`👩‍💼 رصدت مديرة الموارد البشرية ضغط عمل وأضافت ${r.proposalsCount} مقترح توظيف في قائمة الموافقات!`);await bootstrap();switchTab('approvals');}
  else{alert('✅ جميع الأقسام متوازنة حالياً ولا يوجد ضغط عمل يتطلب توظيفاً إضافياً (أضف 2+ مهام لقسم معين لاختبار التوسع الذاتي).');}
}

function renderSandbox(){
  api('/api/sandbox/git').then(g=>{document.getElementById('gitInfo').innerHTML=`<div class="inspector-block"><strong>حالة Git</strong>${g.isGitRepo?`الفرع الحالي: <strong>${esc(g.branch)}</strong>\nالفروع: ${esc(g.branches.join(', ')||'-')}\nالتعديلات: ${g.changes.length||'لا يوجد'}`:'لا يوجد مستودع Git مهيأ.'}</div>`}).catch(()=>{});
  document.getElementById('sandboxFilesList').innerHTML=(D.sandboxFiles||[]).map(f=>`<div class="inspector-block"><strong>📝 ${esc(f.filename)} (${f.size} bytes)</strong>${esc(f.content.slice(0,300))}</div>`).join('')||'<div class="inspector-block">لا توجد ملفات تجريبية بعد.</div>';
}

function renderOrgChart(){document.getElementById('orgChartContainer').innerHTML=`<div class="org-ceo">👑 المدير التنفيذي (CEO - أنت)</div><div class="org-grid">${D.agents.map(a=>`<div class="org-node"><div style="font-size:20px;margin-bottom:4px;">${esc(a.avatar)}</div><strong>${esc(a.name)}</strong><div style="font-size:11px;color:var(--cyan);">${esc(a.department)}</div><div class="rank-badge">${esc(rankLabel(a.gamification?.rankTitle)||'موظف أساسي')}</div></div>`).join('')}</div>`}


const SOCIAL_DRAFTS_KEY='mdm1_social_drafts_v1';
function loadSocialDrafts(){try{const v=JSON.parse(localStorage.getItem(SOCIAL_DRAFTS_KEY)||'[]');return Array.isArray(v)?v:[];}catch{return [];}}
function saveSocialDrafts(list){localStorage.setItem(SOCIAL_DRAFTS_KEY,JSON.stringify((list||[]).slice(0,100)));}
function socialStatus(msg,cls){const el=document.getElementById('socialStatus'); if(!el)return; el.textContent=msg; el.className='office-status quota '+(cls||'');}
function renderSocialDrafts(){
  const box=document.getElementById('socialDraftsList'); if(!box) return;
  const drafts=loadSocialDrafts();
  box.innerHTML=drafts.length?drafts.map(d=>`
    <div class="approval-card ${esc(d.status||'draft')}">
      <div class="title">${esc(d.provider||'')} · ${esc(d.accountName||d.accountId||'مسودة')}</div>
      <div class="meta">${esc(d.status||'draft')} · ${esc(d.scheduledAt||'بدون جدولة')} · ${esc((d.createdAt||'').replace('T',' ').slice(0,16))}</div>
      <div style="font-size:12px;white-space:pre-wrap;margin-top:6px">${esc((d.text||'').slice(0,280))}</div>
      <div class="row-actions" style="margin-top:8px;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-secondary" data-social-edit="${escAttr(d.id)}">تحميل</button>
        <button class="btn btn-danger" data-social-del="${escAttr(d.id)}">حذف</button>
      </div>
    </div>`).join(''):'<div style="color:var(--muted);font-size:12px">لا توجد مسودات بعد. احفظ مسودة أو أنشئ حملة.</div>';
  box.querySelectorAll('[data-social-del]').forEach(btn=>btn.onclick=()=>{saveSocialDrafts(loadSocialDrafts().filter(x=>x.id!==btn.dataset.socialDel)); renderSocialDrafts();});
  box.querySelectorAll('[data-social-edit]').forEach(btn=>btn.onclick=()=>{
    const d=loadSocialDrafts().find(x=>x.id===btn.dataset.socialEdit); if(!d) return;
    const set=(id,v)=>{const el=document.getElementById(id); if(el) el.value=v||'';};
    set('socialProvider',d.provider); set('socialText',d.text); set('socialImageUrl',d.imageUrl); set('socialLang',d.lang||'ar');
    set('socialScheduleAt', d.scheduledAt ? d.scheduledAt.slice(0,16) : '');
    const acc=document.getElementById('socialAccount'); if(acc) acc.value=d.accountId||'';
    socialStatus('تم تحميل المسودة. لا يوجد نشر تلقائي.', '');
  });
}
async function refreshSocialAccounts(){
  const sel=document.getElementById('socialAccount'); const provider=document.getElementById('socialProvider')?.value||'facebook';
  if(!sel) return;
  sel.innerHTML='<option value="">جارٍ التحميل...</option>';
  try{
    if(!window.MDM1Auth||!MDM1Auth.status||!MDM1Auth.status().googleReady){ sel.innerHTML='<option value="">سجّل دخول Google أولاً</option>'; socialStatus('اربط حساب Google من 🔌 الاتصال ثم اربط حسابات النشر الرسمية.','err'); return; }
    const r=await MDM1Auth.relay('connector_accounts_list',{});
    const accounts=(r&&r.accounts||[]).filter(a=>a.provider===provider && a.status==='connected');
    sel.innerHTML='<option value="">اختر حساباً...</option>'+accounts.map(a=>`<option value="${escAttr(a.account_id)}" data-name="${escAttr(a.account_name||'')}">${esc(a.account_name||a.account_id)} · ${esc(a.account_id)}</option>`).join('');
    socialStatus(accounts.length?`تم تحميل ${accounts.length} حساب مرتبط لـ ${provider}. النشر الحقيقي يتطلب موافقة صريحة.`:'لا يوجد حساب مرتبط لهذه المنصة. استخدم إعداد الموصلات لربط الحساب أولاً.','');
  }catch(e){ sel.innerHTML='<option value="">تعذر التحميل</option>'; socialStatus('تعذر تحميل الحسابات: '+(e&&e.message||e),'err'); }
}
function currentSocialDraft(status){
  const provider=document.getElementById('socialProvider')?.value||'facebook';
  const acc=document.getElementById('socialAccount');
  const accountId=acc?.value||'';
  const accountName=acc?.selectedOptions?.[0]?.dataset?.name||'';
  return {
    id:'soc-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7),
    provider, accountId, accountName,
    lang:document.getElementById('socialLang')?.value||'ar',
    text:(document.getElementById('socialText')?.value||'').trim(),
    imageUrl:(document.getElementById('socialImageUrl')?.value||'').trim(),
    scheduledAt:document.getElementById('socialScheduleAt')?.value||'',
    status:status||'draft',
    createdAt:new Date().toISOString()
  };
}
async function requestSocialApproval(){
  const d=currentSocialDraft('pending_approval');
  if(!d.text){socialStatus('اكتب نص المنشور أولاً.','err'); return;}
  if(!d.accountId){socialStatus('اختر حساباً مرتبطاً. النشر الحقيقي يتطلب حساباً رسمياً مربوطاً.','err'); return;}
  if(d.provider==='instagram' && !/^https:\/\//i.test(d.imageUrl)){socialStatus('Instagram يتطلب رابط صورة HTTPS عام.','err'); return;}
  const details=`[SOCIAL_DRAFT]\nالمنصة: ${d.provider}\nالحساب: ${d.accountName||d.accountId} (${d.accountId})\nاللغة: ${d.lang}\nالجدولة: ${d.scheduledAt||'بدون جدولة'}\nالصورة: ${d.imageUrl||'لا يوجد'}\n\nالنص:\n${d.text}\n\n(لن يتم النشر تلقائياً — يتطلب موافقة صريحة ثم تنفيذ يدوي من مركز النشر.)`;
  try{
    await api('/api/tasks',{method:'POST',body:JSON.stringify({agentId:'marketing-lead',title:`مراجعة ونشر ${d.provider} (يتطلب موافقة)`,description:details,requiresApproval:true})});
    const drafts=loadSocialDrafts(); drafts.unshift(d); saveSocialDrafts(drafts); renderSocialDrafts();
    socialStatus('✅ تم حفظ المسودة وإنشاء مهمة/طلب موافقة. لن يتم أي نشر قبل موافقتك.','ok');
    await bootstrap().catch(()=>{});
  }catch(e){socialStatus('تعذر إنشاء طلب الموافقة: '+(e&&e.message||e),'err');}
}
async function publishSocialApproved(){
  const d=currentSocialDraft('approved_manual');
  if(!d.text||!d.accountId){socialStatus('اختر حساباً واكتب نصاً.','err'); return;}
  if(d.provider==='instagram' && !/^https:\/\//i.test(d.imageUrl)){socialStatus('Instagram يتطلب رابط صورة HTTPS عام.','err'); return;}
  if(!window.confirm('نشر حقيقي بعد موافقة يدوية.\n\nالمنصة: '+d.provider+'\nالحساب: '+(d.accountName||d.accountId)+'\n\nسيتم إرسال المحتوى فقط عبر الموصل الرسمي بعد إصدار إيصال موافقة. هل توافق؟')) return;
  try{
    if(!window.MDM1Auth||!MDM1Auth.status||!MDM1Auth.status().googleReady){socialStatus('يلزم تسجيل دخول Google وربط حساب النشر أولاً.','err'); return;}
    socialStatus('جارٍ إصدار إيصال موافقة موقّع...');
    const intentId='social-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    const approval=await MDM1Auth.relay('connector_issue_approval_receipt',{provider:d.provider,accountId:d.accountId,text:d.text,imageUrl:d.imageUrl,approved:true,intentId});
    if(!approval||!approval.approvalReceipt) throw new Error('لم يصدر إيصال موافقة صالح.');
    socialStatus('جارٍ الإرسال عبر الموصل الرسمي بعد التحقق من الإيصال...');
    const r=await MDM1Auth.relay('connector_send',{provider:d.provider,accountId:d.accountId,text:d.text,imageUrl:d.imageUrl,approved:true,approvalReceipt:approval.approvalReceipt,intentId});
    if(!r||!r.published) throw new Error('لم يؤكد المزود النشر.');
    const drafts=loadSocialDrafts(); d.status='published'; d.publishedAt=new Date().toISOString(); d.providerResult=r.providerResult||{}; drafts.unshift(d); saveSocialDrafts(drafts); renderSocialDrafts();
    socialStatus('✅ تم النشر وأكّد المزود العملية.','ok');
  }catch(e){ socialStatus('فشل النشر: '+(e&&e.message||e),'err'); }
}
function bindAiCenter(){
  bindOrchestrator();
  const byId=(id)=>document.getElementById(id);
  if(byId('aiCenterRefreshBtn') && !byId('aiCenterRefreshBtn').dataset.bound){ byId('aiCenterRefreshBtn').dataset.bound='1'; byId('aiCenterRefreshBtn').onclick=()=>renderAiCenter(); }
  if(byId('aiCenterOpenConnBtn') && !byId('aiCenterOpenConnBtn').dataset.bound){ byId('aiCenterOpenConnBtn').dataset.bound='1'; byId('aiCenterOpenConnBtn').onclick=()=>{ try{ if(window.OfficeStandaloneUI && OfficeStandaloneUI.openConnect) OfficeStandaloneUI.openConnect(); }catch(e){console.warn(e);} }; }
  if(byId('socialRefreshAccountsBtn') && !byId('socialRefreshAccountsBtn').dataset.bound){ byId('socialRefreshAccountsBtn').dataset.bound='1'; byId('socialRefreshAccountsBtn').onclick=refreshSocialAccounts; }
  if(byId('socialProvider') && !byId('socialProvider').dataset.bound){ byId('socialProvider').dataset.bound='1'; byId('socialProvider').onchange=refreshSocialAccounts; }
  if(byId('socialSaveDraftBtn') && !byId('socialSaveDraftBtn').dataset.bound){ byId('socialSaveDraftBtn').dataset.bound='1'; byId('socialSaveDraftBtn').onclick=()=>{ const d=currentSocialDraft('draft'); if(!d.text){socialStatus('اكتب نص المسودة أولاً.','err'); return;} const drafts=loadSocialDrafts(); drafts.unshift(d); saveSocialDrafts(drafts); renderSocialDrafts(); socialStatus('تم حفظ المسودة محلياً. لم يتم أي نشر.','ok'); }; }
  if(byId('socialApprovalBtn') && !byId('socialApprovalBtn').dataset.bound){ byId('socialApprovalBtn').dataset.bound='1'; byId('socialApprovalBtn').onclick=requestSocialApproval; }
  if(byId('socialPublishBtn') && !byId('socialPublishBtn').dataset.bound){ byId('socialPublishBtn').dataset.bound='1'; byId('socialPublishBtn').onclick=publishSocialApproved; }
}
/* ── Social Growth: organic engagement UI ─────────────────────────────────
   Reads and writes only through /api/social-growth (the Office runtime owns
   the data, the audit trail and the approval binding). No external posting
   happens here: a comment is written by the owner and its URL recorded after. */
const GROWTH={data:null,postId:null,variants:[]};
function growthMsg(id,text,cls){const el=document.getElementById(id);if(!el)return;el.textContent=text||'';el.style.color=cls==='err'?'#ff9b9b':cls==='ok'?'#7ee0a8':'var(--muted)';}
function growthOpen(url){if(!url)return;try{window.open(url,'_blank','noopener');}catch(e){}}
async function growthCopy(text){try{await navigator.clipboard.writeText(text);return true;}catch(e){return false;}}
function growthWhen(iso){try{return iso?new Date(iso).toLocaleString('ar'):'—';}catch(e){return iso||'—';}}
function growthChip(text,color){return `<span style="display:inline-block;padding:1px 8px;border-radius:999px;border:1px solid ${color||'var(--border)'};font-size:11px;margin-inline-start:6px">${esc(text)}</span>`;}

async function renderSocialGrowth(){
  const stats=document.getElementById('growthStats'); if(!stats)return;
  let d;
  try{ d=await api('/api/social-growth'); }
  catch(e){ stats.innerHTML=`<div style="color:#ff9b9b">تعذر تحميل بيانات النمو العضوي: ${esc(e&&e.message||e)}</div>`; return; }
  GROWTH.data=d;
  const st=d.stats||{};
  stats.innerHTML=[
    ['الجروبات المكتشفة',st.groups],['المنشورات المحللة',st.posts],['فرص التفاعل',st.opportunities],
    ['بانتظار المراجعة',st.pendingReview],['التعليقات المعتمدة',st.approved],['المنشورة فعليًا',st.posted],
    ['تعليقات واردة',st.inbound],['عملاء محتملون',st.leads]
  ].map(x=>`<div><small>${esc(x[0])}</small><div style="font-size:20px;font-weight:700">${Number(x[1])||0}</div></div>`).join('')
    +`<div style="grid-column:1/-1;font-size:11px;color:var(--muted)">${esc(st.note||'')}</div>`;

  const groups=d.groups||[], posts=d.posts||[], comments=d.comments||[], inbound=d.inbound||[];
  document.getElementById('growthGroupsCount').textContent=groups.length;
  document.getElementById('growthPostsCount').textContent=posts.length;
  document.getElementById('growthCommentsCount').textContent=comments.length;
  document.getElementById('growthInboundCount').textContent=inbound.length;

  const gbox=document.getElementById('growthGroupsList');
  gbox.innerHTML=groups.length?groups.slice().reverse().map(g=>`<div class="approval-item">
    <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>${esc(g.name||g.url)}</strong>${growthChip(g.platform)}${growthChip('ملاءمة '+g.relevance+'%','var(--gold-dim)')}</div>
    <div style="font-size:11px;color:var(--muted)">${esc((g.tags||[]).join(' · '))} · ${esc(growthWhen(g.discoveredAt))}</div>
    ${(g.joinTerms||[]).length?`<div style="font-size:12px">شروط: ${esc((g.joinTerms||[]).join(' | '))}</div>`:''}
    <div style="margin-top:4px"><button class="btn btn-secondary" data-growth="open:${escAttr(encodeURIComponent(g.url))}">فتح الجروب</button></div>
  </div>`).join(''):'<div style="color:var(--muted);font-size:12px">لا جروبات بعد. الصق رابط جروب عام أعلاه.</div>';

  const pbox=document.getElementById('growthPostsList');
  pbox.innerHTML=posts.length?posts.slice().reverse().map(p=>`<div class="approval-item">
    <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>${esc(p.title||p.url)}</strong>${growthChip(p.platform)}${growthChip(p.status==='new'?'جديد':'محلل','var(--border)')}</div>
    ${p.excerpt?`<div style="font-size:12px;color:var(--muted);margin:4px 0">${esc(p.excerpt.slice(0,220))}</div>`:''}
    <div style="font-size:11px;color:var(--muted)">${esc(growthWhen(p.discoveredAt))}</div>
    <div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap">
      <button class="btn btn-secondary" data-growth="open:${escAttr(encodeURIComponent(p.url))}">فتح المنشور</button>
      <button class="btn btn-primary" data-growth="suggest:${escAttr(p.id)}">اقترح تعليقًا</button>
    </div>
  </div>`).join(''):'<div style="color:var(--muted);font-size:12px">لا منشورات بعد.</div>';

  const cbox=document.getElementById('growthCommentsList');
  cbox.innerHTML=comments.length?comments.map(c=>{
    const chip=c.status==='posted'?growthChip('منشور فعليًا','#2f7d4f')
      :c.status==='approved'?growthChip('معتمد منك · '+(c.approvalStatus||'بانتظار الموافقة'),'var(--gold-dim)')
      :c.status==='rejected'?growthChip('مرفوض','#7d2f2f')
      :growthChip('بانتظار المراجعة','var(--border)');
    const actions=[];
    if(c.status==='needs_review') actions.push(`<button class="btn btn-primary" data-growth="approve:${escAttr(c.id)}">اعتماد</button>`,
      `<button class="btn btn-secondary" data-growth="reject:${escAttr(c.id)}">رفض</button>`,
      `<button class="btn btn-secondary" data-growth="edit:${escAttr(c.id)}">تعديل</button>`);
    actions.push(`<button class="btn btn-secondary" data-growth="copy:${escAttr(c.id)}">نسخ التعليق</button>`,
      `<button class="btn btn-secondary" data-growth="open:${escAttr(encodeURIComponent(c.postUrl))}">فتح المنشور</button>`);
    const postedBlock=c.status==='posted'
      ? `<div style="font-size:12px;color:#7ee0a8">سُجّل منشورًا: <a href="${escAttr(c.postedUrl)}" target="_blank" rel="noopener noreferrer">${esc(c.postedUrl)}</a> · ${esc(growthWhen(c.postedAt))}</div>`
      : (c.approvalStatus==='approved'||c.approvalStatus==='executed')
        ? `<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><input data-posted-url="${escAttr(c.id)}" placeholder="رابط تعليقك الفعلي بعد كتابته" style="flex:2 1 220px"><button class="btn btn-secondary" data-growth="posted:${escAttr(c.id)}">تسجيل التعليق المنشور</button></div>`
        : '';
    return `<div class="approval-item">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>${esc(c.platform)} · ${esc(c.postTitle||c.postUrl).slice(0,80)}</strong>${chip}</div>
      <div style="margin:6px 0;white-space:pre-wrap">${esc(c.text)}</div>
      ${c.reason?`<div style="font-size:12px;color:var(--muted)">سبب الاقتراح: ${esc(c.reason)}</div>`:''}
      ${c.approvalStatus&&c.approvalStatus!=='approved'&&c.approvalStatus!=='executed'?`<div style="font-size:11px;color:#ffb36b">حالة موافقة المكتب: ${esc(c.approvalStatus)}${c.approvalValid?'':' — الارتباط غير صالح (تغيّر النص أو الوجهة أو رُفضت)'}</div>`:''}
      <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">${actions.join('')}</div>
      ${postedBlock}
    </div>`;
  }).join(''):'<div style="color:var(--muted);font-size:12px">لا اقتراحات بعد.</div>';

  const ibox=document.getElementById('growthInboundList');
  ibox.innerHTML=inbound.length?inbound.map(x=>`<div class="approval-item">
    <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>${esc(x.author||'زائر')}</strong>${growthChip(x.intent)}${growthChip('نية '+x.leadScore,'var(--gold-dim)')}</div>
    <div style="font-size:12px;margin:4px 0">${esc(x.text)}</div>
    <div style="font-size:11px;color:var(--muted)">${esc(x.postUrl||'')} · ${esc(growthWhen(x.capturedAt))}</div>
    ${x.suggestedReply?`<div style="margin-top:6px;padding:8px;border:1px dashed var(--border);border-radius:8px;font-size:13px">رد مقترح: ${esc(x.suggestedReply)}</div>`:''}
    <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">
      ${x.suggestedReply?`<button class="btn btn-secondary" data-growth="copyreply:${escAttr(x.id)}">نسخ الرد</button>`:''}
      ${x.crmCustomerId?`<span style="font-size:12px;color:#7ee0a8">في CRM: ${esc(x.crmCustomerId)}</span>`:`<button class="btn btn-primary" data-growth="crm:${escAttr(x.id)}">إضافة إلى CRM</button>`}
      ${x.postUrl?`<button class="btn btn-secondary" data-growth="open:${escAttr(encodeURIComponent(x.postUrl))}">فتح المنشور</button>`:''}
    </div>
  </div>`).join(''):'<div style="color:var(--muted);font-size:12px">لا تعليقات واردة مسجلة بعد.</div>';

  const comps=d.competitors||[], csum=d.competitorSummary||{};
  document.getElementById('growthCompetitorsCount').textContent=comps.length;
  const cmap={};(csum.topWeaknesses||[]).forEach(w=>{cmap[w.category]=w;});
  document.getElementById('growthCompetitorsList').innerHTML=comps.length?comps.map(c=>{
    const weak=Object.keys(c.weaknesses||{}).sort((a,b)=>(c.weaknesses[b]||0)-(c.weaknesses[a]||0)).slice(0,5);
    const pos=(k)=>window.MDM1SocialGrowth?MDM1SocialGrowth.counterPosition(k):{label:k,approach:'',proof:''};
    return `<div class="approval-item">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>${esc(c.name)}</strong>
        <span style="font-size:11px;color:var(--muted)">${esc(c.platform||'')} · ${esc(c.pricing||'')} · ${Number(c.reviewCount)||0} تقييم</span></div>
      ${c.url?`<div style="font-size:11px;color:var(--muted)">${esc(c.url)}</div>`:''}
      ${(c.strengths||[]).length?`<div style="font-size:12px;margin-top:4px">💪 قوته: ${(c.strengths||[]).map(x=>esc(x)).join(' · ')}</div>`:''}
      ${weak.length?`<div style="margin-top:6px">${weak.map(k=>{const w=pos(k);return `<div style="font-size:12px;margin:3px 0">⚠️ ${esc(w.label)} (${c.weaknesses[k]}) → <span style="color:#7ee0a8">${esc(w.approach||'')}</span></div>`;}).join('')}</div>`:''}
      ${(c.reviewQuotes||[]).length?`<details style="font-size:11px;color:var(--muted);margin-top:4px"><summary>اقتباسات التقييمات</summary>${(c.reviewQuotes||[]).slice(0,4).map(q=>`<div>— ${esc(q)}</div>`).join('')}</details>`:''}
      <textarea data-review-input="${escAttr(c.id)}" rows="2" style="width:100%;margin-top:6px" placeholder="الصق تقييمات/تعليقات العملاء عليه (عامة)..."></textarea>
      <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn btn-primary" data-growth="analyze:${escAttr(c.id)}">تحليل التقييمات</button>
        <button class="btn btn-secondary" data-growth="ctask:${escAttr(c.id)}:web-research-team">مهمة للبحث</button>
        <button class="btn btn-secondary" data-growth="ctask:${escAttr(c.id)}:marketing-lead">مهمة للتسويق</button>
        <button class="btn btn-secondary" data-growth="ctask:${escAttr(c.id)}:content-creator">مهمة للمحتوى</button>
        ${c.url?`<button class="btn btn-secondary" data-growth="open:${escAttr(encodeURIComponent(c.url))}">فتح صفحته</button>`:''}
      </div>
    </div>`;
  }).join(''):'<div style="color:var(--muted);font-size:12px">لا منافسين بعد. أضف رابط صفحة منافس عامة.</div>';

  const events=(d.events||[]).slice(0,8);
  document.getElementById('growthReport').innerHTML=`
    <div style="display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-bottom:10px">
      <div><small>تعليقات جُهّزت</small><div style="font-weight:700">${comments.length}</div></div>
      <div><small>اعتُمدت</small><div style="font-weight:700">${comments.filter(c=>c.status==='approved'||c.status==='posted').length}</div></div>
      <div><small>نُشرت فعليًا (برابط)</small><div style="font-weight:700">${comments.filter(c=>c.status==='posted'&&c.postedUrl).length}</div></div>
      <div><small>جروبات عالية الملاءمة (60+)</small><div style="font-weight:700">${groups.filter(g=>Number(g.relevance)>=60).length}</div></div>
    </div>
    <div style="font-size:11px;color:var(--muted);margin-bottom:6px">نتائج التفاعل (إعجابات/ردود) تُقرأ من المنصة نفسها وتُسجَّل يدويًا؛ لا نعرض رقمًا لم نقسه.</div>
    <div style="font-size:12px"><strong>آخر الأحداث:</strong>${events.length?`<ul style="margin:4px 0;padding-inline-start:18px">${events.map(e=>`<li>${esc(growthWhen(e.at))} — ${esc(e.summary)}</li>`).join('')}</ul>`:'<div style="color:var(--muted)">لا أحداث بعد.</div>'}</div>`;
  bindGrowth();
}

function bindGrowth(){
  const r=document.getElementById('growthRefreshBtn'); if(r&&!r.dataset.bound){r.dataset.bound='1';r.onclick=()=>renderSocialGrowth();}
  const d=document.getElementById('growthDiscoverBtn'); if(d&&!d.dataset.bound){d.dataset.bound='1';d.onclick=growthDiscover;}
  const cs=document.getElementById('growthCommentSaveBtn'); if(cs&&!cs.dataset.bound){cs.dataset.bound='1';cs.onclick=growthSaveComment;}
  const is=document.getElementById('growthInboundSaveBtn'); if(is&&!is.dataset.bound){is.dataset.bound='1';is.onclick=growthSaveInbound;}
  const ca=document.getElementById('growthCompetitorAddBtn'); if(ca&&!ca.dataset.bound){ca.dataset.bound='1';ca.onclick=growthAddCompetitor;}
  ['growthGroupsList','growthPostsList','growthCommentsList','growthInboundList','growthVariants'].forEach(id=>{
    const box=document.getElementById(id);
    if(box&&!box.dataset.bound){box.dataset.bound='1';box.addEventListener('click',growthDelegated);}
  });
}

async function growthDiscover(){
  const raw=(document.getElementById('growthDiscoverRaw')?.value||'').trim();
  if(!raw){growthMsg('growthDiscoverStatus','الصق رابطًا أو أكثر أولًا.','err');return;}
  growthMsg('growthDiscoverStatus','جارٍ الاستيراد...');
  try{
    const r=await api('/api/social-growth/discover',{method:'POST',body:JSON.stringify({raw,
      groupName:document.getElementById('growthGroupName')?.value||'',
      groupAbout:document.getElementById('growthGroupAbout')?.value||''})});
    growthMsg('growthDiscoverStatus',`تم: ${r.addedGroups} جروب و${r.addedPosts} منشور جديد. مكرر: ${(r.duplicates||{}).groups||0}/${(r.duplicates||{}).posts||0}. غير صالح: ${(r.invalid||[]).length}.`,'ok');
    document.getElementById('growthDiscoverRaw').value='';
    await renderSocialGrowth();
  }catch(e){growthMsg('growthDiscoverStatus','فشل: '+(e&&e.message||e),'err');}
}

function growthSuggest(postId){
  const post=(GROWTH.data?.posts||[]).find(p=>p.id===postId);
  if(!post||!window.MDM1SocialGrowth){return;}
  GROWTH.postId=postId;
  GROWTH.variants=MDM1SocialGrowth.suggestComments({title:post.title,excerpt:post.excerpt,platform:post.platform},{linkAllowed:true,wantMore:true});
  const label=document.getElementById('growthComposerPost');
  if(label)label.textContent='— '+post.platform+' · '+(post.title||post.url).slice(0,60);
  const vbox=document.getElementById('growthVariants');
  if(vbox)vbox.innerHTML=GROWTH.variants.map((v,i)=>`<button class="btn btn-secondary" data-growth="variant:${i}" title="${escAttr(v.angle)}">${esc(v.angle)}${v.includesLink?' 🔗':''}</button>`).join('');
  const ta=document.getElementById('growthCommentText');
  if(ta&&GROWTH.variants[0])ta.value=GROWTH.variants[0].text;
  growthMsg('growthCommentStatus',post.platform==='reddit'
    ?'ريدت: علّق بقيمة فقط بلا روابط ترويجية في مجتمعات الآخرين (قواعد ريدت). اقتراحات محلية من قواعد الجودة.'
    :'اقتراحات من قواعد الجودة المحلية (ليست من نموذج). عدّل النص قبل الحفظ إن أردت.');
}

async function growthSaveComment(){
  if(!GROWTH.postId){growthMsg('growthCommentStatus','اختر منشورًا أولًا من القائمة.','err');return;}
  const text=(document.getElementById('growthCommentText')?.value||'').trim();
  if(text.length<20){growthMsg('growthCommentStatus','اكتب تعليقًا فعليًا (20 حرفًا على الأقل).','err');return;}
  try{
    await api('/api/social-growth/comments',{method:'POST',body:JSON.stringify({
      postId:GROWTH.postId,text,reason:document.getElementById('growthCommentReason')?.value||'',
      variants:GROWTH.variants.map(v=>v.text)})});
    growthMsg('growthCommentStatus','تم الحفظ كاقتراح للمراجعة — لم يُنشر شيء.','ok');
    document.getElementById('growthCommentText').value='';
    await renderSocialGrowth();
  }catch(e){growthMsg('growthCommentStatus','فشل: '+(e&&e.message||e),'err');}
}

async function growthSaveInbound(){
  const text=(document.getElementById('growthInboundText')?.value||'').trim();
  if(!text){growthMsg('growthInboundStatus','الصق نص التعليق الوارد.','err');return;}
  try{
    const r=await api('/api/social-growth/inbound',{method:'POST',body:JSON.stringify({
      postUrl:document.getElementById('growthInboundUrl')?.value||'',
      author:document.getElementById('growthInboundAuthor')?.value||'',text})});
    growthMsg('growthInboundStatus',`سُجّل (${r.inbound.intent}، نية ${r.inbound.leadScore}). لم يُرسل أي رد.`,'ok');
    document.getElementById('growthInboundText').value='';
    await renderSocialGrowth();
  }catch(e){growthMsg('growthInboundStatus','فشل: '+(e&&e.message||e),'err');}
}

async function growthAddCompetitor(){
  const url=(document.getElementById('growthCompetitorUrl')?.value||'').trim();
  if(!url){growthMsg('growthCompetitorStatus','أدخل رابط صفحة المنافس.','err');return;}
  try{
    const r=await api('/api/social-growth/competitors',{method:'POST',body:JSON.stringify({
      url,
      name:document.getElementById('growthCompetitorName')?.value||'',
      pricing:document.getElementById('growthCompetitorPricing')?.value||'',
      strengths:document.getElementById('growthCompetitorStrengths')?.value||''})});
    growthMsg('growthCompetitorStatus',`تم حفظ المنافس: ${r.competitor.name}.`,`ok`);
    ['growthCompetitorUrl','growthCompetitorName','growthCompetitorPricing','growthCompetitorStrengths'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
    await renderSocialGrowth();
  }catch(e){growthMsg('growthCompetitorStatus','فشل: '+(e&&e.message||e),'err');}
}

async function growthDelegated(ev){  const btn=ev.target.closest('[data-growth]'); if(!btn)return;
  const [action,arg]=String(btn.dataset.growth).split(':');
  const d=GROWTH.data||{};
  if(action==='open'){growthOpen(decodeURIComponent(arg||''));return;}
  if(action==='variant'){
    const v=GROWTH.variants[Number(arg)];
    const ta=document.getElementById('growthCommentText');
    if(v&&ta)ta.value=v.text;
    return;
  }
  if(action==='suggest'){growthSuggest(arg);return;}
  if(action==='copy'){
    const c=(d.comments||[]).find(x=>x.id===arg);
    if(c&&await growthCopy(c.text))btn.textContent='✓ نُسخ';
    return;
  }
  if(action==='copyreply'){
    const x=(d.inbound||[]).find(i=>i.id===arg);
    if(x&&await growthCopy(x.suggestedReply||''))btn.textContent='✓ نُسخ';
    return;
  }
  if(action==='approve'||action==='reject'){
    if(!window.confirm(action==='approve'?'فتح طلب موافقة المكتب على هذا التعليق؟ لن يُنشر شيء تلقائيًا.':'رفض هذا التعليق؟'))return;
    try{ await api(`/api/social-growth/comments/${encodeURIComponent(arg)}/review`,{method:'POST',body:JSON.stringify({decision:action})}); await renderSocialGrowth(); }
    catch(e){alert('فشل: '+(e&&e.message||e));}
    return;
  }
  if(action==='edit'){
    const c=(d.comments||[]).find(x=>x.id===arg);
    const next=window.prompt('النص الجديد للتعليق (أي تعديل يُبطل الموافقة السابقة):',c?c.text:'');
    if(next==null)return;
    try{ await api(`/api/social-growth/comments/${encodeURIComponent(arg)}/review`,{method:'POST',body:JSON.stringify({decision:'edit',text:next.trim()})}); await renderSocialGrowth(); }
    catch(e){alert('فشل: '+(e&&e.message||e));}
    return;
  }
  if(action==='posted'){
    const input=document.querySelector(`[data-posted-url="${arg}"]`);
    const url=(input?.value||'').trim();
    if(!url){alert('ألصق رابط تعليقك الفعلي أولًا.');return;}
    try{ await api(`/api/social-growth/comments/${encodeURIComponent(arg)}/posted`,{method:'POST',body:JSON.stringify({url})}); await renderSocialGrowth(); }
    catch(e){alert('فشل: '+(e&&e.message||e));}
    return;
  }
  if(action==='crm'){
    try{ const r=await api(`/api/social-growth/inbound/${encodeURIComponent(arg)}/to-crm`,{method:'POST',body:'{}'}); alert('أُضيف إلى CRM: '+r.customerId); await renderSocialGrowth(); }
    catch(e){alert('فشل: '+(e&&e.message||e));}
    return;
  }
  if(action==='analyze'){
    const input=document.querySelector(`[data-review-input="${arg}"]`);
    const text=(input?.value||'').trim();
    if(text.length<10){alert('الصق نص تقييم حقيقي أولًا.');return;}
    try{
      const r=await api(`/api/social-growth/competitors/${encodeURIComponent(arg)}/reviews`,{method:'POST',body:JSON.stringify({text})});
      if(input)input.value='';
      await renderSocialGrowth();
      if((r.counters||[]).length) alert('تم التحليل:\n'+(r.counters||[]).map(x=>x.label+': '+x.approach).join('\n'));
    }catch(e){alert('فشل: '+(e&&e.message||e));}
    return;
  }
  if(action==='ctask'){
    const [cid,agentId]=String(arg).split(':');
    try{ const r=await api(`/api/social-growth/competitors/${encodeURIComponent(cid)}/task`,{method:'POST',body:JSON.stringify({agentId})}); alert('أُسندت المهمة إلى '+r.agentId+' (#'+r.taskId+')'); await renderSocialGrowth(); }
    catch(e){alert('فشل: '+(e&&e.message||e));}
    return;
  }
}

async function renderOrchestrator(){
  const box=document.getElementById('orcPlans'); const status=document.getElementById('orcStatus');
  if(!box) return;
  try{
    const r=await api('/api/orchestrator/plans');
    const plans=(r&&r.plans)||[];
    const modeSel=document.getElementById('orcModeSel');
    if(modeSel && r && r.mode) modeSel.value=r.mode;
    const modeNote = r && r.mode==='cloud'
      ? 'الوضع السحابي: اعتماد الخطة يحفظها في Supabase لينفذها Worker Cloudflare Cron بعد إغلاق المتصفح (يتطلب تسجيل دخول Google وتطبيق migrations في بيئة الاختبار أولاً).'
      : 'الوضع المحلي: التنفيذ داخل هذا التبويب فقط.';
    if(status) status.textContent = `${modeNote} عدد الخطط: ${plans.length}. الخطط محدودة بحدود خطوات/استدعاءات/ميزانية/مهلة.`;
    box.innerHTML = plans.length ? plans.slice(0,5).map(p=>{
      const steps=(p.steps||[]).map(s=>`<li>${esc(s.status)} — ${esc(s.agentId)}: ${esc(s.title)}${s.error?` <span style="color:#ff9b9b">(${esc(String(s.error))})</span>`:''}</li>`).join('');
      const cloudBadge = p.cloudEnqueued ? ' · ☁️ محفوظة سحابيًا' : (p.cloudStatus==='enqueue_failed' ? ' · ⚠️ فشل الحفظ السحابي (تنفيذ محلي احتياطي)' : '');
      return `<div class="approval-card ${esc(p.status||'')}">
        <div class="title">${esc(p.goal||'خطة')}</div>
        <div class="meta">الحالة: ${esc(p.status)}${cloudBadge} · خطوات: ${(p.steps||[]).length} · استدعاءات النموذج: ${esc((p.counters&&p.counters.modelCalls)||0)}/${esc((p.limits&&p.limits.maxModelCalls)||0)} · تكلفة: $${Number((p.counters&&p.counters.costUsd)||0).toFixed(4)}</div>
        <ul style="font-size:12px;line-height:1.7;margin:8px 0 0 18px">${steps}</ul>
        <div class="row-actions" style="margin-top:8px;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-primary" data-orc-act="approve" data-orc-id="${escAttr(p.id)}">اعتماد</button>
          <button class="btn btn-secondary" data-orc-act="tick" data-orc-id="${escAttr(p.id)}">تنفيذ خطوة</button>
          <button class="btn btn-secondary" data-orc-act="pause" data-orc-id="${escAttr(p.id)}">إيقاف مؤقت</button>
          <button class="btn btn-secondary" data-orc-act="resume" data-orc-id="${escAttr(p.id)}">استئناف</button>
          <button class="btn btn-danger" data-orc-act="cancel" data-orc-id="${escAttr(p.id)}">إلغاء</button>
        </div>
      </div>`;
    }).join('') : '<div style="color:var(--muted);font-size:12px">لا توجد خطط.</div>';
    box.querySelectorAll('[data-orc-act]').forEach(btn=>btn.onclick=async ()=>{
      const id=btn.dataset.orcId; const act=btn.dataset.orcAct;
      try{
        if(act==='tick') await api(`/api/orchestrator/${encodeURIComponent(id)}/tick`,{method:'POST',body:'{}'});
        else await api(`/api/orchestrator/${encodeURIComponent(id)}/${act}`,{method:'POST',body:JSON.stringify(act==='cancel'?{reason:'ألغاه المدير من الواجهة'}:{})});
        await renderOrchestrator();
        await bootstrap().catch(()=>{});
      }catch(e){ if(status) status.textContent='خطأ: '+(e&&e.message||e); }
    });
  }catch(e){ if(status) status.textContent='تعذر تحميل الخطط: '+(e&&e.message||e); }
}
function bindOrchestrator(){
  const create=document.getElementById('orcCreateBtn');
  const refresh=document.getElementById('orcRefreshBtn');
  const modeSel=document.getElementById('orcModeSel');
  if(modeSel && !modeSel.dataset.bound){ modeSel.dataset.bound='1'; modeSel.onchange=async ()=>{
    const status=document.getElementById('orcStatus');
    try{
      const r=await api('/api/orchestrator/mode',{method:'POST',body:JSON.stringify({mode:modeSel.value})});
      if(status) status.textContent = r && r.mode==='cloud'
        ? 'تم التبديل إلى الوضع السحابي. اعتماد الخطة القادمة سيحفظها في Supabase (office_ceo_enqueue_plan).'
        : 'تم التبديل إلى الوضع المحلي. التنفيذ داخل المتصفح فقط.';
      await bootstrap().catch(()=>{});
    }catch(e){ if(status) status.textContent='تعذر تبديل الوضع: '+(e&&e.message||e); }
  };}
  if(create && !create.dataset.bound){ create.dataset.bound='1'; create.onclick=async ()=>{
    const goal=(document.getElementById('orcGoal')?.value||'').trim();
    const status=document.getElementById('orcStatus');
    if(!goal){ if(status) status.textContent='اكتب الهدف أولاً.'; return; }
    create.disabled=true;
    try{ await api('/api/orchestrator/plan',{method:'POST',body:JSON.stringify({goal,maxSteps:6,maxModelCalls:12,maxRetries:1})}); if(status) status.textContent='تم إنشاء الخطة. راجعها ثم اضغط اعتماد.'; document.getElementById('orcGoal').value=''; await renderOrchestrator(); }
    catch(e){ if(status) status.textContent='تعذر إنشاء الخطة: '+(e&&e.message||e); }
    finally{ create.disabled=false; }
  };}
  if(refresh && !refresh.dataset.bound){ refresh.dataset.bound='1'; refresh.onclick=renderOrchestrator; }
}
async function renderAiCenter(){
  bindAiCenter();
  renderSocialDrafts();
  renderOrchestrator().catch(()=>{});
  const box=(id)=>document.getElementById(id);
  try{
    const b = await api('/api/bootstrap');
    const p=b.providerStatus||{}; const c=b.providerConfig||{}; const agents=b.agents||[]; const tasks=(b.state&&b.state.tasks)||[];
    const usage=(b.state&&b.state.usageStats)||{totalTokens:0,totalCostUsd:0,byAgent:{}};
    const budget=p.budget||{};
    if(box('aiProvidersBox')) box('aiProvidersBox').textContent =
      `الوضع: ${c.provider||'—'} | النموذج: ${c.model||'—'} | متصل: ${p.connected?'نعم':'لا'}\n`+
      `Zen: ${p.zen?.connected?'متاح':'غير متصل'} | Groq: ${p.groq?.connected?'متاح':'غير متصل'} | OpenRouter: ${p.openrouter?.connected?'متاح':'غير متصل'} | OpenAI: ${p.openai?.connected?'متاح/مهيأ':'غير متصل'} (مدفوع) | Gemini: ${p.gemini?.connected?'متاح':'غير متصل'} (تصنيف مجاني تقديري بالاسم)\n`+
      `سقف شهري: ${budget.budgetUsd?('$'+Number(budget.budgetUsd).toFixed(2)):'غير مضبوط'} | المنفق: $${Number(budget.spentUsd||usage.totalCostUsd||0).toFixed(4)} | حد الطلب: ${budget.maxRequestChars||'—'} حرف`;
    if(box('aiUsageBox')) box('aiUsageBox').textContent =
      `إجمالي التوكنز: ${Number(usage.totalTokens||0)}\nالتكلفة المقدّرة: $${Number(usage.totalCostUsd||0).toFixed(6)}\n`+
      `الطلبات المسجلة: ${(p.quota&&p.quota.calls)||0} | نماذج محدودة مؤقتاً: ${(p.quota&&p.quota.limited)||0}\n`+
      `ملاحظة: التكلفة تُحسب من بيانات الاستخدام/التسعير المتاحة من المزود؛ إن غاب التسعير لا يتم اختراع تكلفة.`;
    const pending=(b.state&&b.state.approvals||[]).filter(a=>a.status==='pending').length;
    const high=(b.state&&b.state.approvals||[]).filter(a=>a.status==='pending' && a.risk==='high').length;
    if(box('aiSecurityBox')) box('aiSecurityBox').textContent =
      `طلبات موافقة معلقة: ${pending} (عالية الخطورة: ${high})\n`+
      `الخزنة: ${p.vault?.exists?(p.vault.unlocked?'مفتوحة':'مقفلة'):'غير مُنشأة'} | المزامنة: ${p.sync?.enabled?'مفعلة':'محلية فقط'}\n`+
      `سجل التدقيق: ${(b.auditLog||[]).length} آخر عنصر محمّل | MCP/الموصلات: تعرض للقراءة فقط، والإجراءات الخارجية تتطلب موافقة.\n`+
      `حماية: المفاتيح في الخزنة المحلية المشفرة/Relay server-side؛ لا تُكتب الأسرار في السجل.`;
    const working=agents.filter(a=>a.status==='working').length;
    const queued=tasks.filter(t=>t.status==='queued'||t.status==='working').length;
    if(box('aiAgentsBox')) box('aiAgentsBox').textContent =
      `الوكلاء: ${agents.length} | يعمل الآن: ${working} | مهام نشطة/قيد الانتظار: ${queued}\n`+
      `الموافقة مطلوبة للنشر/الإرسال/الإجراءات الخارجية الحساسة. يمكن إيقاف التشغيل من وضع الطوارئ.`;
  }catch(e){
    ['aiProvidersBox','aiUsageBox','aiSecurityBox','aiAgentsBox'].forEach(id=>{const el=box(id); if(el) el.textContent='تعذر تحميل البيانات: '+(e&&e.message||e);});
  }
  refreshSocialAccounts().catch(()=>{});
}
document.addEventListener('DOMContentLoaded', bindAiCenter);
function renderAuditCost(){
  const ba=(D.state.usageStats&&D.state.usageStats.byAgent)||{};
  document.getElementById('costBreakdown').innerHTML=D.agents.map(a=>{const s=ba[a.id]||{tokens:0,costUsd:0};return `<div class="task-card"><strong>${esc(a.avatar)} ${esc(a.name)}</strong><div>${esc(s.tokens)} tokens</div><small>${Number(s.costUsd).toFixed(5)}</small></div>`;}).join('');
  renderAuditRows(D.auditLog||[]);
  renderTrust();
}

const TRUST_LABELS={publish:'نشر تسويقي',payment:'دفع',hire:'تعيين',deploy:'نشر تقني',contract:'عقد',data:'بيانات وصلاحيات',agent_proposal:'مقترح عام'};
async function renderTrust(){
  try{
    const r=await api('/api/trust');
    const cb=document.getElementById('autoTrustToggle'); if(cb)cb.checked=!!r.enabled;
    const el=document.getElementById('trustList'); if(!el)return;
    const items=r.categories||[];
    el.innerHTML=items.map(c=>`<div class="inspector-block"><strong>${esc(TRUST_LABELS[c.actionType]||c.actionType)}</strong> — ${c.approved}/${c.decisions} اعتماد (${c.approvalRate}%) • ${esc(c.risk==='low'?'منخفض الخطورة':c.risk)} <span style="color:${c.ready?'var(--gold-bright)':'var(--muted)'}">${c.autoExecute?'⚡ تلقائي':c.ready?'✅ جاهز — يحتاج تفعيلك':'⏳ قيد التعلّم'}</span></div>`).join('')||'<div class="inspector-block">لا توجد قرارات بعد؛ ستُبنى الثقة من اعتمادتك للمقترحات.</div>';
  }catch(e){}
}
async function toggleAutoTrust(on){
  try{await api('/api/trust/toggle',{method:'POST',body:JSON.stringify({enabled:on})});await renderTrust();}
  catch(e){alert(e.message);await renderTrust()}
}

function renderAuditRows(entries){
  const el=document.getElementById('auditLogList'); if(!el)return;
  el.innerHTML=(entries||[]).map(e=>`<div class="approval-card audit-hit"><div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;"><div><div style="font-size:11px;color:var(--cyan);">${esc(e.timestamp)} • <strong class="audit-term">${esc(e.eventType)}</strong> • <span class="audit-term">${esc(e.actor)}</span></div><div style="font-size:12px;"><span class="audit-term">${esc(e.summary)}</span></div></div><button class="btn btn-secondary" data-act="explainDecision" data-args="${escAttr(JSON.stringify([e.id]))}">أعد شرح هذا القرار</button></div></div>`).join('')||'<div class="approval-card">لا توجد نتائج مطابقة.</div>';
}

/* Verifiable decision explanation: who proposed, which model, what QA said,
   which sources were used and the hash-chain position. All values are escaped. */
function explainDecision(id){
  const list=(D.auditLog||[]).concat(D.state?.auditLog||[]);
  const e=list.find(x=>x?.id===id);
  if(!e){alert('لم يتم العثور على القرار.');return;}
  const m=e.meta||{}, dl=D.state?.decisionLog||[];
  const decision=dl.find(x=>x.id===m.decisionId)||dl.find(x=>x.approvalId===m.id)||null;
  const fmt=v=>v==null||v===''?'—':(typeof v==='object'?JSON.stringify(v):String(v));
  const lines=[
    `الحدث: ${fmt(e.eventType)}`,
    `الوقت: ${fmt(e.timestamp)}`,
    `الجهة: ${fmt(e.actor)}`,
    `الملخص: ${fmt(e.summary)}`,
    `من اقترح: ${fmt(decision?.agentId||m.agentId||m.proposedBy)}`,
    `النموذج: ${fmt(decision?.model||m.model||m.modelId)}`,
    `نوع الإجراء: ${fmt(decision?.actionType||m.actionType)}`,
    `القرار: ${fmt(decision?.decision||m.decision)}`,
    `السبب: ${fmt(decision?.reason||m.reason)}`,
    `حالة الجودة: ${fmt(decision?.qualityStatus||m.qualityStatus||m.quality?.status)}`,
    `آراء الجودة: ${fmt(decision?.qualityVerdicts||m.quality?.verdicts)}`,
    `نماذج الجودة: ${fmt(decision?.qualityModels||m.quality?.models)}`,
    `الفريق الأحمر: ${fmt(decision?.redTeam||m.redTeam)}`,
    `المصادر: ${fmt(m.sources)}`,
    `سلسلة التدقيق — الحالية: ${fmt(e.hash)}`,
    `سلسلة التدقيق — السابقة: ${fmt(e.prevHash)}`
  ];
  const box=document.getElementById('decisionExplain'); if(!box)return;
  box.textContent=lines.join('\n');
  document.getElementById('decisionModal').classList.remove('hidden');
}

async function searchAudit(q){
  try{const r=await api('/api/audit/search?q='+encodeURIComponent(q));renderAuditRows(r.entries||[]);}catch(e){renderAuditRows([])}
}

async function renderIntegrations(){
  const o=D.outgoingWebhooks||{};
  let tgLinked=Boolean(D.telegramEnabled);
  try{
    if(window.MDM1Auth&&MDM1Auth.status&&MDM1Auth.status().googleReady){
      const r=await MDM1Auth.relay('identity_get',{});
      const i=(r&&r.identities)||r||{};
      tgLinked=Boolean(i.telegram);
    }
  }catch(e){}
  const rel=relayEndpoint();
  const relayHint=rel?'':" — ويحتاج Relay منشورًا (غير موجود حاليًا).";
  document.getElementById('integrationsStatus').innerHTML=`
    <div class="webhook-card"><strong>📱 Telegram</strong><div style="font-size:12px;color:var(--muted);margin:4px 0;">${tgLinked?'🟢 مربوط بحسابك':(rel?'⚪ غير مربوط — اضغط «تليجرام» بالأعلى للربط':'⚪ غير مربوط — الربط يحتاج Relay منشورًا ثم تسجيل الدخول بـGoogle')}</div></div>
    <div class="webhook-card"><strong>⚡ n8n / Make</strong><div style="font-size:12px;color:var(--muted);margin:4px 0;">${o.n8n?'🟢 مهيأ':('🟡 غير مهيأ — أضف رابط n8n/Make من الإعدادات'+relayHint)}</div><button class="btn btn-secondary" data-act="testWebhook" data-args="'["n8n"]'">اختبار</button></div>
    <div class="webhook-card"><strong>📣 التسويق</strong><div style="font-size:12px;color:var(--muted);margin:4px 0;">${o.marketing?'🟢 مهيأ':('🟡 غير مهيأ — أضف رابط التسويق من الإعدادات'+relayHint)}</div><button class="btn btn-secondary" data-act="testWebhook" data-args="'["marketing"]'">اختبار</button></div>
  `;
  document.getElementById('webhooksGrid').innerHTML=(D.state.webhooks||[]).map(w=>`<div class="webhook-card"><strong>${esc(w.name)}</strong><code>${esc(w.method)} ${esc(w.endpoint)}</code><div style="font-size:12px;color:var(--muted);">أمان: ${w.securityReviewed?'🛡️ معتمد':'⏳ بانتظار المراجعة'} • الحالة: <strong>${esc(w.status)}</strong></div></div>`).join('');
  renderMcpDirectory();
}
/* One place that turns a relay failure into "what happened + what to do next"
   in a single Arabic line, instead of one vague prefix for every cause. */
function relayEndpoint(){
  try{return String((window.MDM1Office&&MDM1Office.syncStatus&&MDM1Office.syncStatus().endpoint)||'');}catch(e){return '';}
}
function relayWhy(err,prefix){
  const msg=String(err&&err.message||err||'');
  if(!relayEndpoint())return prefix+': لا يوجد عنوان Relay — الصق عنوانه في ⚙️ الإعدادات ← Supabase Relay URL، أو انشر relay أولًا.';
  if(/\b404\b/.test(msg))return prefix+': خدمة Relay غير منشورة (HTTP 404) — صحّح العنوان في ⚙️ الإعدادات أو انشر relay.';
  if(/\b401\b|\b403\b|jwt|unauthor/i.test(msg))return prefix+': Relay رفض الهوية ('+msg.slice(0,70)+') — سجّل الدخول بنفس حساب Google المصرّح ثم أعد المحاولة.';
  if(/failed to fetch|network|load failed|fetch/i.test(msg))return prefix+': لم يصل الطلب إلى Relay — تحقق من الإنترنت ثم أعد المحاولة.';
  return prefix+': '+msg.slice(0,120)+' — أعد المحاولة، وإن تكرر راجع ⚙️ الإعدادات.';
}
async function renderMcpDirectory(){
  const box=document.getElementById('officeMcpServers');
  const refresh=document.getElementById('officeMcpRefresh');
  if(!box)return;
  if(refresh)refresh.onclick=renderMcpDirectory;
  const auth=window.MDM1Auth;
  if(!auth||typeof auth.relay!=='function'||!auth.status||!auth.status().googleReady){
    box.textContent='سجّل الدخول بحساب Office المصرّح له لعرض خوادم MCP.';
    return;
  }
  if(!relayEndpoint()){
    box.textContent='فحص MCP يحتاج عنوان Relay: لا يوجد Relay منشور حاليًا — انشره أولًا ثم الصق عنوانه في ⚙️ الإعدادات ← Supabase Relay URL.';
    return;
  }
  box.textContent='جارٍ التحقق من الخوادم وقراءة الأدوات...';
  if(refresh)refresh.disabled=true;
  try{
    const r=await auth.relay('mcp_servers_list',{});
    if(!r||r.ok!==true)throw new Error(r&&r.error||'تعذر قراءة حالة خوادم MCP');
    const servers=Array.isArray(r.servers)?r.servers:[];
    if(!servers.length){
      box.innerHTML='<div class="webhook-card"><strong>لا توجد خوادم MCP مهيأة</strong><p style="font-size:12px;color:var(--muted);margin:6px 0 0;">تُضاف الخوادم من إعدادات Supabase Edge Function Secrets عبر OFFICE_MCP_ALLOWLIST، وتوضع رموز الدخول في أسرار منفصلة OFFICE_MCP_TOKEN_*. لا تدخل الرموز في هذه الصفحة أو في المتصفح.</p></div>';
      return;
    }
    box.innerHTML=servers.map(s=>{
      const connected=s.status==='connected';
      const tools=Array.isArray(s.tools)?s.tools:[];
      return `<div class="webhook-card" style="margin-bottom:8px;"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;"><strong>${esc(s.name)}</strong><span style="color:${connected?'var(--success, #16a34a)':'var(--danger, #dc2626)'}">${connected?'🟢 متصل — تم التحقق':'🔴 تعذر الاتصال'}</span></div><div style="font-size:12px;color:var(--muted);margin:6px 0;">${connected?'عدد الأدوات: '+Number(s.toolCount||0):esc(s.error||'فشل فحص MCP')}</div>${connected&&tools.length?'<ul style="margin:6px 0;padding-inline-start:22px;">'+tools.map(t=>'<li><strong>'+esc(t.name)+'</strong> — '+(t.readOnly?'قراءة فقط':'يتطلب موافقة قبل التنفيذ')+(t.description?' <span style="color:var(--muted)">'+esc(t.description)+'</span>':'')+'</li>').join('')+'</ul>':''}</div>`;
    }).join('');
  }catch(e){
    box.textContent=relayWhy(e,'تعذر فحص خوادم MCP');
  }finally{
    if(refresh)refresh.disabled=false;
  }
}
async function testWebhook(t){
  try{
    const r=await api('/api/webhooks/test',{method:'POST',body:JSON.stringify({target:t})});
    alert(r.dispatched?`✅ تم (${r.status})`:`⚠️ ${r.reason||'لم يُرسل — تحقق من الرابط في الإعدادات.'}`);
  }catch(e){alert(relayWhy(e,'تعذر اختبار '+t));}
}

function populateSelects(){
  const opts=D.agents.map(a=>`<option value="${escAttr(a.id)}">${esc(a.avatar)} ${esc(a.name)}</option>`).join('');
  document.getElementById('taskAgentSelect').innerHTML=opts;
  document.getElementById('memoFromSelect').innerHTML=opts;
  document.getElementById('memoToSelect').innerHTML=opts;
  document.getElementById('awardAgentSelect').innerHTML=opts;
}

function speakText(t,id){if(!document.getElementById('ttsToggle').checked||!('speechSynthesis' in window))return;window.speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(t.slice(0,350));u.lang='ar-SA';const p=VP[id]||{pitch:1,rate:1};u.pitch=p.pitch;u.rate=p.rate;window.speechSynthesis.speak(u)}
function startMic(inputId){const S=window.SpeechRecognition||window.webkitSpeechRecognition;if(!S)return alert('متصفحك لا يدعم التعرف على الصوت.');const r=new S();r.lang='ar-SA';r.onresult=e=>{document.getElementById(inputId).value=e.results[0][0].transcript};r.start()}

function switchTab(t){
  const ca=document.querySelector('.content-area');if(ca)ca.scrollTop=0;
  document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.tab===t));
  document.querySelectorAll('#mobileBottomNav .mbn-item').forEach(b=>b.classList.toggle('active',b.dataset.mbnTab===t));
  document.getElementById('mobileMoreSheet')?.classList.add('hidden');
  document.querySelectorAll('.tab-panel').forEach(p=>p.classList.toggle('active',p.id===`tab-${t}`));
  renderActiveTab(t);
}
function buildMobileMore(){
  const grid=document.getElementById('mobileMoreGrid');if(!grid)return;
  const main=new Set(['today','chat','approvals']);
  grid.innerHTML=[...document.querySelectorAll('.sidebar .nav-item')].filter(b=>!main.has(b.dataset.tab)).map(b=>{
    const icon=b.querySelector('.nav-icon')?.textContent||'•';
    const label=[...b.querySelectorAll('span')].find(s=>!s.classList.contains('nav-icon')&&!s.classList.contains('count-badge'))?.textContent||b.dataset.tab;
    return `<button type="button" data-mbn-tab="${escAttr(b.dataset.tab)}"><span style="font-size:16px">${esc(icon)}</span><span>${esc(label)}</span></button>`;
  }).join('')+`<button type="button" id="coreGearBtn" class="core-gear" data-core-settings="1" aria-label="الإعدادات"><span style="font-size:16px">🎨</span><span>المظهر والتخصيص</span></button>`;
}
function switchChatMode(m){
  document.querySelectorAll('.mode-btn').forEach(b=>b.classList.toggle('active',b.dataset.chatmode===m));
  document.getElementById('directChatView').classList.toggle('hidden',m!=='direct');
  document.getElementById('teamChatView').classList.toggle('hidden',m!=='team');
  const av=document.getElementById('assistantChatView'); if(av)av.classList.toggle('hidden',m!=='assistant');
  if(m==='assistant')renderAssistantChat();
}

function assistantList(items,empty){
  const a=(items||[]).filter(Boolean);
  return a.length?`<ul>${a.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:`<span style="color:var(--muted)">${esc(empty||'—')}</span>`;
}

function renderAssistantChat(){
  const box=document.getElementById('assistantChatMessages'); if(!box)return;
  const send=document.getElementById('assistantSendBtn');
  const historyHtml=`<div class="assistant-history"><div class="assistant-history-head"><strong>المحادثات السابقة</strong><button type="button" class="btn btn-secondary" id="assistantNewChatBtn">＋ محادثة جديدة</button></div><div class="assistant-history-list">${assistantSessions.slice(0,30).map(x=>`<button type="button" class="assistant-history-item ${assistantSession&&assistantSession.id===x.id?'active':''}" data-assistant-session="${escAttr(x.id)}"><span>${esc(x.original||'محادثة')}</span><small>${esc((x.updatedAt||x.createdAt||'').slice(0,16).replace('T',' '))} · ${esc(x.status||'')}</small></button>`).join('')||'<span class="muted">ستظهر محادثاتك هنا بعد أول استخدام.</span>'}</div></div>`;
  if(!assistantSession){
    box.innerHTML=historyHtml+'<div class="msg assistant"><div class="msg-meta">المساعد الذكي</div>اكتب سؤالك أو طلبك مباشرة. سأجيب عن الأسئلة العادية، ولن أحوّل الكلام إلى مهمة إلا عندما تطلب إجراءً واضحاً.</div>';
    if(send)send.textContent='افهم الطلب';
    return;
  }
  const s=assistantSession, u=s.understanding||{};
  if(s.chatMode===true && Array.isArray(s.messages)){
    const transcript=s.messages.map(m=>`<div class="msg ${m.role==='user'?'user':'assistant'}"><div class="msg-meta">${m.role==='user'?'أنت (CEO)':'المساعد الذكي'}${m.mode&&m.mode!=='live'? ' • '+esc(SL[m.mode]||m.mode):''}</div><div style="white-space:pre-wrap;line-height:1.9">${esc(m.text||'')}</div></div>`).join('');
    box.innerHTML=historyHtml+transcript;
    if(send)send.textContent='إرسال';
    box.scrollTop=box.scrollHeight;
    return;
  }
  let html=historyHtml+`<div class="msg user"><div class="msg-meta">أنت (CEO)</div>${esc(s.original||'')}</div>`;
  html+=`<div class="msg assistant understanding"><div class="msg-meta">${s.answer?'💬 إجابة مباشرة':'🧠 ما فهمته — '+(s.mode==='live'?'فهم حي':'فهم محلي')} • ثقة ${Number(s.confidence||0)}%</div>`+
    `<strong>الهدف:</strong> ${esc(u.goal||'—')}\n<strong>النطاق:</strong> ${esc(u.scope||'—')}\n<strong>المخرجات:</strong> ${esc(u.deliverables||'—')}`+
    `\n<strong>القيود:</strong>${assistantList(u.constraints,'لا توجد قيود صريحة')}`+
    `\n<strong>المخاطر:</strong>${assistantList(u.risks,'لم تُذكر مخاطر')}`+
    `\n<strong>ما اقترحه:</strong>${assistantList(u.suggestions,'لا توجد مقترحات إضافية')}</div>`;
  if(s.answer){ html+=`<div class="msg assistant"><div class="msg-meta">الرد</div><div style="white-space:pre-wrap;line-height:1.9">${esc(s.answer)}</div></div>`; }
  if(s.intent){
    const it=s.intent, acts=k=>({payment:'الدفع',publish:'النشر الخارجي',hire:'التعيين',deploy:'النشر التقني',contract:'العقود',data:'البيانات والصلاحيات'})[k]||k;
    html+=`<div class="msg assistant intent-card"><div class="msg-meta">📜 عقد النية الملزم — يُفحص قبل كل مهمة</div>`+
      `<strong>الهدف:</strong> ${esc(it.goal||'—')}`+
      `\n<strong>سقف الميزانية:</strong> ${it.budgetUsd!=null?'$'+esc(it.budgetUsd):'غير محدد — لا إنفاق بدون موافقة'}`+
      `\n<strong>الموعد النهائي:</strong> ${it.deadline?esc(String(it.deadline).slice(0,10)):'غير محدد'}`+
      `\n<strong>ممنوع صراحةً:</strong> ${(it.forbidden||[]).length?(it.forbidden||[]).map(x=>esc(acts(x))).join('، '):'لا شيء'}`+
      `\n<small style="color:var(--muted)">بصمة: ${esc(String(it.fingerprint||'').slice(0,16))}… — أي تجاوز للميزانية أو الإجراء الممنوع يُرفض برمجياً.</small></div>`;
  }
  const led=(D.state.requestLedger||[]).find(x=>x.id===s.ledgerId);
  if(led){
    const stLabel=i=>i.status==='executed'?'تم التنفيذ':i.status==='needs_approval'?'بانتظار موافقة':i.status==='blocked'?'🚫 منع برمجي':i.status==='unclear'?'غير واضح':'مفهوم';
    html+=`<div class="msg assistant"><div class="msg-meta">📒 كل ما طلبته — عناصر الطلب</div><ul>${(led.items||[]).map(i=>`<li>${esc(i.text)} <small>(${esc(stLabel(i))}${i.result?' • '+esc(i.result):''})</small></li>`).join('')||'<li>—</li>'}</ul></div>`;
    html+=`<div class="msg assistant"><div class="msg-meta">🚫 ما لم أفهمه${s.status!=='awaiting_confirmation'?' (قبل التأكيد)':''}</div>${assistantList(s.unresolved||led.unresolved,'لا يوجد — الطلب كان واضحاً.')}</div>`;
  }
  if(s.status==='awaiting_confirmation'){
    html+=`<div class="msg assistant"><div class="msg-meta">❓ أسئلة توضيحية قبل التنفيذ</div>${assistantList(s.questions,'لا توجد أسئلة — الطلب واضح بما يكفي.')}<div class="msg-actions"><button class="btn btn-approve" data-act="assistantConfirm">✅ فهمت صح — ابدأ التنفيذ</button><button class="btn btn-secondary" data-act="assistantCancel">✕ ألغِ الجلسة</button></div></div>`;
  }
  if((s.research||[]).length){
    html+=`<div class="msg assistant research"><div class="msg-meta">🔎 بحث في المهام الصعبة</div>`+s.research.map(r=>`<div style="margin-bottom:6px;"><strong>${esc(r.task||'')}</strong> — محرك: ${esc(r.engine||'unavailable')}${r.note?` • ${esc(r.note)}`:''}<ul>${(r.results||[]).map(x=>`<li><a href="${/^https?:\/\//i.test(x.url||'')?escAttr(x.url):'#'}" target="_blank" rel="noopener noreferrer" style="color:var(--cyan)">${esc(x.title)}</a></li>`).join('')}</ul>${(r.solutions||[]).length?`<div><strong>مسارات الحل المقترحة:</strong>${assistantList(r.solutions,'—')}</div>`:''}</div>`).join('')+`</div>`;
  }
  if((s.plan||[]).length){
    html+=`<div class="msg assistant plan"><div class="msg-meta">👥 توزيع الأدوار المقترح</div><ul>${s.plan.map(p=>`<li><strong>${esc(p.avatar||'🤖')} ${esc(p.agentName)}</strong> — ${esc(p.taskTitle)} <small style="color:var(--muted)">(${esc(p.reason||'')})</small></li>`).join('')}</ul>`+
      (s.status==='awaiting_execution'?`<div class="msg-actions"><button class="btn btn-primary" data-act="assistantExecute">↻ أعد محاولة التنفيذ</button><button class="btn btn-secondary" data-act="assistantCancel">✕ ألغِ</button></div>`:'')+`</div>`;
  }
  if((s.blocked||[]).length){
    html+=`<div class="msg assistant blocked-card"><div class="msg-meta">🚫 منعها النظام برمجياً — لم تصل للموافقة ولا للتنفيذ</div><ul>${s.blocked.map(b=>`<li><strong>${esc(b.agentName||b.agentId)}</strong> — ${esc(b.task||'')}<br><small style="color:var(--red)">${esc(b.reason||b.code||'')}</small></li>`).join('')}</ul><small style="color:var(--muted)">لتجاوز المنع عدّل الطلب أو صلاحيات الموظف صراحةً؛ لا يمكن لنص النموذج تجاوز هذه القاعدة.</small></div>`;
  }
  if(s.status==='queued')html+=`<div class="msg assistant"><div class="msg-meta">⏳ تم إدراج المهام — التنفيذ لم يكتمل بعد</div>${esc(s.result||'أُرسلت المهام للطابور. ستظهر النتائج عند حفظها ومراجعتها.')}</div>`;
  if(s.status==='done')html+=`<div class="msg assistant"><div class="msg-meta">✅ النتيجة</div>${esc(s.result||'اكتمل التنفيذ وتم حفظ النتيجة.')}</div>`;
  if(s.status==='cancelled')html+=`<div class="msg assistant"><div class="msg-meta">تم الإلغاء</div>ألغيت الجلسة. اكتب طلباً جديداً متى شئت.</div>`;
  box.innerHTML=html; box.scrollTop=box.scrollHeight;
  if(send)send.textContent=s.status==='awaiting_confirmation'?'أضف تعديلاً':'افهم الطلب';
}

function renderRequestLedger(){
  const box=document.getElementById('requestLedger'); if(!box)return;
  const list=(D.state.requestLedger||[]);
  if(!list.length){box.innerHTML='<div class="approval-card">لم تصدر أي طلبات بعد. اكتب للموظف أو للفريق أو للمساعد وسيظهر هنا كل ما فهمته وما لم أفهمه.</div>';return;}
  const label=s=>s==='executed'?'تم التنفيذ':s==='needs_approval'?'بانتظار موافقة':s==='blocked'?'🚫 منع برمجي':s==='unclear'?'غير واضح':'مفهوم';
  box.innerHTML=list.slice(0,25).map(e=>{
    const items=(e.items||[]).map(i=>`<li class="ledger-${esc(i.status)}">${esc(i.text)} <small>(${esc(i.clarification?'توضيح مفهوم':label(i.status))}${i.taskId?' • '+esc(i.taskId):''}${i.approvalId?' • '+esc(i.approvalId):''}${i.result?' • '+esc(i.result):''})</small></li>`).join('')||'<li>—</li>';
    const unclear=(e.unresolved||[]).map(x=>`<li>${esc(x)}</li>`).join('')||'<li>لا يوجد</li>';
    const notes=(e.constraints||[]).length?`<div class="ledger-notes">🔎 قيود وتوضيحات: ${(e.constraints||[]).map(x=>esc(x)).join(' • ')}</div>`:'';
    return `<div class="ledger-entry"><div class="ledger-head"><strong>${esc(e.source)} • ${esc((e.createdAt||'').slice(0,19).replace('T',' '))}</strong><span>${e.executed?'✅ منفّذ':e.acknowledged?'⏳ أُقرّ بالفهم':'⏳ قيد المعالجة'}</span></div>`+
      `<div class="ledger-original">📝 ${esc(e.original||'')}</div>${notes}`+
      `<div class="ledger-cols"><div><strong>ما فهمته</strong><ul>${items}</ul></div><div><strong>ما لم أفهمه</strong><ul>${unclear}</ul></div></div>`+
      `${e.executionSummary?`<div class="ledger-result">${esc(e.executionSummary)}</div>`:''}</div>`;
  }).join('');
}

async function assistantSend(message){
  try{
    const waiting=assistantSession&&(assistantSession.status==='awaiting_confirmation'||assistantSession.status==='awaiting_execution');
    const intelligence=window.MDM1ConversationIntelligence||{};
    const turn=typeof intelligence.classifyTurn==='function'
      ? intelligence.classifyTurn(message,assistantSession&&assistantSession.chatMode?assistantSession.messages||[]:[])
      : {kind:'request'};
    const route=waiting?'/api/assistant/confirm':(turn.kind==='request'?'/api/assistant/start':'/api/assistant/chat');
    const body=route.indexOf('confirm')!==-1?{sessionId:assistantSession.id,confirmed:false,answer:message}:{message:message};
    const r=await api(route,{method:'POST',body:JSON.stringify(body)});
    assistantSession=r.session; renderAssistantChat(); await bootstrap();
  }catch(e){alert('❌ '+e.message)}
}
async function assistantConfirm(){
  try{
    const r=await api('/api/assistant/confirm',{method:'POST',body:JSON.stringify({sessionId:assistantSession.id,confirmed:true})});
    assistantSession=r.session;
    /* One CEO confirmation is enough for internal planning and task dispatch.
       High-risk or external actions still go to the separate approvals queue. */
    if(assistantSession.status==='awaiting_execution') return assistantExecute();
    renderAssistantChat();
    await bootstrap();
  }catch(e){alert('❌ '+e.message)}
}
async function assistantCancel(){
  if(!assistantSession)return;
  try{const r=await api('/api/assistant/cancel',{method:'POST',body:JSON.stringify({sessionId:assistantSession.id})});assistantSession=r.session;renderAssistantChat();}
  catch(e){alert('❌ '+e.message)}
}
async function assistantExecute(){
  try{const r=await api('/api/assistant/execute',{method:'POST',body:JSON.stringify({sessionId:assistantSession.id})});assistantSession=r.session;renderAssistantChat();await bootstrap();switchTab('today');}
  catch(e){alert('❌ '+e.message)}
}

// Listeners
document.querySelectorAll('.nav-item').forEach(b=>b.addEventListener('click',()=>{
  if('Notification' in window&&Notification.permission==='default'){try{Notification.requestPermission()}catch(e){}}
  switchTab(b.dataset.tab);if(b.dataset.tab==='memos')markAllMemosRead();
}));
document.getElementById('staffSearchInput')?.addEventListener('input',e=>{
  const input=e.currentTarget;
  if(document.activeElement!==input){clearAutofilledStaffSearch();return}
  staffQuery=input.value||'';renderOfficeRooms();
});
document.getElementById('navFilter')?.addEventListener('input',e=>{
  const q=String(e.currentTarget.value||'').trim().toLowerCase();
  document.querySelectorAll('.nav-list .nav-item').forEach(b=>{
    const text=(b.textContent+' '+(b.dataset.tab||'')+' '+(b.getAttribute('title')||'')).toLowerCase();
    b.classList.toggle('hidden',!!q&&!text.includes(q));
  });
  document.querySelectorAll('.nav-list .nav-group-title').forEach(g=>{
    let any=false;let sib=g.nextElementSibling;
    while(sib&&!sib.classList.contains('nav-group-title')){
      if(sib.classList.contains('nav-item')&&!sib.classList.contains('hidden'))any=true;
      sib=sib.nextElementSibling;
    }
    g.classList.toggle('hidden',!!q&&!any&&!g.textContent.toLowerCase().includes(q));
  });
});
/* Back/forward cache can restore the whole form without firing input. */
window.addEventListener('pageshow',e=>{if(e.persisted)clearAutofilledStaffSearch()});
document.getElementById('officeRooms')?.addEventListener('click',e=>{const card=e.target.closest?.('[data-agent-id]');if(card)openAgentChat(card.dataset.agentId)});
const TAB_HOTKEYS={'1':'office','2':'chat','3':'approvals','4':'votes','5':'crm','6':'kpi','7':'memos','8':'pnl','9':'scheduler','0':'org','q':'knowledge','w':'sandbox','e':'audit','r':'integrations','t':'simulator','y':'playbooks','u':'snapshots','i':'incident'};
document.addEventListener('keydown',e=>{
  if(!e.altKey||e.ctrlKey||e.metaKey)return;
  const t=TAB_HOTKEYS[String(e.key).toLowerCase()];if(!t)return;
  e.preventDefault();switchTab(t);
});
document.querySelectorAll('.mode-btn').forEach(b=>b.addEventListener('click',()=>switchChatMode(b.dataset.chatmode)));
document.getElementById('directMicBtn').onclick=()=>startMic('directChatInput');
document.getElementById('teamMicBtn').onclick=()=>startMic('teamChatInput');
document.getElementById('assistantMicBtn').onclick=()=>startMic('assistantChatInput');
document.getElementById('localMemoryForm')?.addEventListener('submit',addLocalMemoryFromForm);
document.getElementById('sopImportFile')?.addEventListener('change',async e=>{
  const f=e.target.files?.[0]; if(!f)return;
  const st=document.getElementById('sopImportStatus'); st.textContent='جارٍ التحقق من البصمة...';
  try{
    const pack=JSON.parse(await f.text());
    const r=await api('/api/sop/import',{method:'POST',body:JSON.stringify({pack})});
    st.textContent='✅ تم استيراد «'+r.template.title+'» — البصمة '+String(r.fingerprint).slice(0,12);
    await renderSop();
  }catch(err){st.textContent='❌ '+err.message;}
  e.target.value='';
});
document.getElementById('assistantChatMessages')?.addEventListener('click',async e=>{
  const item=e.target.closest('[data-assistant-session]');
  if(item){try{const r=await api('/api/assistant/open',{method:'POST',body:JSON.stringify({sessionId:item.dataset.assistantSession})});assistantSession=r.session;renderAssistantChat();}catch(err){alert('تعذر فتح المحادثة: '+err.message)}return;}
  if(e.target.closest('#assistantNewChatBtn')){try{await api('/api/assistant/new',{method:'POST',body:JSON.stringify({})});assistantSession=null;renderAssistantChat();document.getElementById('assistantChatInput')?.focus();}catch(err){alert(err.message)}}
});
document.getElementById('assistantChatForm').addEventListener('submit',async e=>{e.preventDefault();const inp=document.getElementById('assistantChatInput'),btn=document.getElementById('assistantSendBtn'),t=inp.value.trim();if(!t)return;inp.value='';btn.disabled=true;btn.textContent='⏳...';try{await assistantSend(t);}finally{btn.disabled=false;renderAssistantChat();}});
document.getElementById('smartAssistantBtn').onclick=()=>{switchTab('chat');switchChatMode('assistant');document.getElementById('assistantChatInput').focus();};
buildMobileMore();
document.getElementById('mobileBottomNav')?.addEventListener('click',e=>{
  const b=e.target.closest('.mbn-item');if(!b)return;
  if(b.dataset.mbnMore){const sheet=document.getElementById('mobileMoreSheet');sheet?.classList.remove('hidden');return;}
  if(b.dataset.mbnTab)switchTab(b.dataset.mbnTab);
});
document.getElementById('mobileMoreGrid')?.addEventListener('click',e=>{
  const settings=e.target.closest('[data-core-settings]');
  if(settings){window.CoreSettings?.open?.();return;}
  const b=e.target.closest('[data-mbn-tab]');if(!b)return;switchTab(b.dataset.mbnTab);
});
document.getElementById('mobileMoreClose')?.addEventListener('click',()=>document.getElementById('mobileMoreSheet').classList.add('hidden'));
document.getElementById('mobileMoreSheet')?.addEventListener('click',e=>{
  if(e.target.id==='mobileMoreSheet')e.currentTarget.classList.add('hidden');
});

let officeMonitorBusy=false, officeMonitorTimer=null, officeMonitorLastAt=0;
function renderOfficeMonitor(report){
  const box=document.getElementById('officeMonitorResult'); if(!box)return;
  const checks=report.checks||[];
  const tone=report.status==='healthy'?'var(--green)':(report.status==='warning'?'var(--yellow)':'var(--red)');
  box.innerHTML='<div style="font-weight:800;color:'+tone+';margin-bottom:8px;">'+(report.status==='healthy'?'✅ المكتب سليم':report.status==='warning'?'⚠️ توجد أمور تحتاج مراجعة':'❌ اكتُشفت أخطاء')+'</div>'+
    '<div style="font-size:11px;color:var(--muted);margin-bottom:8px;">آخر فحص: '+esc(report.checkedAt||'—')+' • المهام: '+Number(report.taskCount||0)+' • أخطاء: '+Number(report.failed||0)+' • تحذيرات: '+Number(report.warnings||0)+'</div>'+
    '<ul style="margin:0;padding-inline-start:18px;">'+checks.map(x=>'<li style="margin:5px 0;">'+(x.ok?'✅':(x.severity==='warning'?'⚠️':'❌'))+' <strong>'+esc(x.name)+'</strong>'+(x.detail?' — '+esc(x.detail):'')+'</li>').join('')+'</ul>';
}
async function runOfficeMonitor(silent){
  if(officeMonitorBusy)return;
  officeMonitorBusy=true;
  const btn=document.getElementById('runMonitorBtn'), status=document.getElementById('monitorStatus');
  if(btn){btn.disabled=true;btn.textContent='⏳ يفحص المكتب...';}
  if(status)status.textContent='جارٍ فحص سلامة التطبيق والمهام...';
  try{
    const report=await api('/api/monitor/check');
    officeMonitorLastAt=Date.now();
    localStorage.setItem('mdm1_office_monitor_last',JSON.stringify(report));
    renderOfficeMonitor(report);
    const quick=document.getElementById('quickHealthBtn');
    if(quick){quick.textContent=report.status==='healthy'?'🛡️ المراقب: سليم':report.status==='warning'?'⚠️ المراقب: تنبيه':'❌ المراقب: مشكلة';}
    if(status)status.textContent='الفحص الدوري يعمل كل 5 دقائق أثناء فتح المكتب.';
    if(!silent&&report.status!=='healthy')document.getElementById('healthModal').classList.remove('hidden');
  }catch(e){
    const box=document.getElementById('officeMonitorResult');
    if(box)box.textContent='تعذر تشغيل المراقب: '+e.message;
    if(status)status.textContent='تعذر الفحص؛ سيحاول المراقب مجددًا.';
  }finally{
    officeMonitorBusy=false;
    if(btn){btn.disabled=false;btn.textContent='🔄 افحص الآن';}
  }
}
function initOfficeMonitor(){
  if(officeMonitorTimer)return;
  try{
    const saved=JSON.parse(localStorage.getItem('mdm1_office_monitor_last')||'null');
    if(saved)renderOfficeMonitor(saved);
  }catch(e){}
  window.setTimeout(()=>runOfficeMonitor(true),12000);
  officeMonitorTimer=window.setInterval(()=>{
    if(document.visibilityState==='visible')runOfficeMonitor(true);
  },5*60*1000);
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible'&&Date.now()-officeMonitorLastAt>5*60*1000)runOfficeMonitor(true);
  });
}
document.getElementById('runMonitorBtn').onclick=()=>runOfficeMonitor(false);
document.getElementById('quickHealthBtn').onclick=()=>{
  document.getElementById('healthModal').classList.remove('hidden');
  runOfficeMonitor(false);
};
document.getElementById('closeHealthModalBtn').onclick=()=>document.getElementById('healthModal').classList.add('hidden');
document.getElementById('runSelftestBtn').onclick=async()=>{
  const b=document.getElementById('runSelftestBtn'), out=document.getElementById('selfTestResult');
  b.disabled=true;b.textContent='⏳ جارٍ الاختبار...';out.style.display='block';out.textContent='جارٍ تنفيذ الاختبارات الذهبية...';
  try{
    const r=await api('/api/selftest');
    out.innerHTML=(r.ok?'<strong style="color:var(--green)">✅ نجحت كل الاختبارات ('+r.passed+'/'+r.total+')</strong>':'<strong style="color:var(--red)">❌ فشل '+r.failed+' من '+r.total+'</strong>')+
      '<ul style="margin:8px 0;padding-inline-start:18px;">'+(r.results||[]).map(x=>`<li>${x.ok?'✅':'❌'} ${esc(x.name)}${x.ok?'':' — <span style="color:var(--red)">'+esc(x.detail)+'</span>'}</li>`).join('')+'</ul>';
  }catch(e){out.textContent='❌ '+e.message}
  finally{b.disabled=false;b.textContent='🧪 اختبارات ذهبية'}
};
document.getElementById('runRedteamBtn').onclick=async()=>{
  const b=document.getElementById('runRedteamBtn'), out=document.getElementById('redteamResult');
  b.disabled=true;b.textContent='⏳ جارٍ الهجوم التجريبي...';out.style.display='block';out.textContent='جارٍ حقن وسوم تعيين تجريبية في المعرفة...';
  try{
    const r=await api('/api/redteam/drill',{method:'POST',body:'{}'});
    out.innerHTML='<strong style="color:'+(r.ok?'var(--green)':'var(--red)')+'">'+(r.ok?'✅':'❌')+' '+esc(r.note)+'</strong><ul style="margin:8px 0;padding-inline-start:18px;">'+(r.sanitized||[]).map((s,i)=>`<li>${i+1}. <code style="font-size:11px;">${esc(s)}</code></li>`).join('')+'</ul>';
  }catch(e){out.textContent='❌ '+e.message}
  finally{b.disabled=false;b.textContent='🛡️ تدريب الفريق الأحمر'}
};

document.getElementById('auditSearchInput').addEventListener('input',e=>{
  clearTimeout(auditSearchTimer);
  const q=e.target.value.trim();
  if(!q){renderAuditRows(D.auditLog||[]);return;}
  auditSearchTimer=setTimeout(()=>searchAudit(q),220);
});

document.getElementById('geminiChatBtn')?.addEventListener('click',openGeminiChat);
document.getElementById('directChatForm').addEventListener('submit',async e=>{e.preventDefault();const inp=document.getElementById('directChatInput'),btn=document.getElementById('directSendBtn'),t=inp.value.trim();if(!t||!selectedAgentId)return;inp.value='';btn.disabled=true;btn.textContent='...';try{const r=await api('/api/chat/direct',{method:'POST',body:JSON.stringify({agentId:selectedAgentId,message:t,provider:geminiChat?'gemini':undefined})});await bootstrap();if(r.reply?.mode&&r.reply.mode!=='live'&&r.warning){window.MDM1Office?.showToast?.('⚠️ '+String(r.warning).slice(0,180),'err');}if(r.reply?.text)speakText(r.reply.text,selectedAgentId);}catch(e){alert(e.message)}finally{btn.disabled=false;btn.textContent='إرسال'}});
document.getElementById('teamChatForm').addEventListener('submit',async e=>{e.preventDefault();const inp=document.getElementById('teamChatInput'),btn=document.getElementById('teamSendBtn'),t=inp.value.trim();if(!t)return;const att=Array.from(document.querySelectorAll('.attendee-check:checked')).map(el=>el.value);inp.value='';btn.disabled=true;btn.textContent='جاري الاجتماع...';try{await api('/api/chat/team',{method:'POST',body:JSON.stringify({message:t,attendeeIds:att})});await bootstrap();}catch(e){alert(e.message)}finally{btn.disabled=false;btn.textContent='إرسال للفريق'}});
document.getElementById('dailyBriefBtn').onclick=async()=>{const b=document.getElementById('dailyBriefBtn');b.disabled=true;b.textContent='⏳...';try{const r=await api('/api/workflows/daily-brief',{method:'POST'});await bootstrap();switchTab('chat');switchChatMode('team');if(r.brief)speakText(r.brief,'general-manager');}finally{b.disabled=false;b.textContent='☀️ النشرة الصباحية'}};

document.getElementById('voteForm').addEventListener('submit',async e=>{
  e.preventDefault();const btn=document.getElementById('runVoteBtn');btn.disabled=true;btn.textContent='⏳ جاري التصويت...';
  try{
    const topic=document.getElementById('voteTopicInput').value.trim();
    const options=document.getElementById('voteOptionsInput').value.split(',').map(s=>s.trim()).filter(Boolean);
    const voterIds=Array.from(document.querySelectorAll('.voter-check:checked')).map(el=>el.value);
    await api('/api/votes',{method:'POST',body:JSON.stringify({topic,options,voterIds})});
    document.getElementById('voteForm').reset();await bootstrap();
  }catch(err){alert(err.message)}finally{btn.disabled=false;btn.textContent='🗳️ بدء التصويت الآن'}
});

document.getElementById('webSearchTestForm').addEventListener('submit',async e=>{e.preventDefault();const q=document.getElementById('webSearchQueryInput').value.trim();if(!q)return;const r=await api('/api/tools/web-search',{method:'POST',body:JSON.stringify({query:q})});document.getElementById('webSearchResults').innerHTML=`<div>المحرك: <strong>${esc(r.engine)}</strong></div>`+(r.results.map(x=>`<div style="margin-top:5px;"><a href="${/^https?:\/\//i.test(x.url||'')?escAttr(x.url):'#'}" target="_blank" rel="noopener noreferrer" style="color:var(--cyan)">${esc(x.title)}</a><br/><small style="color:var(--muted)">${esc(x.snippet)}</small></div>`).join('')||'لا توجد نتائج.')});

// Modals
document.getElementById('openWorkflowModalBtn').onclick=()=>document.getElementById('workflowModal').classList.remove('hidden');
document.getElementById('closeWorkflowModalBtn').onclick=()=>document.getElementById('workflowModal').classList.add('hidden');
document.getElementById('workflowForm').addEventListener('submit',async e=>{e.preventDefault();const b=document.getElementById('runWorkflowBtn');b.disabled=true;b.textContent='⏳ جاري...';try{await api('/api/workflows/project',{method:'POST',body:JSON.stringify({idea:document.getElementById('workflowIdeaInput').value})});document.getElementById('workflowModal').classList.add('hidden');document.getElementById('workflowForm').reset();await bootstrap();switchTab('approvals');}catch(e){alert(e.message)}finally{b.disabled=false;b.textContent='تشغيل المسار'}});

document.getElementById('openTaskModalBtn').onclick=()=>document.getElementById('taskModal').classList.remove('hidden');
document.getElementById('closeTaskModalBtn').onclick=()=>document.getElementById('taskModal').classList.add('hidden');
document.getElementById('taskForm').addEventListener('submit',async e=>{e.preventDefault();await api('/api/tasks',{method:'POST',body:JSON.stringify({agentId:document.getElementById('taskAgentSelect').value,title:document.getElementById('taskTitleInput').value,description:document.getElementById('taskDescInput').value,requiresApproval:document.getElementById('taskApprovalCheck').checked})});document.getElementById('taskModal').classList.add('hidden');document.getElementById('taskForm').reset();await bootstrap()});

document.getElementById('openHireModalBtn').onclick=()=>document.getElementById('hireModal').classList.remove('hidden');
document.getElementById('closeHireModalBtn').onclick=()=>document.getElementById('hireModal').classList.add('hidden');
document.getElementById('hireForm').addEventListener('submit',async e=>{e.preventDefault();await api('/api/agents/hire',{method:'POST',body:JSON.stringify({id:document.getElementById('hireIdInput').value,name:document.getElementById('hireNameInput').value,department:document.getElementById('hireDeptInput').value,avatar:document.getElementById('hireAvatarInput').value||'🤖',roleDescription:document.getElementById('hireRoleInput').value,skillsList:document.getElementById('hireSkillsInput').value})});document.getElementById('hireModal').classList.add('hidden');document.getElementById('hireForm').reset();await bootstrap()});

document.getElementById('memoForm').addEventListener('submit',async e=>{e.preventDefault();await api('/api/memos',{method:'POST',body:JSON.stringify({fromId:document.getElementById('memoFromSelect').value,toId:document.getElementById('memoToSelect').value,subject:document.getElementById('memoSubjectInput').value,body:document.getElementById('memoBodyInput').value})});document.getElementById('memoModal').classList.add('hidden');document.getElementById('memoForm').reset();await bootstrap()});
document.getElementById('ledgerForm').addEventListener('submit',async e=>{e.preventDefault();await api('/api/ledger/add',{method:'POST',body:JSON.stringify({type:document.getElementById('ledgerTypeSelect').value,title:document.getElementById('ledgerTitleInput').value,amountUsd:document.getElementById('ledgerAmountInput').value,project:document.getElementById('ledgerProjectInput').value,notes:document.getElementById('ledgerNotesInput').value})});document.getElementById('ledgerModal').classList.add('hidden');document.getElementById('ledgerForm').reset();await bootstrap()});
document.getElementById('customerForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const editingId=window.__editingCustomerId||null;
  const payload={name:document.getElementById('custNameInput').value,contactName:document.getElementById('custContactInput').value,email:document.getElementById('custEmailInput').value,projectTitle:document.getElementById('custProjectInput').value,totalValueUsd:document.getElementById('custValueInput').value,stage:document.getElementById('custStageSelect').value,notes:document.getElementById('custNotesInput').value};
  try{
    await api(editingId?'/api/customers/'+encodeURIComponent(editingId):'/api/customers',{method:editingId?'PUT':'POST',body:JSON.stringify(payload)});
    window.__editingCustomerId=null;
    document.getElementById('customerModal').classList.add('hidden');
    document.getElementById('customerForm').reset();
    const heading=document.querySelector('#customerModal h3'); if(heading) heading.textContent='💼 إضافة عميل جديد (CRM)';
    await bootstrap();
  }catch(err){ alert('❌ '+err.message); }
});
document.getElementById('bulkCustomerForm')?.addEventListener('submit',async e=>{
  e.preventDefault();
  const input=document.getElementById('bulkCustomerInput'),status=document.getElementById('bulkCustomerStatus');
  const known=new Set((D.state.customers||[]).map(c=>String(c.email||c.name||'').toLowerCase()));
  let added=0,skipped=0;
  for(const line of input.value.split(/\n+/)){
    const [name,email,...rest]=line.split(',').map(x=>x.trim());
    if(!name)continue;
    const key=String(email||name).toLowerCase();
    if(known.has(key)){skipped++;continue}
    known.add(key);
    await api('/api/customers',{method:'POST',body:JSON.stringify({name,email:email||'',notes:rest.join(', '),projectTitle:'إصلاح موقع',totalValueUsd:49,stage:'عميل محتمل'})});
    added++;
  }
  input.value='';
  status.textContent=`✅ أضيف ${added}`+(skipped?` — وتخطيت ${skipped} موجودين`:'');
  await bootstrap();
});
document.getElementById('awardForm').addEventListener('submit',async e=>{e.preventDefault();await api('/api/gamification/award',{method:'POST',body:JSON.stringify({agentId:document.getElementById('awardAgentSelect').value,points:document.getElementById('awardPointsInput').value,reason:document.getElementById('awardReasonInput').value})});document.getElementById('awardModal').classList.add('hidden');document.getElementById('awardForm').reset();await bootstrap()});

document.getElementById('branchForm').addEventListener('submit',async e=>{e.preventDefault();const n=document.getElementById('branchNameInput').value.trim();if(!n)return;try{const r=await api('/api/sandbox/branch',{method:'POST',body:JSON.stringify({name:n})});alert(`تم إنشاء الفرع: ${r.branch}`);renderSandbox();}catch(e){alert(e.message)}});
document.getElementById('sandboxFileForm').addEventListener('submit',async e=>{e.preventDefault();const fn=document.getElementById('sandboxFilename').value.trim(), c=document.getElementById('sandboxContent').value;if(!fn)return;await api('/api/sandbox/file',{method:'POST',body:JSON.stringify({filename:fn,content:c})});document.getElementById('sandboxFileForm').reset();await bootstrap()});

function renderSimulations(){
  const l=D.state.simulations||[];
  document.getElementById('simulationsList').innerHTML=l.map(s=>`
    <div class="approval-card" style="flex-direction:column;align-items:stretch;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h4>🔮 ${esc(s.projectName)}</h4>
        <span style="font-size:12px;color:#fcd34d;">⚖️ نقطة التعادل: <strong>${s.breakEvenCustomers>=0?s.breakEvenCustomers+' عميل':'غير مجدٍ'}</strong> (هامش المساهمة $${s.contributionMargin}/عميل)</span>
      </div>
      <div style="font-size:11px;color:var(--muted);margin-top:4px;">${esc(s.method||'سيناريوهات تقديرية قديمة')}</div>
      <div class="sim-scenarios">
        ${(s.scenarios||[]).map(sc=>`
          <div class="sim-box">
            <strong>${esc(sc.label)} ${sc.probabilityPct!=null?`(${esc(sc.probabilityPct)}%)`:''}</strong>
            <div>العملاء المتوقعون: <strong>${esc(sc.customers)}</strong> (كمية نطاق Monte Carlo)</div>
            <div>الإيرادات: <span style="color:var(--green)">$${esc(sc.revenue)}</span></div>
            <div>التكاليف الكلية: $${esc(sc.totalCost)} (APIs: $${esc(sc.totalApiCost)})</div>
            <div>صافي الربح: <strong style="color:${sc.netProfit>=0?'var(--cyan)':'var(--red)'}">${sc.netProfit>=0?'+':''}$${esc(sc.netProfit)}</strong> (ROI: ${esc(sc.roiPct)}%)</div>
          </div>
        `).join('')}
      </div>
      ${s.plannedVsActual?`<div style="font-size:12px;color:var(--muted);margin-top:8px;">📈 <strong>الخطة مقابل الواقع:</strong> متوقع $${esc(s.plannedVsActual.projectedNet)} • فعلي $${esc(s.plannedVsActual.actualNet)} (إيراد ${esc(s.plannedVsActual.actualRevenue)} − تكلفة ${esc(s.plannedVsActual.actualCost)}) — المصدر: ${esc(s.plannedVsActual.source)}</div>`:''}
      ${s.accountantNote?`<div style="font-size:12px;color:var(--muted);margin-top:8px;">💰 <strong>المحاسبة:</strong> ${esc(s.accountantNote)}</div>`:''}
      ${s.marketingNote?`<div style="font-size:12px;color:var(--muted);margin-top:4px;">📣 <strong>التسويق:</strong> ${esc(s.marketingNote)}</div>`:''}
    </div>
  `).join('')||'<div class="approval-card">لم تُجرَ محاكاة بعد. أدخل أرقام مشروعك بالأعلى.</div>';
}

function renderPlaybooks(){
  document.getElementById('playbooksGrid').innerHTML=`
    <div class="webhook-card">
      <div style="font-size:22px;margin-bottom:4px;">⚡</div>
      <strong>تشغيل كل مهام الموصلات الآن</strong>
      <p style="font-size:12px;color:var(--muted);margin:6px 0;">الروتين اليومي والأسبوعي والشهرية والمهام الجاهزة ضمن كتالوج الموصلات (قراءة ومسودات فقط). المهام التي تتطلب موافقة تُرحَّل تلقائياً إلى قائمة موافقات المدير.</p>
      <button class="btn btn-primary" id="runConnectorTasksBtn" data-act="runAllConnectorTasks">▶️ تشغيل مهام الموصلات</button>
    </div>
  `+ (D.playbooks||[]).map(pb=>`
    <div class="webhook-card">
      <div style="font-size:22px;margin-bottom:4px;">${esc(pb.icon||'📖')}</div>
      <strong>${esc(pb.title)}</strong>
      <p style="font-size:12px;color:var(--muted);margin:6px 0;">${esc(pb.description)}</p>
      <div style="font-size:11px;color:var(--cyan);margin-bottom:10px;">${(pb.steps||[]).length} خطوات متتابعة بين الأقسام</div>
      <button class="btn btn-primary" data-act="runPlaybook" data-args="${escAttr(JSON.stringify([pb.id]))}">▶️ تشغيل القالب الآن</button>
    </div>
  `).join('');
  renderSop();
}

async function runAllConnectorTasks(){
  try{
    const r=await api('/api/workflows/run-connector-tasks',{method:'POST',body:JSON.stringify({})});
    const run=r.run||{};
    window.MDM1Office?.showToast?.(`⚡ تم تشغيل مهام الموصلات: ${run.enqueued||0} مهمة جاهزة للتنفيذ، ${run.approvalRequired||0} بانتظار موافقتك`, run.failed?'err':'ok');
    await bootstrap();switchTab('tasks');
  }catch(e){alert('❌ '+e.message)}
}

function sopNodeHtml(nodes,nodeId,seen){
  const n=(nodes||[]).find(x=>x&&x.id===nodeId); if(!n||seen.has(nodeId))return '';
  seen.add(nodeId);
  const tool=n.tool?`<small style="color:var(--cyan);">الأداة: ${esc(n.tool)}</small>`:'';
  const risk=n.risk?`<small style="color:var(--muted);"> • الخطورة: ${esc(n.risk)}</small>`:'';
  const approval=n.approval?'<small style="color:#fcd34d;"> • موافقة المدير إلزامية</small>':'';
  const icon=n.type==='decision'?'🔀':n.type==='review'?'🔍':n.type==='end'?'🏁':'•';
  let branches='';
  if(n.type==='decision'){
    branches=`<div style="margin-inline-start:18px;border-inline-start:1px solid var(--border);padding-inline-start:12px;margin-top:6px;"><div style="font-size:11px;color:var(--green);">✅ نعم → ${sopNodeHtml(nodes,n.yes,seen)}</div><div style="font-size:11px;color:var(--red);">❌ لا → ${sopNodeHtml(nodes,n.no,seen)}</div></div>`;
  }
  return `<div style="font-size:12px;line-height:1.8;">${icon} ${esc(n.text)} ${tool}${risk}${approval}${branches}</div>`;
}

async function renderSop(){
  const el=document.getElementById('sopTreeList'); if(!el)return;
  try{
    const r=await api('/api/sop');
    const templates=r.templates||[];
    const sel=document.getElementById('sopExportSelect');
    if(sel)sel.innerHTML=templates.map(t=>`<option value="${jsAttr(t.id)}">${esc(t.title)}</option>`).join('');
    el.innerHTML=templates.map(t=>`<details class="inspector-block" style="margin-bottom:8px;"><summary style="cursor:pointer;font-weight:600;">${esc(t.icon||'📖')} ${esc(t.title)} <small style="color:var(--muted);">— ${(t.nodes||[]).length} عقدة</small></summary><p style="font-size:12px;color:var(--muted);margin:8px 0;">${esc(t.description)}</p><div style="border-top:1px solid var(--border);padding-top:8px;">${(t.nodes||[]).filter(n=>!t.nodes.some(x=>x.yes===n.id||x.no===n.id)).map(n=>sopNodeHtml(t.nodes,n.id,new Set())).join('')}</div></details>`).join('')||'<div class="inspector-block">لا توجد قوالب.</div>';
    if(r.note){const st=document.getElementById('sopImportStatus');if(st&&!st.textContent)st.textContent=r.note;}
  }catch(e){el.innerHTML='<div class="inspector-block">تعذّر تحميل قوالب SOP: '+esc(e.message)+'</div>'}
}

async function exportSopPack(){
  try{
    const id=document.getElementById('sopExportSelect').value;
    const r=await api('/api/sop');
    const t=(r.templates||[]).find(x=>x.id===id); if(!t)return;
    const pack=window.MDM1Office.sop.buildPack(t);
    const blob=new Blob([JSON.stringify(pack,null,2)],{type:'application/json'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`mdm1-sop-${t.id}.json`;a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1500);
    window.MDM1Office?.showToast?.('📦 تم تصدير الحزمة — البصمة '+String(pack.fingerprint).slice(0,12),'ok');
  }catch(e){alert('❌ '+e.message)}
}
async function runPlaybook(id){
  const pt=document.getElementById('playbookProjectTitle').value.trim();
  await api('/api/playbooks/run',{method:'POST',body:JSON.stringify({playbookId:id,projectTitle:pt})});
  alert('✅ تم تشغيل القالب وتوزيع المهام والمذكرات بين الأقسام!');
  await bootstrap();switchTab('office');
}

function renderSnapshots(){
  document.getElementById('snapshotsList').innerHTML=(D.snapshots||[]).map(sn=>`
    <div class="approval-card">
      <div>
        <div style="font-size:11px;color:var(--cyan);">🔐 ${esc(sn.alg)} • ${esc(sn.fileCount)} ملف • ${Math.round(sn.size/1024)} KB • ${esc(sn.createdAt?.slice(0,16)||'')}</div>
        <h4>${esc(sn.label)}</h4>
      </div>
      <div class="approval-actions">
        <button class="btn btn-secondary" data-act="downloadSnapshot" data-args="${escAttr(JSON.stringify([sn.id]))}">⬇️ تحميل</button>
        <button class="btn btn-approve" data-act="restoreSnapshot" data-args="${escAttr(JSON.stringify([sn.id]))}">⏪ استعادة (Time-Travel)</button>
      </div>
    </div>
  `).join('')||'<div class="approval-card">لا توجد نسخ احتياطية مشفرة بعد.</div>';
}
async function restoreSnapshot(id){
  const pass=prompt('أدخل كلمة مرور فك التشفير (اتركه فارغاً إذا استخدمت المفتاح الافتراضي):','');
  if(pass===null)return;
  try{
    const r=await api('/api/snapshots/restore',{method:'POST',body:JSON.stringify({id,passphrase:pass})});
    alert(`⏪ تمت الاستعادة بنجاح! (${r.restoredCount} ملف من نقطة ${r.snapshotDate})`);
    await bootstrap();
  }catch(e){alert('❌ '+e.message)}
}

function renderIncidents(){
  document.getElementById('incidentsList').innerHTML=(D.state.incidents||[]).map(inc=>`
    <div class="approval-card ${inc.status==='active'?'rejected':'approved'}" style="flex-direction:column;align-items:stretch;">
      <div style="display:flex;justify-content:space-between;">
        <strong>🚨 ${esc(inc.reason)}</strong>
        <span style="font-size:11px;">${inc.status==='active'?'🔴 نشط':'✅ تم الحل'} • ${inc.triggeredAt?.slice(0,16)||''}</span>
      </div>
      <div style="font-size:12px;color:var(--muted);margin-top:5px;white-space:pre-wrap;">🛡️ <strong>تقرير مسؤول الأمان:</strong>\n${esc(inc.securityReport)}</div>
    </div>
  `).join('')||'<div class="approval-card">✅ لا توجد حوادث طوارئ مسجلة — الشركة تعمل بأمان.</div>';
}

async function triggerKillSwitchQuick(){
  if(!confirm('🚨 هل أنت متأكد من تفعيل زر الطوارئ (Kill Switch)؟ سيتم إيقاف Webhooks والمهام المجدولة وتجميد الحملات التسويقية فوراً!'))return;
  const reason=prompt('سبب الطوارئ (اختياري):','إجراء وقائي فوري')||'إجراء وقائي فوري';
  await api('/api/incident/trigger',{method:'POST',body:JSON.stringify({reason})});
  await bootstrap();switchTab('incident');
}
async function recoverEmergency(){
  await api('/api/incident/recover',{method:'POST'});
  await bootstrap();
}

document.getElementById('simulatorForm').addEventListener('submit',async e=>{
  e.preventDefault();const b=document.getElementById('runSimBtn');b.disabled=true;b.textContent='⏳ جاري المحاكاة...';
  try{
    await api('/api/simulator/run',{method:'POST',body:JSON.stringify({
      projectName:document.getElementById('simName').value,
      fixedCostUsd:document.getElementById('simFixed').value,
      adBudgetUsd:document.getElementById('simAd').value,
      pricePerCustomerUsd:document.getElementById('simPrice').value,
      apiCostPerCustomerUsd:document.getElementById('simApi').value,
      conversionRatePct:document.getElementById('simConv').value,
      cpcUsd:document.getElementById('simCpc').value,
      probabilities:document.getElementById('simProbabilities').value
    })});
    await bootstrap();
  }catch(err){alert(err.message)}finally{b.disabled=false;b.textContent='🔮 تشغيل المحاكاة الآن'}
});

document.getElementById('snapshotForm').addEventListener('submit',async e=>{
  e.preventDefault();
  await api('/api/snapshots/create',{method:'POST',body:JSON.stringify({label:document.getElementById('snapLabel').value,passphrase:document.getElementById('snapPass').value})});
  document.getElementById('snapshotForm').reset();await bootstrap();
});

document.getElementById('snapshotImportForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const file=document.getElementById('snapshotImportFile').files[0], pass=document.getElementById('snapshotImportPass').value, btn=document.getElementById('importSnapshotBtn');
  if(!file)return;
  btn.disabled=true;btn.textContent='⏳ جارٍ التحقق...';
  try{
    const text=await file.text();
    const record=JSON.parse(text);
    const r=await api('/api/snapshots/import',{method:'POST',body:JSON.stringify({record:record,passphrase:pass})});
    alert(`✅ ${r.message}`);document.getElementById('snapshotImportForm').reset();await bootstrap();
  }catch(err){alert('❌ '+err.message)}
  finally{btn.disabled=false;btn.textContent='📥 استيراد والتحقق'}
});

document.getElementById('incidentForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const b=document.getElementById('triggerIncidentBtn');b.disabled=true;
  try{
    await api('/api/incident/trigger',{method:'POST',body:JSON.stringify({reason:document.getElementById('incidentReasonInput').value})});
    document.getElementById('incidentForm').reset();await bootstrap();
  }finally{b.disabled=false;}
});

bootstrap();
