  /* ==========================================================================
     Revenue machine ("ماكينة الإيرادات")
     --------------------------------------------------------------------------
     One button starts the whole office as one real-work run:
       • autopilot keeps discovering/analysing real pages and preparing leads;
       • every employee duty runs once now (not just "when due");
       • a sales-experiment brief is built ONLY from real local records;
       • the brief becomes a marketing approval, never an automatic publication.

     There are no invented revenue figures and no provider secrets in this file.
     ========================================================================== */
  var RM_GOAL = 'تجربة مبيعات حقيقية: حلّل صفحات https://mdm1.org/ وحوّل العملاء المحتملين إلى رسائل متابعة جاهزة للاعتماد، دون وعود أو أرقام غير مثبتة.';
  var rmBusy = false;
  var rmPanelTimer = null;

  function revenueState() {
    if (!state.revenueMachine || typeof state.revenueMachine !== 'object') {
      state.revenueMachine = { enabled: false, runs: 0, lastRunAt: null, log: [], experiment: null, needs: '' };
    }
    var r = state.revenueMachine;
    if (!Array.isArray(r.log)) r.log = [];
    if (typeof r.runs !== 'number') r.runs = 0;
    return r;
  }
  function revenueLog(msg, kind) {
    var r = revenueState();
    r.log.unshift({ t: nowIso(), m: String(msg).slice(0, 320), k: kind || 'info' });
    r.log = r.log.slice(0, 40);
    saveState();
    renderRevenuePanel();
    if ((kind === 'ok' || kind === 'warn') && typeof appNotify === 'function') {
      appNotify(kind === 'ok' ? '💰 ماكينة الإيرادات' : '⚠️ ماكينة الإيرادات', String(msg).slice(0, 180), 'revenue-' + kind);
    }
  }
  function revenueFacts() {
    var ap = typeof apState === 'function' ? apState() : {};
    var ledger = typeof ledgerNumbers === 'function' ? ledgerNumbers() : { rev: 0, exp: 0, mr: 0, me: 0, n: 0 };
    var customers = state.customers || [];
    var pending = (state.approvals || []).filter(function (a) { return a && a.status === 'pending'; }).length;
    return {
      day: new Date().toISOString().slice(0, 10),
      analyzedPages: Object.keys(ap.everAnalyzed || ap.analyzed || {}).length,
      prospects: num(ap.leads, 0),
      prospectsDetailed: Object.keys(ap.prospects || {}).length,
      customers: customers.length,
      potentialCustomers: customers.filter(function (c) { return c.stage === 'عميل محتمل' || c.stage === 'قيد التفاوض'; }).length,
      dueFollowUps: typeof promoDueLeads === 'function' ? promoDueLeads().length : 0,
      ledgerEntries: num(ledger.n, 0),
      revenueUsd: num(ledger.rev, 0),
      collectedUsd: num(ledger.collectedRev, 0),
      expensesUsd: num(ledger.exp, 0),
      pendingApprovals: pending,
      autopilotOn: Boolean(ap.enabled),
      employeesOn: Boolean(state.shifts && state.shifts.enabled)
    };
  }
  function buildRevenueExperiment() {
    var r = revenueState(), f = revenueFacts(), day = f.day;
    /* One sales experiment per calendar day. The previous guard only reused
       a pending approval, so approving/rejecting it and pressing the button
       again created a second experiment on the same day. */
    if (r.experiment && r.experiment.day === day && r.experiment.approvalId) {
      var existing = (state.approvals || []).find(function (a) { return a && a.id === r.experiment.approvalId; });
      if (existing) {
        r.experiment.approvalStatus = existing.status;
        return r.experiment;
      }
    }
    if (r.experiment && r.experiment.day === day && (state.approvals || []).some(function (a) {
      return a && a.id === r.experiment.approvalId && a.status === 'pending';
    })) return r.experiment;

    var hasRealInputs = f.analyzedPages > 0 || f.prospects > 0 || f.customers > 0 || f.dueFollowUps > 0 || f.ledgerEntries > 0;
    if (!hasRealInputs) {
      r.experiment = null;
      r.needs = 'data';
      revenueLog('لم تُنشأ موافقة تسويقية: لا توجد بعد بيانات فعلية (صفحات محللة أو عملاء محتملون أو سجلات CRM أو قيود مالية). لن نصنع تجربة شكلية.', 'warn');
      return null;
    }
    var lines = [
      '🎯 تجربة مبيعات حقيقية — ' + day,
      '',
      'المدخلات من سجلات المكتب الفعلية فقط (لا أرقام متخيّلة):',
      '• صفحات محلَّلة: ' + f.analyzedPages,
      '• عملاء محتملون من البحث الحي: ' + f.prospects,
      '• عملاء في CRM: ' + f.customers + ' (منهم ' + f.potentialCustomers + ' قابلون للمتابعة)',
      '• متابعات مستحقة اليوم: ' + f.dueFollowUps,
      '• قيود مالية مسجّلة: ' + f.ledgerEntries + ' — إيرادات مسجّلة $' + f.revenueUsd.toFixed(2) + ' (محصّل مؤكد منها $' + f.collectedUsd.toFixed(2) + ') / مصروفات $' + f.expensesUsd.toFixed(2),
      '',
      'خطة التنفيذ:',
      '1) الأتمتة تكمل حصر الصفحات وتحليل الأعلى قيمة وتجهّز العملاء المحتملين.',
      '2) الموظفون ينفّذون مهامهم الآن: المحاسبة من الدفتر، التسويق يكتب المتابعات، السكرتيرة تلخّص الحالة.',
      '3) تُودَع رسائل المتابعة في «الموافقات». لا يُرسل ولا يُنشر شيء قبل موافقتك الصريحة.',
      '',
      'مقياس النجاح: عدد الردود الحقيقية والمتابعات المعتمدة — وليس عدد المنشورات.'
    ];
    var agent = typeof getAgent === 'function' ? getAgent('marketing-lead') : null;
    var apr = addApproval({
      agentId: agent ? agent.id : 'marketing-lead',
      agentName: agent ? agent.name : 'مسؤول التسويق',
      title: 'تجربة مبيعات حقيقية — ' + day,
      details: lines.join('\n'),
      risk: 'medium',
      actionType: 'publish_marketing',
      _skipQuality: true
    });
    r.experiment = {
      id: 'rm-exp-' + day + '-' + uuid().slice(0, 6),
      day: day,
      approvalId: apr.id,
      approvalStatus: apr.status,
      facts: f,
      createdAt: nowIso()
    };
    saveState();
    logAudit('revenue_experiment_created', 'ceo', 'Built sales experiment from real office records', { id: r.experiment.id, approvalId: apr.id });
    return r.experiment;
  }
  function rmReject(msg) {
    if (typeof showToast === 'function') showToast(msg, 'err');
    return Promise.resolve({ ok: false, error: msg });
  }
  function runRevenueMachine() {
    var r = revenueState();
    if (rmBusy) return Promise.resolve({ ok: false, busy: true }); /* silent: double taps and duplicate bindings are not errors */
    if (state.emergencyMode) return rmReject('وضع الطوارئ مفعّل؛ شغّل الماكينة بعد الاستعادة.');
    if (typeof isUnlocked === 'function' && !isUnlocked()) {
      if (typeof showVaultGate === 'function') showVaultGate();
      return rmReject('🔐 الخزنة مقفلة — افتحها من شاشة القفل ثم أعد تشغيل الماكينة.');
    }
    rmBusy = true;
    r.enabled = true;
    r.runs = num(r.runs, 0) + 1;
    r.needs = '';
    saveNow();
    revenueLog('▶️ بدأت ماكينة الإيرادات: تجربة مبيعات + تشغيل المكتب وكل الموظفين.', 'ok');

    if (typeof startBackgroundLoops === 'function') startBackgroundLoops();
    if (typeof shiftState === 'function') { shiftState().enabled = true; }
    if (typeof apState === 'function' && typeof apStart === 'function') {
      var ap = apState();
      ap.goal = RM_GOAL;
      if (!ap.enabled) apStart(RM_GOAL);
      else { ap.nextAt = 0; if (typeof apTick === 'function') apTick(); }
    }

    var exp = buildRevenueExperiment();
    var chain = Promise.resolve();
    if (typeof shiftCloudSync === 'function') {
      chain = chain.then(function () { return shiftCloudSync().catch(function () { return null; }); });
    }
    chain = chain.then(function () {
      /* Without a proven live model every duty fails one by one; say so once
         instead of burning the run on predictable failures. Local-record work
         (the experiment above) already happened and still counts. */
      if (typeof apModelReady === 'function' && !apModelReady()) return Promise.resolve({ ran: [], noModel: true });
      return typeof shiftRunAll === 'function' ? shiftRunAll(true) : Promise.resolve({ ran: [] });
    });
    return chain.then(function (res) {
      if (res && res.busy) {
        r.lastRunAt = nowIso();
        r.needs = 'busy';
        saveNow();
        revenueLog('لم تبدأ دورة موظفين جديدة لأن هناك مهمة دوام جارية بالفعل. لم تُسجّل هذه المحاولة كإنجاز؛ أعد التشغيل بعد انتهاء المهمة الحالية.', 'warn');
        if (typeof showToast === 'function') showToast('هناك موظف ينفّذ مهمة حالياً. لم تُحتسب هذه المحاولة كنجاح؛ أعد التشغيل بعد انتهائه.', 'warn');
        return { ok: false, started: true, busy: true, experiment: exp, duties: [] };
      }
      if (res && res.noModel) {
        r.lastRunAt = nowIso();
        r.needs = 'provider';
        saveNow();
        revenueLog('مهام الموظفين متوقفة: لا يوجد نموذج حي مثبت بعد. اختبر الاتصال من «الأدوات ← الاتصال» أو أرسل سؤالًا قصيرًا للمساعد، ثم أعد التشغيل.', 'warn');
        if (exp) revenueLog('تجربة المبيعات ' + exp.id + ' جاهزة في «الموافقات». لا إرسال قبل اعتمادك.', 'ok');
        if (typeof showToast === 'function') showToast('مهام الموظفين تنتظر نموذجًا حيًا مثبتًا: اختبر الاتصال أولًا.', 'warn');
        return { ok: false, started: true, needs: 'provider', counts: { done: 0, failed: 0, waiting: 0, skipped: 0 }, experiment: exp, duties: [] };
      }
      var rows = res && Array.isArray(res.ran) ? res.ran : [];
      var done = rows.filter(function (x) { return x.status === 'done'; }).length;
      var failed = rows.filter(function (x) { return x.status === 'failed'; }).length;
      var waiting = rows.filter(function (x) { return x.status === 'waiting-model'; }).length;
      var skipped = rows.filter(function (x) { return x.status === 'already' || x.status === 'scheduled'; }).length;
      r.lastRunAt = nowIso();
      if (waiting && typeof apModelReady === 'function' && !apModelReady()) r.needs = 'provider';
      else if (failed) r.needs = 'provider';
      else if (!done) r.needs = waiting ? 'provider' : 'work';
      else if (!exp) r.needs = 'data';
      saveNow();
      var clean = done > 0 && failed === 0 && waiting === 0 && Boolean(exp);
      revenueLog('نتيجة تشغيل الموظفين: نجاح ' + done + '، فشل ' + failed + '، انتظار نموذج ' + waiting + '، تخطّي ' + skipped + '. لا يُحتسب أي فشل أو تخطٍ كإنجاز.', clean ? 'ok' : 'warn');
      if (exp) revenueLog('تجربة المبيعات ' + exp.id + ' جاهزة في «الموافقات». لا إرسال قبل اعتمادك.', 'ok');
      else revenueLog('لم تُنشأ موافقة تسويقية لعدم وجود مدخلات فعلية كافية. أضف بيانات حقيقية ثم أعد التشغيل.', 'warn');
      var onlyData = !exp && done > 0 && failed === 0 && waiting === 0;
      if (typeof showToast === 'function') showToast(!clean
        ? (onlyData ? 'نُفّذت مهام الموظفين (' + done + ')، لكن تجربة المبيعات تنتظر بيانات فعلية.' : 'لم يكتمل إنتاج فعلي. راجع سجل الدوام وحالة مزود النموذج والبيانات المطلوبة.')
        : 'اكتملت مهام فعلية. راجع النتائج والموافقات قبل أي نشر.', clean ? 'ok' : 'warn');
      if (typeof shGoTab === 'function') shGoTab(exp ? 'approvals' : 'shifts');
      return { ok: clean, started: true, counts: { done: done, failed: failed, waiting: waiting, skipped: skipped }, experiment: exp, duties: rows };
    }).catch(function (e) {
      revenueLog('تعذّر إكمال التشغيل: ' + ((e && e.message) || String(e)), 'warn');
      return { ok: false, error: (e && e.message) || String(e) };
    }).then(function (out) {
      rmBusy = false;
      renderRevenuePanel();
      return out;
    });
  }
  /* Page analysis starts with the machine but runs in the background, so say
     where it really is instead of asking the owner to start it. */
  function revenueDataLine() {
    var head = '📭 لا توجد بعد بيانات فعلية كافية. ';
    if (typeof apState !== 'function' || typeof apModelReady !== 'function') return head + 'أضف عملاء أو قيوداً مالية ثم أعد التشغيل.';
    var ap = apState(), scan = ap.scan;
    if (!apModelReady()) return head + 'تحليل صفحات الموقع متوقف لأنه لا يوجد نموذج ذكاء يعمل. افتح «الأدوات ← الاتصال»، أضف مفتاح مزود ونفّذ «فحص الاتصال».';
    if (!ap.enabled) return head + 'تحليل صفحات الموقع متوقف. اضغط «شغّل الماكينة» لاستئنافه.';
    if (scan && !scan.complete) return head + 'جارٍ حصر صفحات الموقع (' + (scan.scanned || 0) + ' من ' + (scan.queue || []).length + ' حتى الآن)، ويبدأ التحليل بعد اكتمال الحصر. اترك المكتب مفتوحاً.';
    return head + 'تحليل صفحات الموقع يعمل في الخلفية. اترك المكتب مفتوحاً ثم أعد التشغيل بعد ظهور صفحات محلَّلة.';
  }
  function revenueStatusLine() {
    var r = revenueState(), f = revenueFacts();
    if (typeof isUnlocked === 'function' && !isUnlocked()) return '🔐 مقفلة — افتح الخزنة ثم شغّل الماكينة.';
    if (rmBusy) return '⚙️ تعمل الآن على تشغيل المكتب والموظفين...';
    if (r.needs === 'key' || r.needs === 'provider') return '🔑 مهام الذكاء تنتظر مفتاح نموذج داخل الخزنة. افتح «الأدوات ← الاتصال» وأضف مفتاح مزودك؛ بدون مفتاح تُجهَّز حزم النشر من السجلات المحلية فقط ولا تُكتب رسائل جديدة.';
    if (r.needs === 'data') return revenueDataLine();
    if (r.needs === 'work') return '⏳ لم تُنجز مهام في التشغيل الأخير — راجع سجل الدوام أدناه ثم أعد المحاولة.';
    if (r.needs === 'busy') return '⏳ هناك مهمة دوام جارية بالفعل؛ انتظر انتهاءها ثم أعد التشغيل.';
    return '🟢 جاهزة — ' + f.analyzedPages + ' صفحة محلَّلة، ' + f.customers + ' عميل، ' + f.pendingApprovals + ' موافقة معلّقة.';
  }
  function renderRevenuePanel() {
    var m = document.getElementById('rmModal'); if (!m) return;
    var r = revenueState(), f = revenueFacts(), box = m.querySelector('.office-modal-card'); if (!box) return;
    var oldScroll = m.querySelector('#rmLog') ? m.querySelector('#rmLog').scrollTop : 0;
    box.innerHTML = '<h2>💰 ماكينة الإيرادات</h2>' +
      '<p id="rmStatus" class="ap-status ' + (rmBusy ? '' : (r.needs === 'key' || r.needs === 'provider' || r.needs === 'data' || r.needs === 'work') ? 'warn' : 'ok') + '">' + esc(revenueStatusLine()) + '</p>' +
      '<p>تجربة مبيعات من سجلاتك الحقيقية: تشغّل الأتمتة وتنفّذ مهام كل الموظفين الآن، ثم تضع رسائل المتابعة في «الموافقات». التشغيل التلقائي مفعّل مرة يومياً عند فتح المكتب؛ لا يُنشر ولا يُرسل شيء تلقائياً.</p>' +
      '<div class="ap-stats">' +
      '<span>🔁 تشغيلات: ' + num(r.runs, 0) + '</span>' +
      '<span>🌐 صفحات محلَّلة: ' + f.analyzedPages + '</span>' +
      '<span>👥 عملاء: ' + f.customers + '</span>' +
      '<span>📥 موافقات: ' + f.pendingApprovals + '</span>' +
      '<span>💵 إيرادات مسجّلة: $' + f.revenueUsd.toFixed(2) + ' (محصّل مؤكد: $' + f.collectedUsd.toFixed(2) + ')</span>' +
      '</div>' +
      (r.experiment ? '<div class="promo-box"><div class="promo-head"><strong>🧪 تجربة المبيعات</strong></div><small>' + esc(r.experiment.id) + ' — ' + esc(r.experiment.approvalStatus) + '</small></div>' : '') +
      (function () {
        var outbox = Array.isArray(state.agentBridgeOutbox) ? state.agentBridgeOutbox : [];
        var rep = state.demandDailyReport && typeof state.demandDailyReport === 'object' ? state.demandDailyReport : null;
        if (!outbox.length && !rep) return '';
        var line = outbox.length + ' صف مسودة محلي — لا يُدرج في agent_bridge ولا يُرسل إلا بعد اعتمادك';
        if (rep) line += ' · آخر تقرير ' + esc(String(rep.day || '')) + ': طلبات ' + num(rep.requestsFound, 0) + '، عروض ' + num(rep.proposalsDrafted, 0) + '، معتمدة ' + num(rep.proposalsApproved, 0) + '، ردود ' + num(rep.replies, 0) + '، محصّل $' + num(rep.collectedUsd, 0).toFixed(2);
        return '<div class="promo-box"><div class="promo-head"><strong>📨 صفوف agent_bridge المسودة</strong></div><small>' + esc(line) + '</small></div>';
      })() +
      '<div class="ap-actions">' +
      '<button type="button" class="btn btn-primary" id="rmRun">' + (rmBusy ? '⏳ جارٍ التشغيل...' : '▶️ شغّل الماكينة الآن') + '</button>' +
      ((r.needs === 'provider' || r.needs === 'key') ? '<button type="button" class="btn btn-secondary" id="rmKeys">🔑 إعدادات مفاتيح النموذج</button>' : '') +
      '<button type="button" class="btn btn-secondary" id="rmApprovals">⏳ الموافقات</button>' +
      '<button type="button" class="btn btn-secondary" id="rmShift">🕘 دوام الموظفين</button>' +
      '<button type="button" class="btn btn-secondary" id="rmClose">إغلاق</button></div>' +
      '<div id="rmLog" class="ap-log">' + (r.log.length ? r.log.slice(0, 25).map(function (x) {
        return '<div class="ap-line ' + esc(x.k) + '"><small>' + esc(String(x.t).slice(11, 19)) + '</small> ' + esc(x.m) + '</div>';
      }).join('') : '<div class="ap-line">لم تُشغَّل بعد.</div>') + '</div>';
    var run = box.querySelector('#rmRun'); if (run) run.onclick = function () { runRevenueMachine(); };
    var rk = box.querySelector('#rmKeys'); if (rk) rk.onclick = function () { m.remove(); if (typeof shGoTab === 'function') shGoTab('tools'); };
    var ap = box.querySelector('#rmApprovals'); if (ap) ap.onclick = function () { m.remove(); if (typeof shGoTab === 'function') shGoTab('approvals'); };
    var sh = box.querySelector('#rmShift'); if (sh) sh.onclick = function () { m.remove(); if (typeof openShift === 'function') openShift(); };
    box.querySelector('#rmClose').onclick = function () { m.remove(); };
    var log = box.querySelector('#rmLog'); if (log) log.scrollTop = oldScroll;
  }
  function openRevenuePanel() {
    var old = document.getElementById('rmModal'); if (old) old.remove();
    var m = document.createElement('div');
    m.id = 'rmModal'; m.className = 'office-modal';
    m.innerHTML = '<div class="office-modal-card"><h2>💰 ماكينة الإيرادات</h2><p>جارٍ القراءة من سجلات المكتب...</p></div>';
    document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    renderRevenuePanel();
    if (rmPanelTimer) window.clearInterval(rmPanelTimer);
    rmPanelTimer = window.setInterval(function () {
      if (!document.getElementById('rmModal')) { window.clearInterval(rmPanelTimer); rmPanelTimer = null; return; }
      renderRevenuePanel();
    }, 1200);
  }
  function revenueInit() {
    var b = document.getElementById('quickRevenueBtn');
    if (b) b.onclick = function () { openRevenuePanel(); runRevenueMachine(); };
    var one = document.getElementById('oneClickEverythingBtn');
    if (one) one.onclick = function () { openRevenuePanel(); runRevenueMachine(); };
  }

  /* ── daily demand scan ───────────────────────────────────────────────────
     Reads data/demand-requests.json (real requests collected from the
     freelance markets, each with its URL, date, budget, status and the mdm1.org
     pages that match it). Every new request becomes ONE tailored proposal
     draft + ONE agent_bridge draft row in the local outbox. Nothing is sent:
     the approval queue is the only way out, and no proposal promises a feature
     that is not in the real product. The daily report counts requests, drafts,
     owner-approved proposals, replies and ONLY collected income. */
  var DEMAND_WINDOW_DAYS = 7;
  var DEMAND_MAX_DRAFTS = 3;
  function runDemandScan() {
    return nativeFetch(location.origin + '/data/demand-requests.json', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) {
        logAudit('demand_scan', 'demand-researcher', 'تعذر قراءة ملف الطلبات: HTTP ' + r.status);
        saveState();
        return { skipped: 'no-feed', http: r.status };
      }
      return r.json().then(function (feed) {
        feed = feed || {};
        var seen = state.demandSeen = (state.demandSeen && typeof state.demandSeen === 'object') ? state.demandSeen : {};
        var cutoff = new Date(Date.now() - DEMAND_WINDOW_DAYS * 86400000).toISOString().slice(0, 10);
        var rows = Array.isArray(feed.requests) ? feed.requests : [];
        var fresh = rows.filter(function (q) {
          var at = String((q && q.posted_at) || '').slice(0, 10);
          return q && q.id && q.url && at && at >= cutoff && !seen[q.id] && String(q.status || 'open') === 'open';
        });
        var matched = fresh.filter(function (q) {
          return (Array.isArray(q.matches) ? q.matches : []).some(function (m) { return /^https:\/\/mdm1\.org\//.test(String(m)); });
        }).slice(0, DEMAND_MAX_DRAFTS);
        state.agentBridgeOutbox = Array.isArray(state.agentBridgeOutbox) ? state.agentBridgeOutbox : [];
        var drafted = [];
        matched.forEach(function (q) {
          var matches = q.matches.filter(function (m) { return /^https:\/\/mdm1\.org\//.test(String(m)); });
          var platform = String(q.platform || 'external').slice(0, 120);
          var title = String(q.title || q.id).slice(0, 160);
          var body = [
            'عرض مخصص للطلب: ' + title,
            'الطلب: ' + q.url,
            'المنصة: ' + platform + (q.budget ? ' | الميزانية المعلنة: ' + String(q.budget).slice(0, 60) : '') + (q.posted_at ? ' | نُشر: ' + String(q.posted_at).slice(0, 10) : ''),
            '',
            'مرحبًا، قرأت طلبكم بعناية.',
            'أقدر أخدمه عبر أدوات MDM1 الموجودة فعلاً: ' + matches.slice(0, 3).join(' ، '),
            '',
            'النطاق المقترح: تخصيص الأداة لاحتياجكم + اختبارها على بياناتكم قبل التسليم.',
            'التسليم: نسخة مخصصة جاهزة للاستخدام، مع شرح مختصر واختبارات.',
            'السعر المبدئي: $49 للخدمة لمرة واحدة، أو اشتراك شهري حسب الاستخدام (راجع https://mdm1.org/services/).',
            'هذا عرض مبدئي غير ملزم، وأي التزام نهائي يحتاج موافقة المالك.',
            '',
            'https://mdm1.org/'
          ].join('\n');
          var row = {
            kind: 'task', status: 'draft', platform: platform, created_by: 'office',
            body: body, created_at: nowIso(), updated_at: nowIso()
          };
          state.agentBridgeOutbox.unshift(row);
          state.agentBridgeOutbox = state.agentBridgeOutbox.slice(0, 50);
          addApproval({
            agentId: 'proposal-writer', agentName: 'كاتب عروض',
            title: 'عرض مخصص جاهز للمراجعة: ' + title.slice(0, 70),
            details: body + '\n\nصف agent_bridge (draft):\n' + JSON.stringify({ kind: row.kind, status: row.status, platform: row.platform, body: row.body.slice(0, 500) }),
            risk: 'low', actionType: 'send_customer_message',
            payload: { demandId: q.id, url: q.url, platform: platform }, _skipQuality: true
          });
          seen[q.id] = nowIso();
          drafted.push(q.id);
        });
        var report = demandDailyReport(feed, fresh, matched, drafted);
        hrWorkloadCheck();
        saveState();
        return { found: fresh.length, drafted: drafted.length, skippedUnmatched: fresh.length - matched.length, report: report };
      });
    });
  }
  function demandDailyReport(feed, fresh, matched, drafted) {
    var day = new Date().toISOString().slice(0, 10);
    var mine = (state.approvals || []).filter(function (a) { return a && a.payload && a.payload.demandId; });
    var approved = mine.filter(function (a) { return a.status === 'approved'; }).length;
    var pending = mine.filter(function (a) { return a.status === 'pending'; }).length;
    var replies = Array.isArray(state.demandReplies) ? state.demandReplies.length : 0;
    var collected = typeof ledgerNumbers === 'function' ? num(ledgerNumbers().collectedRev, 0) : 0;
    var report = {
      day: day, feedGeneratedAt: String((feed && feed.generated_at) || ''), requestsFound: fresh.length,
      proposalsDrafted: drafted.length, proposalsApproved: approved, proposalsPending: pending,
      replies: replies, collectedUsd: collected,
      note: 'الموافقات والمنشورات ليست إيرادًا؛ يُحتسب فقط المال المحصّل من مصدر دفع حقيقي.'
    };
    state.demandDailyReport = report;
    logAudit('demand_report', 'proposal-writer', 'طلبات: ' + fresh.length + '، عروض مسودة: ' + drafted.length + '، معتمدة: ' + approved + '، ردود: ' + replies + '، محصّل $' + Number(collected).toFixed(2));
    return report;
  }

  /* ── daily product pipeline ───────────────────────────────────────────────
     The site ships new apps and tools every day. This job reads the real
     catalogue, picks the newest products the office has not prepared yet, and
     puts ONE approval in the queue containing, for each product: its live link,
     a one-off service offer, a monthly subscription option and ready promo copy
     that always carries the product link and https://mdm1.org/. It never
     publishes or messages anyone: marketing approval stays with the owner, and
     HR only proposes extra staff when the workload rule really fires. */
  var PP_MAX = 3;
  function productUrl(p) { return 'https://mdm1.org/' + (p.kind === 'apps' ? 'apps' : 'tools') + '/' + p.slug + '.html'; }
  function runProductPipeline() {
    function readCatalog(name, key) {
      return nativeFetch(location.origin + '/data/' + name, { cache: 'no-store' }).then(function (r) {
        if (!r.ok) return { error: name + ': HTTP ' + r.status };
        return r.json().then(function (d) {
          return { items: Array.isArray(d) ? d : (d && Array.isArray(d[key]) ? d[key] : []) };
        }).catch(function (e) { return { error: name + ': JSON غير صالح — ' + (e.message || e) }; });
      }).catch(function (e) { return { error: name + ': ' + (e.message || e) }; });
    }
    return Promise.all([readCatalog('apps.json', 'apps'), readCatalog('tools.json', 'tools')]).then(function (res) {
      var seen = state.productPipelineSeen = (state.productPipelineSeen && typeof state.productPipelineSeen === 'object') ? state.productPipelineSeen : {};
      var cutoff = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
      var fresh = [];
      [['apps', res[0]], ['tools', res[1]]].forEach(function (pair) {
        var kind = pair[0], r = pair[1] || {};
        (r.items || []).forEach(function (it) {
          var slug = String(it.slug || ''), date = String(it.date || '');
          if (!slug || !date || date < cutoff) return;
          var key = kind + ':' + slug;
          if (seen[key]) return;
          fresh.push({ key: key, kind: kind, slug: slug, date: date, title: String(it.title || slug), description: String(it.description || '') });
        });
      });
      var errors = [res[0], res[1]].filter(function (x) { return x && x.error; }).map(function (x) { return x.error; });
      fresh.sort(function (a, b) { return a.date < b.date ? 1 : (a.date > b.date ? -1 : (a.slug < b.slug ? -1 : 1)); });
      fresh = fresh.slice(0, PP_MAX);
      if (!fresh.length) {
        logAudit('product_pipeline', 'product-manager', 'لا منتجات جديدة خلال 7 أيام' + (errors.length ? ' — أخطاء قراءة: ' + errors.join('; ') : ''));
        saveState();
        return { skipped: 'nothing-new', errors: errors };
      }
      var lines = [
        '🎁 خط الإنتاج اليومي — ' + fresh.length + ' منتج جديد من الموقع جاهز للتجهيز للبيع/الاشتراك',
        '',
        'كل منتج بيعتمد على بيانات الكتالوج الحقيقية فقط (لا أرقام مبيعات متخيّلة):'
      ];
      fresh.forEach(function (p) {
        var url = productUrl(p);
        lines.push('');
        lines.push('• ' + p.title + ' (' + (p.kind === 'apps' ? 'تطبيق' : 'أداة') + '، ' + p.date + ')');
        lines.push('  الرابط: ' + url);
        lines.push('  عرض مقترح: تخصيص/خدمة لمرة واحدة $49، أو اشتراك شهري حسب الاستخدام.');
        lines.push('  نص ترويجي جاهز: ' + p.title + ' — ' + p.description.slice(0, 140) + ' جرّبه: ' + url + ' | https://mdm1.org/');
      });
      lines.push('');
      lines.push('خطوات الموظفين: مدير المنتج يحدد الباقة، التسويق يجهّز الحملة، المبيعات تجهّز رسائل للطلب المدفوع. لا يُنشر ولا يُرسل أي شيء قبل اعتمادك من «الموافقات».');
      addApproval({
        agentId: 'product-manager', agentName: 'مدير المنتج',
        title: 'خط الإنتاج: ' + fresh.length + ' منتج جديد جاهز للبيع/الاشتراك',
        details: lines.join('\n'), risk: 'medium', actionType: 'publish_marketing',
        payload: { products: fresh.map(function (p) { return { kind: p.kind, slug: p.slug, date: p.date, url: productUrl(p) }; }) },
        _skipQuality: true
      });
      fresh.forEach(function (p) { seen[p.key] = nowIso(); });
      hrWorkloadCheck();
      saveState();
      logAudit('product_pipeline', 'product-manager', 'جهّز ' + fresh.length + ' منتج جديد كموافقة تسويقية واحدة');
      return { prepared: fresh.length, products: fresh.map(function (p) { return p.kind + ':' + p.slug; }), errors: errors };
    });
  }
