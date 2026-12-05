/* المفسّر — dynamic research team. No fixed count; add/remove/customize.
   Manager splits tasks, dispatches, collects, compares, sends to INDEPENDENT reviewer. */
(function (root, factory) {
  'use strict';
  var util = root.MufassirUtil || (typeof require === 'function' ? require('./util.js') : null);
  var Research = root.MufassirResearch || (typeof require === 'function' ? require('./research.js') : null);
  var Agents = root.MufassirAgents || (typeof require === 'function' ? require('./agents.js') : null);
  var api = factory(util, Research, Agents);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirTeam = api;
}(typeof self !== 'undefined' ? self : this, function (util, Research, Agents) {
  'use strict';
  util = util || {};

  /* Suggested roles — NOT a fixed list. */
  var SUGGESTED_ROLES = [
    { key: 'manager', name: 'مدير البحث العلمي', nameEn: 'Research Manager', specialty: 'تخطيط وتوزيع وتجميع ومقارنة', icon: '🧭' },
    { key: 'quran-text', name: 'باحث في النص القرآني', nameEn: 'Quranic Text Researcher', specialty: 'النص القرآني الأصلي والرسم والضبط', icon: '📖' },
    { key: 'tafsir', name: 'باحث في كتب التفسير', nameEn: 'Tafsir Researcher', specialty: 'كتب التفسير والتأويل', icon: '📚' },
    { key: 'arabic-language', name: 'متخصص في اللغة العربية', nameEn: 'Arabic Language Specialist', specialty: 'المعاجم واللغة', icon: '🔤' },
    { key: 'nahw-sarf', name: 'متخصص في النحو والصرف', nameEn: 'Grammar & Morphology', specialty: 'النحو والصرف', icon: '🧩' },
    { key: 'balagha', name: 'باحث في البلاغة', nameEn: 'Rhetoric Researcher', specialty: 'المعاني والبيان والبديع', icon: '🎨' },
    { key: 'quran-topics', name: 'باحث في الموضوعات القرآنية', nameEn: 'Quranic Themes', specialty: 'الموضوعات القرآنية', icon: '🗂️' },
    { key: 'hadith', name: 'متخصص في الحديث وعلومه', nameEn: 'Hadith Specialist', specialty: 'الحديث والتخريج والرجال', icon: '🕌', tools: ['dorar_hadith_search', 'sunnah_reference_lookup', 'source_independence_audit', 'citation.verify'], allowedTasks: ['hadith_search', 'hadith_metadata_review', 'variant_comparison', 'source_independence_review'], accessibleSources: ['project-kb'] },
    { key: 'web-researcher', name: 'باحث ويب ومصادر رقمية', nameEn: 'Web Researcher', specialty: 'البحث الشبكي وجمع المصادر الأولية والتحقق من الروابط والتواريخ', icon: '🌐', tools: ['tavily_search', 'source_independence_audit', 'citation.verify'], allowedTasks: ['web_search', 'primary_source_capture', 'source_independence_review'], accessibleSources: ['project-kb'] },
    { key: 'hadith-researcher', name: 'باحث تخريج حديثي مستقل', nameEn: 'Hadith Evidence Researcher', specialty: 'البحث في دواوين السنة والتخريج والرواة والأحكام مع حفظ اختلاف الطرق', icon: '📜', tools: ['dorar_hadith_search', 'sunnah_reference_lookup', 'source_independence_audit', 'citation.verify'], allowedTasks: ['hadith_search', 'takhrij', 'narrator_and_grade_comparison', 'wording_variants_review', 'source_independence_review'], accessibleSources: ['project-kb'] },
    { key: 'model-history', name: 'باحث ذاكرة النماذج', nameEn: 'Model Research Memory Analyst', specialty: 'مراجعة فرضيات النماذج السابقة ومقارنتها دون اعتبارها أدلة', icon: '🧠', tools: ['research_memory_retrieve', 'hypothesis_deduplicate', 'contradiction_track'], allowedTasks: ['memory_review', 'hypothesis_deduplication', 'contradiction_tracking', 'next_test_proposal'], accessibleSources: ['project-kb'] },
    { key: 'inference-auditor', name: 'مدقق الاستنباط والبرهان', nameEn: 'Inference and Proof Auditor', specialty: 'فحص المقدمات وسلاسل الاستدلال ومواطن القفز والتخمين', icon: '⚖️', tools: ['inference_audit', 'formal_scheme_check', 'citation.verify'], allowedTasks: ['premise_audit', 'inference_rule_check', 'counterexample_search', 'falsification_test'], accessibleSources: ['project-kb'] },
    { key: 'history', name: 'باحث في التاريخ والسياقات', nameEn: 'History & Context', specialty: 'التاريخ وأسباب النزول', icon: '🏛️' },
    { key: 'statistics', name: 'محلل إحصائي', nameEn: 'Statistical Analyst', specialty: 'الإحصاء والتحليل الكمي', icon: '📊' },
    { key: 'librarian', name: 'أمين مكتبة ومصادر', nameEn: 'Librarian & Sources', specialty: 'المصادر والفهرسة', icon: '📑' },
    { key: 'citation-checker', name: 'مدقق للمراجع والنقول', nameEn: 'Citation & Quote Checker', specialty: 'التحقق من الاستشهادات', icon: '🔎' },
    { key: 'reviewer', name: 'مراجع علمي مستقل', nameEn: 'Independent Reviewer', specialty: 'المراجعة النقدية المستقلة', icon: '✅', independent: true },
    { key: 'coordinator', name: 'منسق للمشاريع البحثية', nameEn: 'Research Coordinator', specialty: 'التنسيق والمتابعة', icon: '🗓️' }
  ];

  function makeAgent(input) {
    input = input || {};
    return {
      id: input.id || ('agent-' + (util.uuid ? util.uuid() : Date.now())),
      projectId: input.projectId || null,
      name: input.name || 'باحث', nameEn: input.nameEn || '',
      specialty: input.specialty || '', skills: Array.isArray(input.skills) ? input.skills : [],
      allowedTasks: Array.isArray(input.allowedTasks) ? input.allowedTasks : ['research', 'analyze', 'cite'],
      accessibleSources: Array.isArray(input.accessibleSources) ? input.accessibleSources : ['project-kb'],   // which sources
      tools: Array.isArray(input.tools) ? input.tools : ['kb.search', 'citation.verify'],                     // available tools
      permissions: Object.assign({ read: true, write: false, externalSend: false, externalPublish: false, delete: false }, input.permissions || {}),
      outputFormat: input.outputFormat || 'markdown-cited', handoff: input.handoff || 'manager',               // handoff mechanism
      model: input.model || null, provider: input.provider || null, independent: !!input.independent, roleKey: input.roleKey || null, enabled: input.enabled !== false,
      instructions: input.instructions || (typeof Agents !== 'undefined' && Agents ? Agents.roleInstructions(input.roleKey, input.name) : ''),
      status: 'idle', executionLog: [], maxRetries: input.maxRetries != null ? input.maxRetries : 1,
      created: util.now()
    };
  }

  function seedTeam(projectId) {
    // Expanded specialist starter team — still dynamic; users can add/remove roles.
    var keys = ['manager', 'quran-text', 'tafsir', 'arabic-language', 'nahw-sarf', 'balagha', 'quran-topics', 'hadith', 'hadith-researcher', 'web-researcher', 'model-history', 'inference-auditor', 'history', 'statistics', 'librarian', 'citation-checker', 'reviewer'];
    return SUGGESTED_ROLES.filter(function (r) { return keys.indexOf(r.key) !== -1; }).map(function (r) {
      return makeAgent(Object.assign({}, r, { projectId: projectId, roleKey: r.key, independent: !!r.independent, name: r.name, nameEn: r.nameEn, specialty: r.specialty }));
    });
  }

  var LEGACY_STARTER_KEYS = ['manager', 'quran-text', 'tafsir', 'nahw-sarf', 'hadith', 'librarian', 'citation-checker', 'reviewer'];
  var STARTER_KEYS = ['manager', 'quran-text', 'tafsir', 'arabic-language', 'nahw-sarf', 'balagha', 'quran-topics', 'hadith', 'hadith-researcher', 'web-researcher', 'model-history', 'inference-auditor', 'history', 'statistics', 'librarian', 'citation-checker', 'reviewer'];
  var PREVIOUS_STARTER_KEYS = ['manager', 'quran-text', 'tafsir', 'arabic-language', 'nahw-sarf', 'balagha', 'quran-topics', 'hadith', 'history', 'statistics', 'librarian', 'citation-checker', 'reviewer'];
  function isUntouchedStarter(team, keys) {
    if (team.length !== keys.length) return false;
    return keys.every(function (key) {
      var agent = team.filter(function (a) { return a.roleKey === key; })[0];
      var role = SUGGESTED_ROLES.filter(function (r) { return r.key === key; })[0];
      return !!agent && !!role && agent.name === role.name && agent.specialty === role.specialty && !!agent.independent === !!role.independent;
    });
  }
  function isUntouchedLegacyStarter(team) {
    return isUntouchedStarter(team, LEGACY_STARTER_KEYS);
  }

  function Team(store, tasks) { this.store = store; this.tasks = tasks; }
  Team.prototype.list = function (projectId) { return this.store.byProject('team', projectId); };
  Team.prototype.add = function (projectId, input) { var a = makeAgent(Object.assign({}, input, { projectId: projectId })); var self = this; return this.store.put('team', a).then(function () { return a; }); };
  Team.prototype.remove = function (id) { return this.store.del('team', id); };
  Team.prototype.update = function (id, patch) { var self = this; return this.store.get('team', id).then(function (a) { if (!a) throw new Error('الباحث غير موجود'); return self.store.put('team', Object.assign({}, a, patch, { id: a.id })); }); };
  Team.prototype.ensureSeed = async function (projectId) {
    var existing = await this.list(projectId);
    if (!existing.length) { var seed = seedTeam(projectId); for (var i = 0; i < seed.length; i++) await this.store.put('team', seed[i]); return seed; }
    if (!isUntouchedLegacyStarter(existing) && !isUntouchedStarter(existing, PREVIOUS_STARTER_KEYS)) return existing;
    var present = {}; existing.forEach(function (a) { present[a.roleKey] = true; });
    var additions = SUGGESTED_ROLES.filter(function (r) { return STARTER_KEYS.indexOf(r.key) !== -1 && !present[r.key]; });
    for (var j = 0; j < additions.length; j++) {
      var role = additions[j];
      await this.store.put('team', makeAgent(Object.assign({}, role, { projectId: projectId, roleKey: role.key, independent: !!role.independent, name: role.name, nameEn: role.nameEn, specialty: role.specialty })));
    }
    return this.list(projectId);
  };

  /* REAL manager orchestration (Phase 5):
     1 analyze -> 2 split -> 3 pick specialties -> 4 dispatch -> 5 EACH agent executes its task (own instructions+model+sources+tools)
     -> 6 save per-agent evidence+output -> 7 manager collects -> 8 conflicts+gaps -> 9 INDEPENDENT reviewer -> 10 approve or reject with reasons. */
  Team.prototype.runResearch = async function (projectId, question, ctx) {
    ctx = ctx || {}; var kb = ctx.kb; var team = await this.ensureSeed(projectId); var self = this;
    var manager = team.filter(function (a) { return a.roleKey === 'manager'; })[0] || team[0];
    var reviewer = team.filter(function (a) { return a.independent; })[0] || makeAgent({ projectId: projectId, name: 'مراجع علمي مستقل', roleKey: 'reviewer', independent: true });
    var projectProvider = ctx.projectProvider || ctx.defaultProvider || null;
    var baseCtx = { kb: kb, projectId: projectId, mode: ctx.mode || 'hybrid', k: ctx.k || 6, generate: ctx.agentGenerate || null, projectProvider: projectProvider, defaultProvider: ctx.defaultProvider || projectProvider, defaultModel: ctx.defaultModel || null, maxTokens: ctx.maxTokens, quranReferences: ctx.quranReferences || [], memoryContext: ctx.memoryContext || [], specialistResearch: ctx.specialistResearch || null };

    // 1-3) manager analyzes + splits + picks specialties
    var subQuestions = Research.decompose(question);
    var neededRoles = Array.from(new Set(subQuestions.map(function (q) { return pickAgent(team, q).roleKey; })));
    var managerTask = await this.tasks.create({ projectId: projectId, agent: manager.name, title: 'تنسيق: ' + question, inputs: { question: question, neededRoles: neededRoles } });

    // build subtasks assigned to appropriate agents
    var subtasks = [];
    for (var i = 0; i < subQuestions.length; i++) { var ag = pickAgent(team, subQuestions[i]); var task = await this.tasks.create({ projectId: projectId, agent: ag.name, title: subQuestions[i], inputs: { question: subQuestions[i], roleKey: ag.roleKey } }); subtasks.push({ task: task, agent: ag }); }

    // Explicit specialist passes selected by the user; model-history and inference audit are added when applicable.
    var extraRoles = (ctx.specialistRoles || []).slice();
    if (ctx.memoryContext && ctx.memoryContext.length && extraRoles.indexOf('model-history') < 0) extraRoles.push('model-history');
    if (ctx.includeInferenceAudit !== false && extraRoles.indexOf('inference-auditor') < 0) extraRoles.push('inference-auditor');
    extraRoles.forEach(function(roleKey){
      if (subtasks.some(function(x){return x.agent.roleKey===roleKey;})) return;
      var agent=team.filter(function(a){return a.roleKey===roleKey&&a.enabled!==false;})[0];
      if(!agent)return;
      var title=roleKey==='web-researcher'?'بحث ويب مستقل وجمع المصادر الأولية: '+question:
        roleKey==='hadith-researcher'?'بحث حديثي وتخريج مستقل: '+question:
        roleKey==='model-history'?'مراجعة ذاكرة ونتائج النماذج السابقة: '+question:
        'تدقيق الاستنباط والمقدمات وقابلية الإثبات: '+question;
      subtasks.push({task:null,agent:agent,title:title});
    });

    // 4-6) dispatch + execute EACH agent; per-agent execution log; retry on failure; per-agent model
    var findings = [];
    for (var s = 0; s < subtasks.length; s++) {
      var st = subtasks[s].task;
      if (!st) { st = await this.tasks.create({ projectId: projectId, agent: subtasks[s].agent.name, title: subtasks[s].title, inputs: { question: subtasks[s].title, roleKey: subtasks[s].agent.roleKey } }); subtasks[s].task = st; }
      var agent = subtasks[s].agent;
      var r = await this.tasks.run(st.id, async function () { var out = await Agents.executeAgent(agent, { id: st.id, projectId: projectId, question: st.title, title: st.title }, baseCtx); recordExecution(self, agent, st, out); if (out.status === 'failed') throw new Error(out.error || 'agent failed'); return out; }, { maxRetries: agent.maxRetries != null ? agent.maxRetries : 1, onRetry: function () {} });
      if (r.status === 'succeeded' || r.status === 'not_executed') findings.push(r.finalResult || r.outputs);                                  // NOT fabricated
      else findings.push({ agent: agent.name, roleKey: agent.roleKey, task: { id: st.id, question: st.title }, evidence: [], analysis: null, aiExecuted: false, error: r.error, status: 'failed' });
    }

    // 7-8) manager collects + compares + conflicts + gaps
    var evidence = dedupe(findings.reduce(function (a, b) { return a.concat(b && b.evidence ? b.evidence : []); }, []));
    var corpus = await kb.listChunks(projectId); var byId = {}; corpus.forEach(function (c) { byId[c.id] = c; });
    (ctx.externalEvidence || []).forEach(function (c) { if (c && c.chunkId) byId[c.chunkId] = c; });
    var draft = await Research.research(kb, projectId, question, { k: ctx.k || 10, mode: 'hybrid', maxRetries: 1, generate: ctx.researchGenerate || ctx.generate || null, quranReferences: ctx.quranReferences || [], externalEvidence: ctx.externalEvidence || [] });
    // merge agent findings as model analysis (kept separate from original text)
    var agentAnalyses = findings.filter(function (f) { return f.aiExecuted && f.analysis; }).map(function (f) { return { agent: f.agent, analysis: f.analysis, provider: f.provider, model: f.model }; });
    draft.agentFindings = findings; draft.agentAnalyses = agentAnalyses;
    draft.conflicts = (draft.conflicts || []).concat(detectConflicts(findings)); draft.missing = (draft.missing || []).concat(detectGaps(findings));
    var anyAi = findings.some(function (f) { return f.aiExecuted; }); draft.aiExecuted = anyAi; draft.generatedBy = anyAi ? 'agents+offline' : 'offline-extractive';

    // 9-10) Independent maker-checker: the reviewer must use a distinct model identity.
    var reviewerCfg = Agents.resolveModel(reviewer, baseCtx);
    var writerModels = findings.filter(function (f) { return f.aiExecuted && f.model; }).map(function (f) { return String(f.model); });
    var reviewerModel = reviewerCfg && reviewerCfg.model ? String(reviewerCfg.model) : '';
    var reviewerDistinct = !!reviewerModel && writerModels.indexOf(reviewerModel) === -1;
    var reviewTask = await this.tasks.create({ projectId: projectId, agent: reviewer.name, title: 'مراجعة مستقلة', inputs: { draftId: draft.id, independent: true, reviewerModel: reviewerModel || null }, maxRetries: 0 });
    var reviewOut = await this.tasks.run(reviewTask.id, async function () {
      var rev = Research.criticalReview(draft, byId);
      if (!reviewer.enabled || !reviewerCfg || !reviewerDistinct || !ctx.generate || !Agents.externalAllowed(reviewerCfg)) {
        var reason = !reviewerCfg ? 'لم يُضبط نموذج للمراجع' : (!reviewerDistinct ? 'يجب ضبط نموذج مراجع مختلف عن نماذج الباحثين' : (!ctx.generate ? 'مولّد النموذج غير متاح' : 'موافقة الإرسال الخارجي غير متاحة'));
        draft.review = Object.assign({}, rev, { aiReview: { status: 'not_executed', reason: reason } });
        draft.machineReviewPassed = false; draft.approved = false; draft.verified = false;
        draft.approval = { approved: false, status: 'not_executed', reasons: (rev.issues || []).slice(0, 10), note: reason + '. لا يُعتمد التقرير.' };
        return { status: 'not_executed', reason: reason, note: 'لم تُنفذ مراجعة ذكية مستقلة.' };
      }

      var reviewerAi = null; var reviewerAiExecuted = false; var reviewerDecision = null; var reviewerError = null;
      try {
        var ro = await ctx.generate(reviewerCfg, {
          system: reviewer.instructions || Agents.roleInstructions('reviewer', reviewer.name),
          prompt: 'أنت مراجع مستقل. لا تعِد صياغة البحث. افحص كل ادعاء مقابل أدلته، ابحث عن قفزات الاستدلال والتعارضات. أخرج JSON فقط بالشكل: {"decision":"approve" أو "reject","issues":[{"claim":"...","reason":"..."}],"summary":"..."}. لا توافق إذا كان هناك ادعاء غير مسنود أو اقتباس غير مطابق أو خلط بين القرآن والتفسير والفرضية. لا تعتبر غياب الاعتراض دليلاً على الصحة.\n\nملف المراجعة: ' + JSON.stringify({ question: draft.question, claims: (draft.claims || []).slice(0, 20), missing: draft.missing, conflicts: draft.conflicts, deterministicChecks: rev }).slice(0, 10000),
          maxTokens: 1200
        });
        reviewerAi = ro && ro.text || null;
        reviewerAiExecuted = !!reviewerAi;
        if (reviewerAiExecuted) reviewerDecision = parseReviewerDecision(reviewerAi);
      } catch (e) { reviewerError = e && e.message || String(e); }

      var machinePassed = !!(rev.passed && reviewerAiExecuted && reviewerDecision && reviewerDecision.decision === 'approve' && !(reviewerDecision.issues || []).length);
      draft.review = Object.assign({}, rev, {
        aiReview: { status: reviewerAiExecuted ? (reviewerDecision ? 'completed' : 'invalid-output') : 'failed', raw: reviewerAi, decision: reviewerDecision, error: reviewerError },
        reviewerModel: roModel(reviewerCfg, reviewerAiExecuted)
      });
      draft.reviewerAi = reviewerAi; draft.reviewerAiExecuted = reviewerAiExecuted;
      draft.machineReviewPassed = machinePassed;
      // Human approval remains mandatory before public use, even after automated checks.
      draft.approved = false; draft.verified = false;
      draft.approval = {
        approved: false, status: machinePassed ? 'needs_approval' : 'rejected_or_incomplete',
        reasons: (rev.issues || []).slice(0, 10).concat(reviewerDecision && reviewerDecision.issues || []),
        note: machinePassed ? 'اجتازت المراجعة الآلية؛ تنتظر اعتماد المستخدم أو مختص علمي.' : 'لم تجتز المراجعة المستقلة أو لم تُنتج قراراً صالحاً.'
      };
      return machinePassed
        ? { status: 'needs_approval', note: 'اجتازت المراجعة الآلية وتنتظر الاعتماد البشري.' }
        : { status: 'not_executed', reason: reviewerError || 'review-rejected-or-invalid', note: 'لم تجتز المراجعة المستقلة.' };
    });

    await this.tasks.run(managerTask.id, async function () { return { compared: evidence.length, draftId: draft.id, findings: findings.length, aiExecuted: anyAi, reviewed: true, reviewer: reviewer.name, approved: draft.approved }; });

    return { draft: draft, findings: findings, subtasks: subtasks.map(function (x) { return x.task; }), reviewTaskId: reviewTask.id, managerTaskId: managerTask.id, reviewer: reviewer.name, teamSize: team.length, neededRoles: neededRoles, aiExecuted: anyAi, approved: draft.approved };
  };

  function parseReviewerDecision(raw) {
    var text = String(raw || '').trim().replace(/^\x60{3}(?:json)?\s*/i, '').replace(/\s*\x60{3}$/i, '');
    try {
      var parsed = JSON.parse(text);
      if (!parsed || ['approve', 'reject'].indexOf(parsed.decision) === -1 || !Array.isArray(parsed.issues)) return null;
      return { decision: parsed.decision, issues: parsed.issues, summary: String(parsed.summary || '') };
    } catch (e) { return null; }
  }
  function roModel(cfg, executed) { return executed && cfg ? { provider: cfg.type || cfg.id || null, model: cfg.model || null } : null; }

  function recordExecution(team, agent, task, out) { try { var entry = { t: util.now(), taskId: task.id, question: task.title, aiExecuted: out.aiExecuted, provider: out.provider, model: out.model, error: out.error, status: out.status, evidenceCount: (out.evidence || []).length }; agent.executionLog = (agent.executionLog || []).concat([entry]).slice(-50); agent.status = out.status; team.store.put('team', agent); } catch (e) {} }
  function detectConflicts(findings) { return findings.filter(function (f) { return /(خلاف|اختلف|يختلف|مخالف|لا |غير|ضد)/.test((f.analysis || '') + ' ' + (f.offline && f.offline.note ? f.offline.note : '')); }).map(function (f) { return { agent: f.agent, note: 'علامة اختلاف محتملة من ' + f.agent }; }); }
  function detectGaps(findings) { var gaps = []; findings.forEach(function (f) { if (!f.evidence || !f.evidence.length) gaps.push(f.task && f.task.question ? f.task.question : (f.agent || 'مسألة')); if (f.error) gaps.push('فشل وكيل ' + f.agent + ': ' + f.error); }); return gaps; }
  function pickAgent(team, text) {
    var t = String(text || '').toLowerCase();
    function find(key) { return team.filter(function (a) { return a.roleKey === key; })[0]; }
    if (/(حديث|راوي|إسناد|تخريج)/.test(t)) return find('hadith-researcher') || find('hadith') || team[0];
    if (/(ويب|الإنترنت|الانترنت|مصادر حديثة|بحث شبكي|مواقع|web search)/i.test(t)) return find('web-researcher') || team[0];
    if (/(استنباط|برهان|دليل قطعي|استدلال|مقدمات|نقض التخمين)/.test(t)) return find('inference-auditor') || team[0];
    if (/(النماذج السابقة|ذاكرة النماذج|ما قالته النماذج|نتائج النماذج)/.test(t)) return find('model-history') || team[0];
    if (/(إحصاء|احصاء|إحصائي|احصائي|عدد|نسبة|تكرار|كم|statistics|count)/.test(t)) return find('statistics') || team[0];
    if (/(بلاغة|بيان|بديع|استعارة|كناية|مجاز)/.test(t)) return find('balagha') || team[0];
    if (/(موضوع|محور|مقصد|موضوعات)/.test(t)) return find('quran-topics') || team[0];
    if (/(تاريخ|سياق|نزول|سبب النزول|أسباب النزول)/.test(t)) return find('history') || team[0];
    if (/(نحو|صرف|إعراب|اعراب)/.test(t)) return find('nahw-sarf') || team[0];
    if (/(لغة|معجم|اشتقاق|مرادف|مضاد|معنى|لفظ)/.test(t)) return find('arabic-language') || team[0];
    if (/(تفسير|تأويل)/.test(t)) return find('tafsir') || team[0];
    if (/(مصدر|اقتباس|مرجع)/.test(t)) return find('librarian') || team[0];
    if (/(مخالف|رأي|فرضية|اختلاف)/.test(t)) return find('reviewer') || team[0];
    return find('quran-text') || team[0];
  }
  function dedupe(list) { var seen = {}; return list.filter(function (e) { if (!e) return false; var k = e.chunkId || JSON.stringify(e); if (seen[k]) return false; seen[k] = 1; return true; }); }

  return { Team: Team, SUGGESTED_ROLES: SUGGESTED_ROLES, makeAgent: makeAgent, seedTeam: seedTeam };
}));
