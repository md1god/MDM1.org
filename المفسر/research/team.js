/* المفسّر — dynamic research team. No fixed count; add/remove/customize.
   Manager splits tasks, dispatches, collects, compares, sends to INDEPENDENT reviewer. */
(function (root, factory) {
  'use strict';
  var util = root.MufassirUtil || (typeof require === 'function' ? require('./util.js') : null);
  var Research = root.MufassirResearch || (typeof require === 'function' ? require('./research.js') : null);
  var api = factory(util, Research);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirTeam = api;
}(typeof self !== 'undefined' ? self : this, function (util, Research) {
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
    { key: 'hadith', name: 'متخصص في الحديث وعلومه', nameEn: 'Hadith Specialist', specialty: 'الحديث والتخريج والرجال', icon: '🕌' },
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
      model: input.model || null, provider: input.provider || null, independent: !!input.independent, roleKey: input.roleKey || null,
      created: util.now()
    };
  }

  function seedTeam(projectId) {
    // a sensible minimal starting team — NOT a fixed number; user can add/remove
    var keys = ['manager', 'quran-text', 'tafsir', 'nahw-sarf', 'hadith', 'librarian', 'citation-checker', 'reviewer'];
    return SUGGESTED_ROLES.filter(function (r) { return keys.indexOf(r.key) !== -1; }).map(function (r) {
      return makeAgent(Object.assign({}, r, { projectId: projectId, roleKey: r.key, independent: !!r.independent, name: r.name, nameEn: r.nameEn, specialty: r.specialty }));
    });
  }

  function Team(store, tasks) { this.store = store; this.tasks = tasks; }
  Team.prototype.list = function (projectId) { return this.store.byProject('team', projectId); };
  Team.prototype.add = function (projectId, input) { var a = makeAgent(Object.assign({}, input, { projectId: projectId })); var self = this; return this.store.put('team', a).then(function () { return a; }); };
  Team.prototype.remove = function (id) { return this.store.del('team', id); };
  Team.prototype.update = function (id, patch) { var self = this; return this.store.get('team', id).then(function (a) { if (!a) throw new Error('الباحث غير موجود'); return self.store.put('team', Object.assign({}, a, patch, { id: a.id })); }); };
  Team.prototype.ensureSeed = async function (projectId) { var existing = await this.list(projectId); if (existing.length) return existing; var seed = seedTeam(projectId); for (var i = 0; i < seed.length; i++) await this.store.put('team', seed[i]); return seed; };

  /* Manager orchestration: split -> dispatch -> collect -> compare -> independent review. */
  Team.prototype.runResearch = async function (projectId, question, ctx) {
    ctx = ctx || {}; var kb = ctx.kb; var team = await this.ensureSeed(projectId);
    var manager = team.filter(function (a) { return a.roleKey === 'manager'; })[0] || team[0];
    var reviewer = team.filter(function (a) { return a.independent; })[0] || makeAgent({ projectId: projectId, name: 'مراجع علمي مستقل', roleKey: 'reviewer', independent: true });

    // 1) manager splits task into subtasks
    var subQuestions = Research.decompose(question);
    var subtasks = [];
    for (var i = 0; i < subQuestions.length; i++) {
      var t = await this.tasks.create({ projectId: projectId, agent: pickAgent(team, subQuestions[i]).name, title: subQuestions[i], inputs: { question: subQuestions[i] } });
      subtasks.push(t);
    }
    // manager task record
    var managerTask = await this.tasks.create({ projectId: projectId, agent: manager.name, title: 'تنسيق: ' + question, inputs: { question: question, subtasks: subtasks.map(function (t) { return t.id; }) } });

    // 2) dispatch researchers (retrieval), collect results
    var findings = [];
    for (var s = 0; s < subtasks.length; s++) {
      var st = subtasks[s]; var agent = pickAgent(team, st.title);
      var r = await this.tasks.run(st.id, async function () {
        var hits = await kb.search(projectId, st.title, { mode: 'hybrid', k: ctx.k || 6 });
        return { agent: agent.name, question: st.title, evidence: hits };
      });
      if (r.status === 'succeeded') findings.push(r.finalResult || r.outputs);
    }

    // 3) manager collects + compares, builds draft
    var evidence = dedupe(findings.reduce(function (a, b) { return a.concat(b && b.evidence ? b.evidence : []); }, []));
    var draft = await Research.research(kb, projectId, question, { k: ctx.k || 10, mode: 'hybrid', maxRetries: 1, generate: ctx.generate });

    // 4) independent review (not the same agent); verified only after checks
    var reviewTask = await this.tasks.create({ projectId: projectId, agent: reviewer.name, title: 'مراجعة مستقلة', inputs: { draftId: draft.id }, maxRetries: 1 });
    var corpus = await kb.listChunks(projectId); var byId = {}; corpus.forEach(function (c) { byId[c.id] = c; });
    await this.tasks.run(reviewTask.id, async function () { var rev = Research.criticalReview(draft, byId); draft.review = rev; draft.verified = rev.verified; return rev; });

    await this.tasks.run(managerTask.id, async function () { return { compared: evidence.length, draftId: draft.id, reviewed: true, reviewer: reviewer.name }; });

    return { draft: draft, findings: findings, subtasks: subtasks, reviewTaskId: reviewTask.id, managerTaskId: managerTask.id, reviewer: reviewer.name, teamSize: team.length };
  };

  function pickAgent(team, text) {
    var t = String(text || '').toLowerCase();
    function find(key) { return team.filter(function (a) { return a.roleKey === key; })[0]; }
    if (/(حديث|راوي|إسناد)/.test(t)) return find('hadith') || team[0];
    if (/(نحو|صرف|لغة|معنى|لفظ)/.test(t)) return find('nahw-sarf') || find('arabic-language') || team[0];
    if (/(تفسير|تأويل)/.test(t)) return find('tafsir') || team[0];
    if (/(مصدر|اقتباس|مرجع)/.test(t)) return find('librarian') || team[0];
    if (/(مخالف|رأي|فرضية|اختلاف)/.test(t)) return find('reviewer') || team[0];
    return find('quran-text') || team[0];
  }
  function dedupe(list) { var seen = {}; return list.filter(function (e) { if (!e) return false; var k = e.chunkId || JSON.stringify(e); if (seen[k]) return false; seen[k] = 1; return true; }); }

  return { Team: Team, SUGGESTED_ROLES: SUGGESTED_ROLES, makeAgent: makeAgent, seedTeam: seedTeam };
}));
