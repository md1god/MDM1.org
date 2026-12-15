  /* ==========================================================================
     Employee shifts ("دوام الموظفين") + device notifications
     --------------------------------------------------------------------------
     While the app is open each employee runs duties in their own specialty,
     without waiting for the owner: the accountant summarises the real ledger,
     marketing drafts follow-ups for due leads (as approvals, never sent), the
     marketing lead reminds about today's un-posted promo pack, the executive
     assistant writes an evening report. Duties that use a model are capped per
     day and run one at a time; nothing leaves the company without approval.
     Notifications use the device's own Notification API (no Telegram needed).
     ========================================================================== */
  var SHIFT_LLM_CAP = 14;
  var shiftBusy = false;
  function shiftState() {
    if (!state.shifts || typeof state.shifts !== 'object') state.shifts = {};
    var s = state.shifts;
    if (typeof s.enabled !== 'boolean') s.enabled = true;
    if (!s.done || typeof s.done !== 'object') s.done = {};
    if (!Array.isArray(s.log)) s.log = [];
    if (!s.day || s.day !== new Date().toISOString().slice(0, 10)) { s.day = new Date().toISOString().slice(0, 10); s.llm = 0; }
    s.failUntil = s.failUntil || 0;
    return s;
  }
  function shiftLog(agent, msg) {
    var s = shiftState();
    s.log.unshift({ t: nowIso(), a: agent, m: String(msg).slice(0, 260) });
    s.log = s.log.slice(0, 40);
    saveState();
  }

  /* ── device notifications ─────────────────────────────────────────── */
  var notifyLast = {};
  function notifyOn() {
    try { return typeof Notification !== 'undefined' && Notification.permission === 'granted' && settings.deviceNotify !== false; } catch (e) { return false; }
  }
  /* One notification per event per day. The 60s debounce below only stopped
     bursts; the same duty/approval re-fired on every render. Manual test
     notifications are exempt so the owner can still check the permission. */
  var NOTIFY_DAY_KEY = 'office.notify.day.v1';
  function notifiedToday(tag) {
    var key = String(tag || 'generic'), day = new Date().toISOString().slice(0, 10), seen = {};
    try { seen = JSON.parse(localStorage.getItem(NOTIFY_DAY_KEY) || '{}') || {}; } catch (e) { seen = {}; }
    Object.keys(seen).forEach(function (k) { if (String(seen[k]) !== day) delete seen[k]; });
    if (seen[key] === day) return true;
    seen[key] = day;
    try { localStorage.setItem(NOTIFY_DAY_KEY, JSON.stringify(seen)); } catch (e) { /* storage full: still notify */ }
    return false;
  }
  function appNotify(title, body, tag) {
    if (!notifyOn()) return;
    var key = tag || title, now = Date.now();
    if (key !== 'test' && notifiedToday(key)) return;
    if (notifyLast[key] && now - notifyLast[key] < 60000) return;
    notifyLast[key] = now;
    /* Land on the section the notification is about (approvals for anything
       that needs the owner's decision; the home screen otherwise) instead of
       a dead notification that opens nothing on mobile. */
    var tab = /approv|revenue/i.test(key) ? 'approvals' : 'today';
    var opts = {
      body: String(body || '').slice(0, 180), tag: key,
      icon: './icon-512.webp', badge: './icon-512.webp', dir: 'rtl', lang: 'ar',
      data: { url: '/office/?tab=' + tab, tab: tab }
    };
    function pageNotify() {
      var n = new Notification(title, opts);
      n.onclick = function () {
        try { window.focus(); } catch (e) { /* optional */ }
        try { if (typeof window !== 'undefined' && typeof window.switchTab === 'function') window.switchTab(tab); } catch (e) { /* optional */ }
      };
      return n;
    }
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
        navigator.serviceWorker.getRegistration().then(function (reg) {
          if (reg && reg.showNotification) reg.showNotification(title, opts); else pageNotify();
        }).catch(function () { try { pageNotify(); } catch (e) { /* optional */ } });
      } else pageNotify();
    } catch (e) { /* optional */ }
  }
  function askNotifyPermission() {
    if (typeof Notification === 'undefined') { if (window.MDM1PWA) MDM1PWA.toast('جهازك/متصفحك لا يدعم الإشعارات.'); return Promise.resolve(false); }
    return Notification.requestPermission().then(function (p) {
      if (p === 'granted') { settings.deviceNotify = true; saveSettings(); saveNow(); appNotify('✅ الإشعارات تعمل', 'سأخبرك بما أنجزه الموظفون وبما يحتاج موافقتك.', 'test'); }
      else if (window.MDM1PWA) MDM1PWA.toast('لم تُمنح صلاحية الإشعارات؛ فعّلها من إعدادات المتصفح للموقع.');
      return p === 'granted';
    });
  }

  /* ── duties ───────────────────────────────────────────────────────── */
  function shiftAgent(id) { return getAgent(id) || { id: id, name: id }; }
  function shiftModelOk() { return typeof apModelReady === 'function' && apModelReady() && shiftState().llm < SHIFT_LLM_CAP && Date.now() >= shiftState().failUntil; }
  function shiftAsk(agentId, prompt) {
    var s = shiftState(); s.llm++; saveState();
    return aiGenerate({ agentId: agentId, _urlDone: true, messages: [{ role: 'user', text: prompt }] }).then(function (r) {
      recordUsage(agentId, r.usage);
      if (r.mode !== 'live' || !r.text) { s.failUntil = Date.now() + 30 * 60000; throw new Error('model unavailable'); }
      return r.text;
    });
  }
  function ledgerNumbers() {
    var rev = 0, exp = 0, month = new Date().toISOString().slice(0, 7), mr = 0, me = 0, collectedRev = 0;
    (state.financialLedger || []).forEach(function (e) {
      var v = Number(e.amountUsd) || 0, m = String(e.date || '').slice(0, 7) === month;
      if (e.type === 'expense') { exp += v; if (m) me += v; } else {
        rev += v; if (m) mr += v;
        /* Only entries proven collected count as money received. Manual or
           project-acceptance entries are recorded revenue, not cash. */
        if (e.collected === true || e.source === 'stripe_webhook' || /webhook Stripe/i.test(String(e.notes || ''))) collectedRev += v;
      }
    });
    return { rev: rev, exp: exp, mr: mr, me: me, collectedRev: collectedRev, n: (state.financialLedger || []).length };
  }
  var DUTIES = [
    { id: 'accountant-daily', agent: 'accountant', every: 'day', llm: true, run: function () {
      var n = ledgerNumbers();
      if (!n.n) { return Promise.resolve('لا قيود مالية بعد؛ لن أخترع أرقاماً. سجّل أول إيراد أو مصروف حقيقي في «المالية».'); }
      return shiftAsk('accountant', 'ملخص مالي يومي قصير (4 أسطر كحد أقصى) من هذه الأرقام الحقيقية فقط دون أي تخمين: إجمالي الإيرادات $' + n.rev.toFixed(2) + '، إجمالي المصروفات $' + n.exp.toFixed(2) + '، صافي $' + (n.rev - n.exp).toFixed(2) + '، هذا الشهر: إيراد $' + n.mr.toFixed(2) + ' ومصروف $' + n.me.toFixed(2) + '. نبّه إن كانت المصروفات أكبر من الإيرادات.');
    } },
    { id: 'leads-followup', agent: 'marketing-lead', every: 'day', llm: true, run: function () {
      var due = promoDueLeads().slice(0, 2);
      if (!due.length) return Promise.resolve('لا متابعات مستحقة اليوم.');
      var chain = Promise.resolve(), made = 0;
      due.forEach(function (c) {
        chain = chain.then(function () {
          return shiftAsk('marketing-lead', 'اكتب رسالة متابعة قصيرة ومهذبة بالعربية (3 أسطر) لعميل محتمل اسمه «' + c.name + '». معلومات حقيقية عنه: ' + String(c.notes || c.projectTitle || 'لا تفاصيل').slice(0, 300) + '. لا تذكر أسعاراً أو وعوداً غير موجودة.').then(function (t) {
            addApproval({ agentId: 'marketing-lead', agentName: 'مسؤول التسويق', title: 'رسالة متابعة جاهزة: ' + c.name, details: t, risk: 'medium', actionType: 'publish_marketing', _skipQuality: true });
            c.followUpAt = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10); made++;
          });
        });
      });
      return chain.then(function () { return 'جهّزت ' + made + ' رسالة متابعة في «الموافقات» (لا يُرسل شيء قبل اعتمادك).'; });
    } },
    { id: 'promo-reminder', agent: 'marketing-lead', every: 'day', llm: false, run: function () {
      var day = new Date().toISOString().slice(0, 10), ps = promoState();
      var postedAuto = Object.keys(ps.done).some(function (k) { return k.indexOf(day) === 0; });
      var postedGames = Object.keys(ps.done).some(function (k) { return k.indexOf('games-' + day) === 0; });
      if (postedAuto && postedGames) return Promise.resolve('نُشر اليوم كل شيء: الحزم المؤتمتة ومنشور الألعاب الرابع ✅');
      if (!postedGames) appNotify('🎮 منشور الألعاب اليومي جاهز', 'افتح «النشر اليومي» وانشر منشور الألعاب الرابع المستقل عن الحزم المؤتمتة.', 'promo-games');
      if (!postedAuto) appNotify('📣 حزمة نشر اليوم جاهزة', 'افتح «النشر اليومي» وانشر بضغطة واحدة على كل المنصات.', 'promo');
      return Promise.resolve(!postedGames && !postedAuto
        ? 'ذكّرتك بحزمة اليوم المؤتمتة ومنشور الألعاب الرابع من المكتب.'
        : !postedGames ? 'ذكّرتك بمنشور الألعاب الرابع اليوم.' : 'ذكّرتك بحزمة اليوم المؤتمتة.');
    } },
    { id: 'evening-report', agent: 'executive-assistant', every: 'day', llm: true, hour: 18, run: function () {
      var ap = state.autopilot || {}, pend = (state.approvals || []).filter(function (x) { return x.status === 'pending'; }).length;
      var n = ledgerNumbers();
      return shiftAsk('executive-assistant', 'تقرير مسائي موجز (4 أسطر) بالحقائق فقط: موافقات معلّقة ' + pend + '، عملاء ' + (state.customers || []).length + '، صفحات حُلّلت ' + Object.keys(ap.analyzed || {}).length + '، إيرادات $' + n.rev.toFixed(2) + ' مصروفات $' + n.exp.toFixed(2) + '. اقترح أهم خطوة واحدة للغد.');
    } },
    { id: 'gm-digest', agent: 'general-manager', every: 'day', llm: true, hour: 9, run: function () {
      var pend = (state.approvals || []).filter(function (x) { return x.status === 'pending'; }).length;
      var n = ledgerNumbers();
      return shiftAsk('general-manager', 'ملخص المدير العام (4 أسطر) يجمع الأقسام بالحقائق فقط: موافقات معلّقة ' + pend + '، عملاء ' + (state.customers || []).length + '، إيرادات $' + n.rev.toFixed(2) + ' مصروفات $' + n.exp.toFixed(2) + '. اذكر أهم قرار يحتاج المدير اليوم.');
    } }
  ];
  var shiftBatch = false;
  function shiftErrorText(error) {
    var message = String(error && (error.message || error) || 'unknown error');
    return message
      .replace(/Bearer\s+[^\s]+/gi, 'Bearer [محجوب]')
      .replace(/(?:sk-or-|sk-|gsk_|gh[pousr]_)[A-Za-z0-9_-]{8,}/gi, '[مفتاح محجوب]')
      .replace(/[\r\n]+/g, ' ').slice(0, 180);
  }
  function shiftExecute(d) {
    var s = shiftState(), ag = shiftAgent(d.agent);
    var task = {
      id: 'shf-' + uuid().slice(0, 10),
      agentId: ag.id,
      title: 'دوام تلقائي: ' + String(d.title || d.id).slice(0, 100),
      description: 'مهمة دورية ضمن اختصاص ' + String(ag.name || ag.id) + '.',
      status: 'working',
      source: 'employee-shift',
      dutyId: d.id,
      createdAt: nowIso(),
      startedAt: nowIso()
    };
    state.tasks = Array.isArray(state.tasks) ? state.tasks : [];
    state.tasks.unshift(task);
    if (state.tasks.length > 500) state.tasks.length = 500;
    state.liveBubbles = state.liveBubbles || {};
    state.liveBubbles[ag.id] = 'أعمل على: ' + task.title.slice(0, 34);
    if (typeof recomputeStatus === 'function') recomputeStatus(ag.id);
    saveState();
    shiftBusy = true;
    return Promise.resolve().then(function () { return d.run(); }).then(function (msg) {
      s.done[d.id] = s.day;
      if (typeof completeTask === 'function') {
        completeTask(task.id, 'done', msg, { source: 'employee-shift', dutyId: d.id, completedAt: nowIso() });
      } else {
        task.status = 'done'; task.result = String(msg || '').slice(0, 12000); task.completedAt = nowIso();
        state.liveBubbles[ag.id] = '✅ أنجزت: ' + task.title.slice(0, 26);
      }
      shiftLog(ag.name, msg);
      state.teamChat.push({ id: uuid(), senderId: ag.id, senderName: ag.name + ' (دوام تلقائي)', senderAvatar: ag.avatar || '🤖', role: 'assistant', text: msg, at: nowIso() });
      saveState();
      appNotify('✅ ' + ag.name, msg, 'duty-' + d.id);
      if (typeof telegramNotify === 'function' && settings.telegramChatId) telegramNotify('✅ *' + ag.name + '*\\n' + msg);
      return { id: d.id, taskId: task.id, agentId: ag.id, status: 'done', message: String(msg || '') };
    }).catch(function (e) {
      var detail = shiftErrorText(e);
      if (d.llm) s.failUntil = Date.now() + 30 * 60000;
      var message = '⚠️ فشلت المهمة ولم تُسجّل كإنجاز. ' + detail + ' — ستتم إعادة المحاولة بعد فحص اتصال النموذج.';
      if (typeof completeTask === 'function') {
        completeTask(task.id, 'failed', message, { source: 'employee-shift', dutyId: d.id, error: detail });
      } else {
        task.status = 'failed'; task.result = message; task.completedAt = nowIso();
        state.liveBubbles[ag.id] = '⚠️ تعذّر تنفيذ المهمة';
      }
      shiftLog(ag.name, message);
      state.teamChat.push({ id: uuid(), senderId: ag.id, senderName: ag.name + ' (تعذّر التنفيذ)', senderAvatar: ag.avatar || '⚠️', role: 'assistant', text: message, at: nowIso() });
      saveState();
      appNotify('⚠️ تعذّر عمل ' + ag.name, message, 'duty-failed-' + d.id);
      return { id: d.id, taskId: task.id, agentId: ag.id, status: 'failed', error: detail };
    }).then(function (result) {
      shiftBusy = false;
      return result;
    }, function (e) {
      shiftBusy = false;
      throw e;
    });
  }
  function shiftRunOne(force) {
    if (shiftBusy || shiftBatch) return Promise.resolve({ status: 'busy' });
    var s = shiftState(), day = s.day, hour = new Date().getHours(), pick = null;
    DUTIES.some(function (d) {
      if (!force && s.done[d.id] === day) return false;
      if (!force && d.hour && hour < d.hour) return false;
      if (d.llm && !shiftModelOk()) return false;
      pick = d; return true;
    });
    if (!pick) return Promise.resolve();
    return shiftExecute(pick);
  }
  /* Manual whole-office runs must not be interleaved with the automatic tick. */
  function shiftRunAll(force) {
    if (shiftBusy || shiftBatch) return Promise.resolve({ ran: [], busy: true });
    shiftBatch = true;
    var results = [], chain = Promise.resolve();
    DUTIES.forEach(function (d) {
      chain = chain.then(function () {
        var s = shiftState();
        if (!force && s.done[d.id] === s.day) { results.push({ id: d.id, status: 'already' }); return; }
        if (!force && d.hour && new Date().getHours() < d.hour) { results.push({ id: d.id, status: 'scheduled' }); return; }
        if (d.llm && !shiftModelOk()) { results.push({ id: d.id, status: 'waiting-model' }); return; }
        return shiftExecute(d).then(function (result) {
          results.push(result && result.status === 'done'
            ? { id: d.id, status: 'done' }
            : { id: d.id, status: 'failed', error: result && result.error || 'execution failed' });
        });
      });
    });
    return chain.then(function () { shiftBatch = false; return { ran: results }; }, function (e) { shiftBatch = false; throw e; });
  }
  /* Studies written by the background workflow (office-shift.yml) while the app was closed. */
  var shiftCloudAt = 0;
  function shiftCloudSync() {
    var s = shiftState();
    if (Date.now() - shiftCloudAt < 10 * 60000) return Promise.resolve();
    shiftCloudAt = Date.now();
    if (!Array.isArray(s.seen)) s.seen = [];
    return fetch('../data/office-shift.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      var fresh = ((d && d.items) || []).filter(function (it) { return it && it.id && s.seen.indexOf(it.id) === -1; }).slice(-3);
      fresh.forEach(function (it) {
        s.seen.push(it.id);
        addApproval({ agentId: 'web-research-team', agentName: 'فريق البحث', title: 'دراسة فرصة جاهزة: ' + it.title,
          details: '👥 المشترون: ' + it.buyers + '\n\n📦 الباقة: ' + it.package + '\n\n💲 التسعير: ' + it.price_note + '\n\n⚠️ المخاطر: ' + it.risks + '\n\n🚀 أول خطوة: ' + it.first_step + '\n\n' + it.url,
          risk: 'low', actionType: 'research_report', _skipQuality: true });
        shiftLog('فريق البحث', 'دراسة فرصة جديدة (أُعدّت في الخلفية): ' + it.title);
      });
      return fetch('../data/site-steward.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (sd) {
        var it = sd && sd.items && sd.items[sd.items.length - 1];
        if (it && it.id && s.seen.indexOf('steward-' + it.id) === -1 && (it.findings || []).length) {
          s.seen.push('steward-' + it.id);
          var lines = it.findings.map(function (f) { return '• ' + f.kind + ' (' + f.count + '): ' + (f.examples || []).slice(0, 2).join('، '); }).join('\n');
          var plan = (it.plan || []).map(function (p, i) { return (i + 1) + '. ' + p.title + ' — ' + p.why + ' (' + p.how + ')'; }).join('\n');
          addApproval({ agentId: 'web-research-team', agentName: 'مدير الموقع', title: 'تقرير مدير الموقع: ' + it.pages_with_issues + ' صفحة تحتاج تحسين من ' + it.pages_checked,
            details: lines + (plan ? '\n\nخطة الإصلاح:\n' + plan : ''), risk: 'low', actionType: 'research_report', _skipQuality: true });
          shiftLog('مدير الموقع', 'تقرير فحص جديد: ' + it.pages_with_issues + ' صفحة بها ملاحظات من ' + it.pages_checked);
          fresh.push({ title: 'تقرير مدير الموقع' });
        }
        s.seen = s.seen.slice(-80);
        if (fresh.length) { saveState(); appNotify('📊 جديد من الخلفية', fresh[fresh.length - 1].title, 'study'); try { window.dispatchEvent(new Event('mdm1-office-data')); } catch (e) {} }
      });
    }).catch(function () { /* optional */ });
  }
  function shiftTick() {
    shiftCloudSync();
    var s = shiftState();
    if (!s.enabled || shiftBusy || shiftBatch || state.emergencyMode) return;
    if (typeof isUnlocked === 'function' && !isUnlocked()) return;
    shiftRunOne();
  }

  function shiftAgo(iso) {
    var t = Date.parse(iso); if (!isFinite(t)) return 'غير معروف';
    var m = Math.max(0, Math.round((Date.now() - t) / 60000));
    return m < 60 ? 'قبل ' + m + ' دقيقة' : m < 1440 ? 'قبل ' + Math.round(m / 60) + ' ساعة' : 'قبل ' + Math.round(m / 1440) + ' يوم';
  }
  function shiftCloudStatus() {
    function get(u) { return fetch(u + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); }
    function freshness(data, limitHours) {
      var t = data && Date.parse(data.updated);
      if (!isFinite(t)) return { state: 'missing', label: 'لا توجد نتيجة منشورة' };
      var age = Date.now() - t;
      if (age < -5 * 60000) return { state: 'clock', label: 'تاريخ النتيجة غير صالح' };
      if (age > limitHours * 3600000) return { state: 'stale', label: 'نتيجة قديمة — ' + shiftAgo(data.updated) };
      return { state: 'fresh', label: 'آخر نتيجة ' + shiftAgo(data.updated) };
    }
    var aiQueuePromise = (typeof syncConfigured === 'function' && syncConfigured() && typeof queueAiList === 'function')
      ? queueAiList().catch(function () { return null; })
      : Promise.resolve(null);
    return Promise.all([
      get('../data/office-shift.json'), get('../data/daily-promo.json'),
      get('../data/site-steward.json'), aiQueuePromise
    ]).then(function (r) {
      var st = r[0], pr = r[1], sw = r[2], ai = r[3];
      var sl = sw && sw.items ? sw.items[sw.items.length - 1] : null;
      var n1 = st && Array.isArray(st.items) ? st.items.length : 0;
      var n2 = pr && Array.isArray(pr.items) ? pr.items.length : 0;
      var sf = freshness(st, 12), pf = freshness(pr, 48);
      function row(name, status, txt) {
        var mark = status === 'fresh' ? '✅' : status === 'stale' || status === 'clock' ? '⚠️' : '⏳';
        return '<div class="promo-lead"><span>' + name + '<small>' + esc(txt) + '</small></span><span>' + mark + '</span></div>';
      }
      var queueRows = ai && Array.isArray(ai.tasks) ? ai.tasks : null;
      var qPending = queueRows ? queueRows.filter(function (x) { return x.status === 'pending'; }).length : 0;
      var qRunning = queueRows ? queueRows.filter(function (x) { return x.status === 'running'; }).length : 0;
      var qReview = queueRows ? queueRows.filter(function (x) { return x.status === 'done'; }).length : 0;
      var qFailed = queueRows ? queueRows.filter(function (x) { return x.status === 'failed'; }).length : 0;
      var qLatest = queueRows && queueRows.length ? queueRows[0] : null;
      var qText = queueRows
        ? 'قيد الانتظار ' + qPending + '، قيد التنفيذ ' + qRunning + '، نتائج للمراجعة ' + qReview + '، فاشلة ' + qFailed +
          (qLatest ? '؛ آخر مهمة: ' + String(qLatest.title || qLatest.task_ref || '').slice(0, 70) : '')
        : 'اربط حساب Google وفعّل المزامنة المشفرة لمتابعة طابور المهام السحابية.';
      return row('🔬 دراسات الفرص — مجدولة كل 6 ساعات', sf.state, n1 ? n1 + ' دراسة؛ ' + sf.label : sf.label) +
        row('📝 محتوى الترويج المُجهّز — ليس إثبات نشر', pf.state, n2 ? n2 + ' حزمة؛ ' + pf.label : pf.label) +
        row('🛠️ مدير الموقع — فحص يومي', freshness(sw, 48).state, sl ? sl.pages_checked + ' صفحة فُحصت، ' + sl.pages_with_issues + ' بها ملاحظات؛ ' + freshness(sw, 48).label : 'لم يصدر تقرير بعد') +
        row('🤖 مهام الذكاء الاصطناعي بالخادم', queueRows ? (qFailed ? 'stale' : (qPending || qRunning ? 'fresh' : 'missing')) : 'missing', qText) +
        '<small>تقرير المهام الذكية يُقرأ من الطابور الخاص بحسابك. النتائج المكتملة مسودات للمراجعة وليست إثبات نشر. بقية تواريخ الدراسات والترويج مأخوذة من ملفات منشورة ولا تثبت وحدها نجاح كل خطوة أو وصول منشور للجمهور. راجع <a href="https://github.com/md1god/MDM1.org/actions" target="_blank" rel="noopener">سجل تشغيل GitHub Actions</a>. المحاسبة ومتابعة العملاء المحلية لا تستمر بعد إغلاق التطبيق حتى نقل بياناتها بأمان إلى مهام سحابية.</small>';
    });
  }
  function openShift() {
    var old = document.getElementById('shiftModal'); if (old) old.remove();
    var m = document.createElement('div'); m.id = 'shiftModal'; m.className = 'office-modal';
    document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    (function draw() {
      var s = shiftState(), perm = (typeof Notification !== 'undefined') ? Notification.permission : 'unsupported';
      var gate = (typeof isUnlocked === 'function' && !isUnlocked())
        ? '🔐 الخزنة مقفلة: افتحها من شاشة القفل وستبدأ مهام الموظفين المعلّقة فوراً.'
        : ((typeof apModelReady === 'function' && !apModelReady())
          ? '🔑 مهام الذكاء تنتظر مفتاح نموذج داخل الخزنة (قسم الأدوات ← الاتصال). المهام المحلية — تلخيص الدفتر وتذكير حزمة النشر — تعمل بدون نموذج.'
          : '🟢 جاهز: الخزنة مفتوحة والنموذج متاح للمهام المجدولة.');
      m.innerHTML = '<div class="office-modal-card"><h2>🕘 دوام الموظفين</h2>' +
        '<p>كل موظف يؤدي مهامه اليومية في تخصصه وحده طالما التطبيق مفتوح، دون انتظار طلبك. لا يُرسَل شيء خارج الشركة قبل موافقتك.</p>' +
        '<p><small>' + esc(gate) + '</small></p>' +
        '<div class="ap-actions"><button type="button" class="btn ' + (s.enabled ? 'btn-secondary' : 'btn-primary') + '" id="shToggle">' + (s.enabled ? '⏸ إيقاف الدوام' : '▶️ تشغيل الدوام') + '</button>' +
        '<button type="button" class="btn btn-primary" id="shNow">⚡ نفّذ مهمة الآن</button></div>' +
        '<div class="promo-box"><div class="promo-head"><strong>🔔 إشعارات الجهاز</strong></div><small>' +
        (perm === 'granted' ? 'مفعّلة: ستصلك إشعارات بما أُنجز وبما يحتاج موافقتك.' : perm === 'denied' ? 'محظورة من المتصفح؛ فعّلها من إعدادات الموقع.' : perm === 'unsupported' ? 'غير مدعومة في هذا المتصفح.' : 'غير مفعّلة بعد.') + '</small>' +
        (perm === 'default' ? '<div class="ap-actions"><button type="button" class="btn btn-primary" id="shNotify">🔔 فعّل الإشعارات</button></div>' : '') + '</div>' +
        '<div class="promo-box"><div class="promo-head"><strong>☕ إبقاء الشاشة مضاءة</strong></div><small>' +
        (!wakeSupported() ? 'غير مدعوم في هذا المتصفح (يحتاج Chrome/Edge حديثًا).' : (wakeActive() ? 'مفعّل: الشاشة تبقى مضاءة ما دام التطبيق ظاهرًا.' : 'غير مفعّل. يبقى التطبيق مستيقظًا ما دامت الشاشة مضاءة والصفحة ظاهرة فقط؛ المتصفح نفسه لا يعمل للأبد في الخلفية.')) +
        '</small>' + (wakeSupported() ? '<div class="ap-actions"><button type="button" class="btn ' + (wakeActive() ? 'btn-secondary' : 'btn-primary') + '" id="shWake">' + (wakeActive() ? '⏹ إيقاف إبقاء الشاشة' : '☕ تفعيل إبقاء الشاشة') + '</button></div>' : '') + '</div>' +
        '<div class="promo-box"><div class="promo-head"><strong>📲 إشعارات الخلفية (Web Push)</strong></div><small>' +
        (!pushSupported() ? 'غير مدعومة في هذا المتصفح (على iOS يجب تثبيت التطبيق على الشاشة الرئيسية أولًا).' :
          (state.pushSubscription && state.pushSubscription.endpoint
            ? 'مشترك على هذا الجهاز. الإرسال يتم من workflow «Office Web Push» بعد حفظ الاشتراك كسر في المستودع.'
            : 'غير مشترك. تفعيلها يسمح بوصول إشعارات ولو كان المكتب مغلقًا.')) +
        '</small>' + (pushSupported() ? '<div class="ap-actions">' +
          (state.pushSubscription && state.pushSubscription.endpoint
            ? '<button type="button" class="btn btn-secondary" id="shPushOff">إيقاف</button><button type="button" class="btn btn-secondary" id="shPushExport">⬇️ تصدير الاشتراك</button>'
            : '<button type="button" class="btn btn-primary" id="shPushOn">📲 تفعيل</button>') +
          '</div>' : '') + '</div>' +
        '<div class="promo-box"><div class="promo-head"><strong>☁️ الشغل على الخوادم (يعمل والتطبيق مقفول)</strong></div><div id="shCloud"><small>جارٍ الفحص...</small></div></div>' +
        '<div class="promo-box"><div class="promo-head"><strong>📋 المهام اليومية (' + s.llm + '/' + SHIFT_LLM_CAP + ' طلبات نموذج اليوم)</strong></div>' +
        DUTIES.map(function (d) { var ag = shiftAgent(d.agent); return '<div class="promo-lead"><span>' + esc(ag.avatar || '') + ' ' + esc(ag.name) + '<small>' + esc(d.id) + '</small></span><span>' + (s.done[d.id] === s.day ? '✅' : '⏳') + '</span></div>'; }).join('') + '</div>' +
        '<div class="promo-box"><div class="promo-head"><strong>🧾 آخر ما نفّذوه</strong></div>' +
        (s.log.length ? s.log.slice(0, 10).map(function (l) { return '<div class="promo-lead"><span>' + esc(l.a) + '<small>' + esc(l.m) + '</small></span></div>'; }).join('') : '<small>لم تُنفَّذ مهام بعد. تحتاج مفتاح نموذج مفعّلاً لمهام الذكاء.</small>') + '</div>' +
        '<div class="ap-actions"><button type="button" class="btn btn-primary" id="shClose">إغلاق</button></div></div>';
      m.querySelector('#shClose').onclick = function () { m.remove(); };
      m.querySelector('#shToggle').onclick = function () { s.enabled = !s.enabled; saveNow(); draw(); };
      m.querySelector('#shNow').onclick = function () { if (!shiftBusy) shiftRunOne().then(draw); };
      shiftCloudStatus().then(function (rows) { var el = m.querySelector('#shCloud'); if (el) el.innerHTML = rows; });
      var nb = m.querySelector('#shNotify'); if (nb) nb.onclick = function () { askNotifyPermission().then(draw); };
      var wb = m.querySelector('#shWake'); if (wb) wb.onclick = function () { toggleWake().then(draw); };
      var pOn = m.querySelector('#shPushOn'); if (pOn) pOn.onclick = function () { enableWebPush().then(function () { draw(); }).catch(function (e) { if (typeof showToast === 'function') showToast('تعذر تفعيل إشعارات الخلفية: ' + (e.message || e), 'warn'); }); };
      var pOff = m.querySelector('#shPushOff'); if (pOff) pOff.onclick = function () { disableWebPush().then(function () { draw(); }); };
      var pExp = m.querySelector('#shPushExport'); if (pExp) pExp.onclick = function () { if (!exportPushSubscription() && typeof showToast === 'function') showToast('لا يوجد اشتراك للتصدير', 'warn'); };
    })();
  }
  function shiftInit() {
    var b = document.getElementById('shiftBtn'); if (b) b.onclick = openShift;
    window.setInterval(shiftTick, 20000);
    window.setTimeout(shiftTick, 8000);
  }

  /* ── screen wake lock (opt-in) ─────────────────────────────────────────────
     Keeps the screen on only while the Office is visible and the owner turned
     it on. A mobile browser still freezes a backgrounded tab: no web page can
     run forever, so always-on work belongs to the server workers. ────────── */
  var wakeSentinel = null;
  function wakeSupported() {
    return typeof navigator !== 'undefined' && Boolean(navigator.wakeLock) && typeof navigator.wakeLock.request === 'function';
  }
  function wakeActive() { return Boolean(wakeSentinel && !wakeSentinel.released); }
  function releaseWake() {
    if (!wakeSentinel) return Promise.resolve();
    var s = wakeSentinel; wakeSentinel = null;
    return Promise.resolve(s.release()).catch(function () {});
  }
  function acquireWake() {
    if (!wakeSupported()) return Promise.reject(new Error('المتصفح لا يدعم إبقاء الشاشة مضاءة'));
    return navigator.wakeLock.request('screen').then(function (sentinel) {
      wakeSentinel = sentinel;
      if (sentinel && typeof sentinel.addEventListener === 'function') {
        sentinel.addEventListener('release', function () { if (wakeSentinel === sentinel) wakeSentinel = null; });
      }
      return sentinel;
    });
  }
  function toggleWake() {
    if (wakeActive()) { settings.keepAwake = false; saveSettings(); return releaseWake(); }
    return acquireWake().then(function () { settings.keepAwake = true; saveSettings(); })
      .catch(function (e) { if (typeof showToast === 'function') showToast('تعذر إبقاء الشاشة مضاءة: ' + (e.message || e), 'warn'); });
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && settings.keepAwake && !wakeActive()) acquireWake().catch(function () {});
    });
  }

  /* ── real Web Push (opt-in) ────────────────────────────────────────────────
     Subscribes this device through the Office service worker. The subscription
     is kept locally and exported as JSON; the sender is the scheduled
     "Office Web Push" workflow, which reads it from a repository secret. No
     backend is invented: without a stored subscription nothing is delivered. */
  var pushConfigCache = null;
  function pushSupported() {
    return typeof navigator !== 'undefined' && 'serviceWorker' in navigator &&
      typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window;
  }
  function b64ToBytes(s) {
    var pad = '='.repeat((4 - String(s).length % 4) % 4);
    var raw = atob((String(s) + pad).replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function loadPushConfig() {
    if (pushConfigCache) return Promise.resolve(pushConfigCache);
    return nativeFetch('/data/push-config.json', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (cfg) {
      if (!cfg || !cfg.publicKey) throw new Error('مفتاح الإشعارات غير منشور');
      pushConfigCache = cfg;
      return cfg;
    });
  }
  function pushSubscriptionJson(sub) {
    var j = (sub && typeof sub.toJSON === 'function') ? sub.toJSON() : { endpoint: sub && sub.endpoint };
    return { endpoint: String(j.endpoint || ''), keys: { p256dh: String((j.keys || {}).p256dh || ''), auth: String((j.keys || {}).auth || '') } };
  }
  function enableWebPush() {
    if (!pushSupported()) return Promise.reject(new Error('الإشعارات الخلفية غير مدعومة في هذا المتصفح'));
    return Notification.requestPermission().then(function (perm) {
      if (perm !== 'granted') throw new Error('لم يُمنح إذن الإشعارات');
      return Promise.all([navigator.serviceWorker.ready, loadPushConfig()]);
    }).then(function (r) {
      var reg = r[0], cfg = r[1];
      return reg.pushManager.getSubscription().then(function (existing) {
        if (existing) return existing;
        return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(cfg.publicKey) });
      });
    }).then(function (sub) {
      state.pushSubscription = pushSubscriptionJson(sub);
      saveState();
      return state.pushSubscription;
    });
  }
  function disableWebPush() {
    if (!pushSupported()) return Promise.resolve(false);
    return navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); })
      .then(function (sub) { return sub ? sub.unsubscribe() : true; })
      .then(function () { state.pushSubscription = null; saveState(); return true; });
  }
  function exportPushSubscription() {
    var sub = state.pushSubscription;
    if (!sub || !sub.endpoint) return false;
    var blob = new Blob([JSON.stringify(sub)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = 'office-push-subscription.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    return true;
  }
