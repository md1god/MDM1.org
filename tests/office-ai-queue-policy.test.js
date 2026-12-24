const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

const migration = fs.readFileSync('supabase/migrations/008_office_ai_task_worker.sql', 'utf8');
const relay = fs.readFileSync('supabase/functions/office-relay/index.ts', 'utf8');
const assistant = fs.readFileSync('office/standalone-domain.part.js', 'utf8');
const api = fs.readFileSync('office/standalone-api.part.js', 'utf8');
const appSource = fs.readFileSync('office/app.js', 'utf8');

test('AI queue is a separate RLS-protected table with no direct client access', () => {
  assert.match(migration, /create table if not exists public\.office_ai_task_queue/i);
  assert.match(migration, /alter table public\.office_ai_task_queue enable row level security/i);
  assert.match(migration, /revoke all on public\.office_ai_task_queue from anon, authenticated/i);
  assert.match(migration, /grant all on public\.office_ai_task_queue to service_role/i);
  assert.match(migration, /unique \(user_id, task_ref\)/i);
});

test('AI task claim is restricted to one owner and uses row locks', () => {
  const start = migration.indexOf('create or replace function public.office_ai_task_claim');
  const end = migration.indexOf('create or replace function public.office_ai_task_finish', start);
  assert.ok(start >= 0 && end > start, 'claim function exists');
  const fn = migration.slice(start, end);
  assert.match(fn, /q\.user_id = p_user_id/i);
  assert.match(fn, /q\.status = 'pending'/i);
  assert.match(fn, /for update skip locked/i);
  assert.match(fn, /interval '15 minutes'/i);
});

test('AI task finish cannot complete another owner\'s or non-running row', () => {
  const start = migration.indexOf('create or replace function public.office_ai_task_finish');
  assert.ok(start >= 0, 'finish function exists');
  const fn = migration.slice(start);
  assert.match(fn, /q\.id = p_id and q\.user_id = p_user_id/i);
  assert.match(fn, /q\.status = 'running'/i);
  assert.match(fn, /p_status not in \('done', 'failed', 'pending'\)/i);
});

test('relay inserts tasks under the verified Google identity, not a caller-supplied user ID', () => {
  const start = relay.indexOf('async function handleAiTaskAdd');
  const end = relay.indexOf('async function handleAiTaskList', start);
  assert.ok(start >= 0 && end > start, 'AI enqueue handler exists');
  const fn = relay.slice(start, end);
  assert.match(fn, /user_id: user\.id/i);
  assert.doesNotMatch(fn, /body\.userId/i);
});

test('AI worker endpoints require their own secret and the configured owner UUID', () => {
  assert.match(relay, /OFFICE_AI_WORKER_SECRET/);
  assert.match(relay, /OFFICE_AI_OWNER_USER_ID/);
  assert.match(relay, /x-office-ai-worker-secret/);
  assert.match(relay, /ownerId !== configuredOwner/);
});

test('Supabase relay never reads provider API keys', () => {
  assert.doesNotMatch(relay, /env\(['"](?:OPENCODE_API_KEY|GROQ_API_KEY|OPENROUTER_API_KEY)['"]\)/);
});


test('assistant-created tasks use the durable cloud queue and retain local fallback', () => {
  const start = assistant.indexOf('function executeAssistant(');
  const end = assistant.indexOf('/* ── snapshots', start);
  assert.ok(start >= 0 && end > start, 'assistant executor exists');
  const fn = assistant.slice(start, end);
  assert.match(fn, /var queuedTasks = \[\]/);
  assert.match(fn, /queuedTasks\.push\(task\)/);
  assert.match(fn, /queuedTasks\.map\(function \(task\) \{ return enqueueCloudAITask\(task\); \}\)/);
  assert.match(api, /function enqueueCloudAITask\(task\)/);
  const queue = api.slice(api.indexOf('function enqueueCloudAITask(task)'), api.indexOf('/* ── golden self-tests', api.indexOf('function enqueueCloudAITask(task)')));
  assert.match(queue, /queueAiAdd\(/);
  assert.match(queue, /task\.executionMode = 'local'/);
  assert.match(queue, /startTaskRunner\(\)/);
});


test('assistant preserves the CEO request in every queued worker task and never marks dispatch as completed work', () => {
  const start = assistant.indexOf('function executeAssistant(');
  const end = assistant.indexOf('/* ── snapshots', start);
  const fn = assistant.slice(start, end);
  assert.match(fn, /طلب المدير الأصلي \(السياق الكامل\)/);
  assert.match(fn, /String\(s\.original \|\| ''\)\.slice\(0, 5000\)/);
  assert.match(fn, /s\.status = 'queued'/);
  assert.match(fn, /ledger\.executed = false/);
  assert.match(fn, /ليس دليلاً على اكتمال العمل/);
  assert.match(appSource, /تم إدراج المهام — التنفيذ لم يكتمل بعد/);
});


test('business research uses the live DuckDuckGo/Jina adapter before any encyclopedia fallback', () => {
  const domain = fs.readFileSync('office/standalone-domain.part.js', 'utf8');
  const autopilot = fs.readFileSync('office/standalone-autopilot.part.js', 'utf8');
  const start = domain.indexOf('function webSearch(query)');
  const end = domain.indexOf('/* ── request ledger', start);
  assert.ok(start >= 0 && end > start, 'planner search adapter exists');
  const search = domain.slice(start, end);
  assert.match(search, /window\.MDM1OfficeSearch/);
  assert.match(search, /var searcher = typeof sharedSearch === 'function' \? sharedSearch : ddgSearch/);
  assert.doesNotMatch(search, /wikiSearch\(/);
  assert.match(autopilot, /window\.MDM1OfficeSearch\.search = function/);
  assert.match(autopilot, /apSearchResults\(query\)/);
});

test('the shipped company roster covers every virtual office department', () => {
  const data = JSON.parse(fs.readFileSync('office/data.json', 'utf8'));
  const app = fs.readFileSync('office/app.js', 'utf8');
  assert.ok(Array.isArray(data.agents) && data.agents.length >= 8, 'company roster must not be empty');
  for (const zone of ['executive', 'hr-training', 'finance-security', 'marketing', 'sales-support', 'research-lab', 'engineering-audit', 'legal']) {
    assert.ok(data.agents.some((agent) => agent.zone === zone), 'missing configured agent zone: ' + zone);
  }
  assert.match(app, /D\.agents\.filter\(a=>room\.zones\.includes\(a\.zone\)&&hit\(a\)\)/);
});


test('new department leads and specialists have explicit approval boundaries', () => {
  const data = JSON.parse(fs.readFileSync('office/data.json', 'utf8'));
  const byId = Object.fromEntries(data.agents.map((agent) => [agent.id, agent]));
  for (const id of ['general-manager', 'content-creator', 'sales-customer-success', 'legal-advisor']) {
    assert.ok(byId[id], 'missing required specialist: ' + id);
    assert.ok(Array.isArray(byId[id].requiresApprovalFor) && byId[id].requiresApprovalFor.length > 0, id + ' must declare restricted actions');
  }
  assert.equal(byId['general-manager'].reportsTo, 'ceo');
  assert.equal(byId['content-creator'].reportsTo, 'marketing-lead');
  assert.equal(byId['sales-customer-success'].reportsTo, 'general-manager');
  assert.ok(byId['legal-advisor'].requiresApprovalFor.includes('sign_contract'));
  assert.ok(byId['sales-customer-success'].requiresApprovalFor.includes('send_customer_message'));
  assert.ok(byId['content-creator'].requiresApprovalFor.includes('publish_social_post'));
});


test('offline company-data fallback still populates every office room', () => {
  const core = fs.readFileSync('office/standalone-core.part.js', 'utf8');
  const start = core.indexOf('function fallbackAgents()');
  const end = core.indexOf('/* ── company state', start);
  assert.ok(start >= 0 && end > start, 'fallback roster exists');
  const fallback = core.slice(start, end);
  for (const id of ['general-manager', 'content-creator', 'sales-customer-success', 'legal-advisor']) {
    assert.ok(fallback.includes("id: '" + id + "'"), 'fallback roster missing ' + id);
  }
  assert.ok(fallback.includes("zone: 'sales-support'") && fallback.includes("zone: 'legal'"));
});

test('scheduled morning brief is owned by the GM and grounded in department evidence', () => {
  const domain = fs.readFileSync('office/standalone-domain.part.js', 'utf8');
  const start = domain.indexOf('function runDailyBrief()');
  const end = domain.indexOf('function runWeeklyResearch()', start);
  assert.ok(start >= 0 && end > start, 'daily GM brief exists');
  const fn = domain.slice(start, end);
  assert.match(fn, /getAgent\('general-manager'\)/);
  assert.match(fn, /allAgents\(\)/);
  assert.match(fn, /state\.tasks/);
  assert.match(fn, /state\.approvals/);
  assert.match(fn, /state\.financialLedger/);
  assert.match(fn, /لا تخترع أرقامًا أو أسبابًا أو إنجازات/);
  const core = fs.readFileSync('office/standalone-core.part.js', 'utf8');
  assert.ok(core.includes("daily-morning-brief") && core.includes("agentId: 'general-manager'"), 'default schedule must be assigned to the GM');
});

test('one CEO confirmation starts internal execution; external approvals remain separate', () => {
  const start = appSource.indexOf('async function assistantConfirm()');
  const end = appSource.indexOf('async function assistantCancel()', start);
  assert.ok(start >= 0 && end > start, 'assistant confirmation handler exists');
  const fn = appSource.slice(start, end);
  assert.match(fn, /api\('\/api\/assistant\/confirm'/);
  assert.match(fn, /if\(assistantSession\.status==='awaiting_execution'\) return assistantExecute\(\)/);
  assert.match(appSource, /data-act="assistantConfirm"[^>]*>✅ فهمت صح — ابدأ التنفيذ/);
  assert.match(appSource, /data-act="assistantExecute"[^>]*>↻ أعد محاولة التنفيذ/);
  assert.match(assistant, /actionType: 'assistant_plan'/);
});


test('research-agent tasks execute live search and retain source URLs in their deliverable', () => {
  const planStart = assistant.indexOf('function distributeRoles(');
  const planEnd = assistant.indexOf('function createAssistantSession(', planStart);
  assert.ok(planStart >= 0 && planEnd > planStart, 'role distributor exists');
  const plan = assistant.slice(planStart, planEnd);
  assert.match(plan, /researchEvidence/);
  assert.match(plan, /مصادر البحث المتاحة/);
  assert.match(plan, /r\.results/);

  const runStart = api.indexOf('function executeTaskLocally(');
  const runEnd = api.indexOf('function startTaskRunner(', runStart);
  assert.ok(runStart >= 0 && runEnd > runStart, 'local task executor exists');
  const run = api.slice(runStart, runEnd);
  assert.match(run, /allowedTools\.indexOf\('market_research'\)/);
  assert.match(run, /webSearch\(/);
  assert.match(run, /لا تدّعِ أنك بحثت ولا تختلق روابط أو مصادر/);
  assert.match(run, /researchMeta\.sources/);
  assert.match(run, /writeExport\(filename, exportText\)/);
});


test('accountant runs a deterministic read-only P&L tool from the real ledger', () => {
  const start = api.indexOf('function executeFinancialReportTask(');
  const end = api.indexOf('function executeTaskLocally(', start);
  assert.ok(start >= 0 && end > start, 'deterministic accounting tool exists');
  const toolSource = api.slice(start, end);
  assert.match(toolSource, /state\.financialLedger/);
  assert.match(toolSource, /state\.usageStats\.totalCostUsd/);
  assert.match(toolSource, /لا يثبت أن الإيرادات أو المصروفات الفعلية تساوي صفرًا/);
  assert.match(toolSource, /صافي الفرق ليس صافي ربح محاسبيًا معتمدًا/);

  const makeTool = new Function('state', 'nowIso', 'writeExport', 'completeTask', 'uuid', 'saveState',
    toolSource + '; return executeFinancialReportTask;');
  const state = {
    financialLedger: [
      { id: 'r1', type: 'revenue', title: 'عميل', amountUsd: 100, date: '2026-11-01' },
      { id: 'e1', type: 'expense', title: 'استضافة', amountUsd: 25, date: '2026-11-02' },
      { id: 'bad', type: 'expense', title: 'قيد غير صالح', amountUsd: -10, date: '2026-11-03' }
    ],
    usageStats: { totalCostUsd: 3.5 },
    teamChat: []
  };
  const originalLedger = structuredClone(state.financialLedger);
  let exported = null, saved = false, completed = null;
  const tool = makeTool(state, () => '2026-11-29T12:00:00Z',
    (name, content) => { exported = { name, content }; },
    (...args) => { completed = args; return args; },
    () => 'fixed-id',
    () => { saved = true; }
  );
  const result = tool(
    { id: 'task-1', title: 'إعداد تقرير مالي', description: 'احسب الأرباح والخسائر' },
    { id: 'accountant', name: 'المحاسب', avatar: '💰', allowedTools: ['generate_pnl_report'] }
  );
  assert.ok(result, 'tool should execute for an authorized finance task');
  assert.equal(result[3].evidence.revenueUsd, 100);
  assert.equal(result[3].evidence.expensesUsd, 25);
  assert.equal(result[3].evidence.modelCostUsd, 3.5);
  assert.equal(result[3].evidence.netDifferenceUsd, 71.5);
  assert.equal(result[3].evidence.invalidEntries, 1);
  assert.match(exported.content, /الإيرادات المسجلة: \$100\.00/);
  assert.match(exported.content, /المصروفات المسجلة: \$25\.00/);
  assert.deepEqual(state.financialLedger, originalLedger, 'accounting report must not mutate source ledger');
  assert.equal(saved, true);
  assert.ok(completed, 'task should be completed with deterministic evidence');
  assert.equal(tool({ id: 'task-2', title: 'بحث عام' }, { allowedTools: ['generate_pnl_report'] }), null,
    'finance tool must not run on unrelated tasks');
});


test('executive assistant creates an evidence-based internal brief without external sending', () => {
  const start = api.indexOf('function executeExecutiveBriefTask(');
  const end = api.indexOf('function executeTaskLocally(', start);
  assert.ok(start >= 0 && end > start, 'executive brief tool exists');
  const toolSource = api.slice(start, end);
  assert.match(toolSource, /state\.tasks/);
  assert.match(toolSource, /state\.approvals/);
  assert.match(toolSource, /state\.internalMemos/);
  assert.match(toolSource, /لم يتم إرسال بريد أو تيليجرام أو أي إشعار خارجي/);

  const makeTool = new Function('state', 'nowIso', 'writeExport', 'completeTask', 'uuid', 'saveState', 'getAgent',
    toolSource + '; return executeExecutiveBriefTask;');
  const state = {
    tasks: [
      { id: 't1', agentId: 'accountant', title: 'تقرير مالي', status: 'done', createdAt: '2026-11-28' },
      { id: 't2', agentId: 'web-research-team', title: 'بحث سوق', status: 'queued', createdAt: '2026-11-29' },
      { id: 't3', agentId: 'marketing-lead', title: 'حملة', status: 'working', createdAt: '2026-11-29' }
    ],
    approvals: [{ id: 'a1', status: 'pending', title: 'اعتماد نشر', risk: 'high' }],
    internalMemos: [{ id: 'm1', read: false }, { id: 'm2', read: true }],
    teamChat: []
  };
  let exported = null, completed = null, saved = false;
  const tool = makeTool(state, () => '2026-11-29T12:00:00Z',
    (name, content) => { exported = { name, content }; },
    (...args) => { completed = args; return args; },
    () => 'brief-id',
    () => { saved = true; },
    (id) => ({ name: id, avatar: '🤖' })
  );
  const result = tool(
    { id: 'brief-1', title: 'النشرة الصباحية التنفيذية', description: 'متابعة المهام والموافقات' },
    { id: 'executive-assistant', name: 'السكرتيرة التنفيذية', avatar: '📋', allowedTools: ['manage_daily_brief', 'track_tasks'] }
  );
  assert.ok(result, 'authorized daily brief should execute');
  assert.equal(result[3].evidence.totalTasks, 3);
  assert.equal(result[3].evidence.taskCounts.done, 1);
  assert.equal(result[3].evidence.taskCounts.queued, 1);
  assert.equal(result[3].evidence.taskCounts.working, 1);
  assert.equal(result[3].evidence.pendingApprovals, 1);
  assert.equal(result[3].evidence.unreadMemos, 1);
  assert.match(exported.content, /اعتماد نشر/);
  assert.match(exported.content, /لم يتم إرسال بريد أو تيليجرام/);
  assert.equal(saved, true);
  assert.ok(completed, 'brief task should be completed');
  assert.equal(tool({ id: 't4', title: 'بحث عام' }, { allowedTools: ['manage_daily_brief'] }), null,
    'brief tool must not hijack unrelated tasks');
});


test('HR workload tool reports roster and queue evidence without creating staff', () => {
  const start = api.indexOf('function executeHRWorkloadReportTask(');
  const end = api.indexOf('function executeTaskLocally(', start);
  assert.ok(start >= 0 && end > start, 'deterministic HR workload tool exists');
  const toolSource = api.slice(start, end);
  assert.match(toolSource, /state\.tasks/);
  assert.match(toolSource, /company roster \+ state\.tasks/);
  assert.match(toolSource, /لا يثبت وحده الحاجة إلى تعيين موظف/);
  assert.match(toolSource, /لا ينشئ التقرير موظفين/);

  const makeTool = new Function('state', 'nowIso', 'writeExport', 'completeTask', 'uuid', 'saveState', 'roster',
    toolSource + '; return executeHRWorkloadReportTask;');
  const state = {
    tasks: [
      { id: 't1', agentId: 'hr-manager', title: 'مهمة 1', status: 'queued' },
      { id: 't2', agentId: 'hr-manager', title: 'مهمة 2', status: 'queued' },
      { id: 't3', agentId: 'hr-manager', title: 'مهمة 3', status: 'queued' },
      { id: 't4', agentId: 'accountant', title: 'مهمة 4', status: 'working' },
      { id: 't5', agentId: 'accountant', title: 'مهمة 5', status: 'working' },
      { id: 't6', agentId: 'unknown-agent', title: 'مهمة يتيمة', status: 'failed' }
    ]
  };
  const roster = [
    { id: 'hr-manager', name: 'الموارد البشرية', department: 'HR' },
    { id: 'accountant', name: 'المحاسب', department: 'Finance' }
  ];
  const originalTasks = structuredClone(state.tasks);
  let exported = null, completed = null, saved = false;
  const tool = makeTool(state, () => '2026-11-29T12:00:00Z',
    (name, content) => { exported = { name, content }; },
    (...args) => { completed = args; return args; },
    () => 'fixed-id',
    () => { saved = true; },
    roster
  );
  const result = tool(
    { id: 'hr-1', title: 'تقرير عبء العمل للموظفين', description: 'حلل ضغط العمل وتوزيع المهام' },
    { id: 'hr-manager', name: 'مديرة الموارد البشرية', allowedTools: ['read_agent_profiles', 'propose_new_hire'] },
    roster
  );
  assert.ok(result, 'authorized HR report should execute');
  assert.equal(result[3].evidence.staffCount, 2);
  assert.equal(result[3].evidence.taskCounts.queued, 3);
  assert.equal(result[3].evidence.taskCounts.working, 2);
  assert.equal(result[3].evidence.orphanTasks, 1);
  assert.equal(result[3].evidence.pressureFlags.length, 2);
  assert.match(exported.content, /مهمة يتيمة/);
  assert.match(exported.content, /لا يثبت وحده الحاجة إلى تعيين موظف/);
  assert.deepEqual(state.tasks, originalTasks, 'HR analysis must not mutate tasks');
  assert.deepEqual(roster.map((x) => x.id), ['hr-manager', 'accountant'], 'HR analysis must not create staff');
  assert.equal(saved, true);
  assert.ok(completed, 'HR task should be completed with evidence');
  assert.equal(tool({ id: 't7', title: 'بحث عام' }, { allowedTools: ['read_agent_profiles'] }, roster), null,
    'HR tool must not hijack unrelated tasks');
  assert.equal(tool({ id: 't8', title: 'تقرير عبء العمل' }, { allowedTools: [] }, roster), null,
    'tool must honor employee permissions');
});


test('security agent runs the real secret-scan adapter and never exports secret hints', () => {
  const start = api.indexOf('function executeSecurityScanTask(');
  const end = api.indexOf('function executeTaskLocally(', start);
  assert.ok(start >= 0 && end > start, 'secret scan task adapter exists');
  const toolSource = api.slice(start, end);
  assert.match(toolSource, /secret_scan/);
  assert.match(toolSource, /typeof securityScan/);
  assert.match(toolSource, /دون قيم المفاتيح أو أجزاء منها/);
  assert.match(toolSource, /لم تُعرض قيم الأسرار/);

  const makeTool = new Function('state', 'nowIso', 'writeExport', 'completeTask', 'uuid', 'saveState', 'scanFn',
    toolSource + '; return executeSecurityScanTask;');
  const secret = 'gsk_SUPER_SECRET_DO_NOT_EXPORT_123456';
  const state = {};
  let exported = null, completed = null, saved = false, scans = 0;
  const scanFn = () => {
    scans++;
    return {
      scannedAt: '2026-11-29T12:00:00Z',
      findings: [
        { where: 'localStorage', kind: 'Groq key', severity: 'high', hint: secret, count: 1 },
        { where: 'public config', kind: 'Telegram token', severity: 'medium', hint: secret, count: 2 }
      ],
      vault: { exists: true, locked: true, unlocked: false }
    };
  };
  const tool = makeTool(state, () => '2026-11-29T12:00:00Z',
    (name, content) => { exported = { name, content }; },
    (...args) => { completed = args; return args; },
    () => 'fixed-id',
    () => { saved = true; },
    scanFn
  );
  const result = tool(
    { id: 'sec-1', title: 'فحص الأسرار والمفاتيح', description: 'ابحث عن تسرب المفاتيح' },
    { id: 'sec-scout', name: 'باحث الأسرار', allowedTools: ['secret_scan', 'redact'] },
    scanFn
  );
  assert.ok(result, 'authorized secret scan should execute');
  assert.equal(scans, 1);
  assert.equal(result[3].evidence.findingCount, 2);
  assert.equal(result[3].evidence.severityCounts.high, 1);
  assert.equal(result[3].evidence.severityCounts.medium, 2);
  assert.equal(result[3].evidence.vault.locked, true);
  assert.ok(exported, 'security report should be exported');
  assert.doesNotMatch(exported.content, /gsk_SUPER_SECRET/);
  assert.doesNotMatch(exported.content, /DO_NOT_EXPORT/);
  assert.doesNotMatch(exported.content, /hint/);
  assert.equal(saved, true);
  assert.ok(completed, 'security task should be completed');
  assert.equal(tool({ id: 'sec-2', title: 'فحص الأسرار' }, { allowedTools: [] }, scanFn), null,
    'tool must enforce the secret_scan permission');
  assert.equal(tool({ id: 'sec-3', title: 'مراجعة عامة' }, { allowedTools: ['secret_scan'] }, scanFn), null,
    'tool must not hijack unrelated security work');
});


test('developer code audit scans only sandbox source and exports redacted location-only findings', () => {
  const start = api.indexOf('function executeCodeAuditTask(');
  const end = api.indexOf('function executeTaskLocally(', start);
  assert.ok(start >= 0 && end > start, 'static code audit tool exists');
  const toolSource = api.slice(start, end);
  assert.match(toolSource, /state\.sandboxFiles/);
  assert.match(toolSource, /dynamic-eval/);
  assert.match(toolSource, /embedded-credential/);
  assert.match(toolSource, /لا تُنسخ أسطر الكود أو الأسرار/);
  assert.match(toolSource, /لا يُنفّذ أي كود|لم يُنفّذ أي كود/);

  const makeTool = new Function('state', 'nowIso', 'writeExport', 'completeTask', 'uuid', 'saveState',
    toolSource + '; return executeCodeAuditTask;');
  const secret = 'gsk_SECRET_MATERIAL_MUST_NOT_LEAK_123456';
  const state = { sandboxFiles: [
    { filename: 'src/index.js', content: "const token = '" + secret + "';\neval(input);\nnode.innerHTML = input;\nnode.insertAdjacentHTML('beforeend', data);\ndocument.write('x');" },
    { filename: 'README.md', content: 'eval(input) should not be scanned in a markdown file' }
  ] };
  const original = structuredClone(state.sandboxFiles);
  let exported = null, completed = null, saved = false;
  const tool = makeTool(state, () => '2026-11-29T12:00:00Z',
    (name, content) => { exported = { name, content }; },
    (...args) => { completed = args; return args; },
    () => 'fixed-id',
    () => { saved = true; }
  );
  const result = tool(
    { id: 'dev-1', title: 'تدقيق الكود', description: 'افحص ملفات المصدر بحثاً عن مخاطر أمنية' },
    { id: 'auditors-experts-devs', name: 'فريق التطوير', allowedTools: ['code_audit'] }
  );
  assert.ok(result, 'authorized code audit should execute');
  assert.equal(result[3].evidence.filesScanned, 1);
  assert.equal(result[3].evidence.filesSkipped, 1);
  assert.equal(result[3].evidence.findingCount, 5);
  assert.equal(result[3].evidence.severityCounts.critical, 1);
  assert.equal(result[3].evidence.severityCounts.high, 1);
  assert.equal(result[3].evidence.severityCounts.medium, 3);
  assert.match(exported.content, /src\/index\.js:2/);
  assert.doesNotMatch(exported.content, /gsk_SECRET_MATERIAL/);
  assert.doesNotMatch(exported.content, /eval\(input\)/);
  assert.deepEqual(state.sandboxFiles, original, 'static audit must not mutate source files');
  assert.equal(saved, true);
  assert.ok(completed, 'task should complete with evidence');
  assert.equal(tool({ id: 'dev-2', title: 'تدقيق الكود' }, { allowedTools: [] }), null,
    'code audit must enforce the employee permission');
  assert.equal(tool({ id: 'dev-3', title: 'إصلاح واجهة التسويق' }, { allowedTools: ['code_audit'] }), null,
    'code audit must not hijack unrelated developer tasks');
});

test('developer code audit does not claim success when no sandbox code files exist', () => {
  const start = api.indexOf('function executeCodeAuditTask(');
  const end = api.indexOf('function executeTaskLocally(', start);
  const toolSource = api.slice(start, end);
  const makeTool = new Function('state', 'nowIso', 'writeExport', 'completeTask', 'uuid', 'saveState',
    toolSource + '; return executeCodeAuditTask;');
  let exported = '';
  const tool = makeTool({ sandboxFiles: [{ filename: 'notes.txt', content: 'not a source file' }] },
    () => '2026-11-29T12:00:00Z', (n, c) => { exported = c; },
    (...args) => args, () => 'id', () => {}
  );
  const result = tool(
    { id: 'dev-empty', title: 'تدقيق الكود', description: 'static analysis' },
    { allowedTools: ['code_audit'] }
  );
  assert.equal(result[1], 'needs_review');
  assert.equal(result[3].evidence.filesScanned, 0);
  assert.match(exported, /لا توجد ملفات كود مناسبة/);
});


test('marketing follow-up uses one CRM customer and creates an approval without sending', async () => {
  const start = api.indexOf('function executeCustomerMarketingTask(');
  const end = api.indexOf('function executeTaskLocally(', start);
  assert.ok(start >= 0 && end > start, 'CRM marketing task adapter exists');
  const toolSource = api.slice(start, end);
  assert.match(toolSource, /state\.customers/);
  assert.match(toolSource, /actionType: "publish_marketing"/);
  assert.match(toolSource, /لم يتم إرسال أو نشر الرسالة/);
  assert.match(toolSource, /لا تخترع مزايا أو أسعاراً أو خصومات/);

  const makeTool = new Function('state', 'nowIso', 'writeExport', 'completeTask', 'uuid', 'saveState',
    toolSource + '; return executeCustomerMarketingTask;');
  const state = { customers: [{
    id: 'cust-a1b2c3d4', name: 'سارة علي', contactName: 'سارة',
    projectTitle: 'موقع شركة', stage: 'قيد التفاوض', totalValueUsd: 800, paidUsd: 100,
    notes: 'تريد مراجعة العرض الأولي'
  }] };
  const originalCustomer = structuredClone(state.customers[0]);
  let approval = null, exported = null, prompt = '', completed = null, usage = 0, points = 0, saved = false;
  const runtime = {
    aiGenerate: async (args) => { prompt = args.messages[0].text; return { mode: 'live', provider: 'Groq', model: 'test-model', text: 'مرحباً سارة، نتابع معك بخصوص موقع الشركة. هل يناسبك استكمال مناقشة العرض؟', usage: { totalTokens: 80 } }; },
    extractProposals: (text) => ({ cleanText: text }),
    recordUsage: () => { usage++; },
    addApproval: (item) => { approval = item; return { id: 'apr-123' }; },
    awardPoints: () => { points++; },
    saveState: () => { saved = true; },
    writeExport: (name, content) => { exported = { name, content }; }
  };
  const tool = makeTool(state, () => '2026-11-29T12:00:00Z',
    runtime.writeExport,
    (...args) => { completed = args; return args; },
    () => 'fixed-id',
    runtime.saveState
  );
  const result = await tool(
    { id: 'mkt-1', title: 'رسالة متابعة تسويقية للعميل سارة علي', description: 'جهز رسالة متابعة للعميل' },
    { id: 'marketing-lead', name: 'مسؤول التسويق', allowedTools: ['draft_ad_copy'] },
    runtime
  );
  assert.equal(result[1], 'needs_review', 'draft waits for executive review');
  assert.equal(result[3].approvalId, 'apr-123');
  assert.equal(approval.actionType, 'publish_marketing');
  assert.equal(approval.payload.customerId, 'cust-a1b2c3d4');
  assert.match(approval.details, /مرحباً سارة/);
  assert.doesNotMatch(prompt, /قيمة العقد|المدفوع المسجل|800/);
  assert.match(prompt, /لا تخترع مزايا أو أسعاراً أو خصومات/);
  assert.match(exported.content, /لم يتم إرسال أو نشر الرسالة/);
  assert.equal(usage, 1);
  assert.equal(points, 1);
  assert.equal(saved, true);
  assert.deepEqual(state.customers[0], originalCustomer, 'marketing draft must not mutate CRM');
  assert.ok(completed, 'marketing task should return with approval evidence');
});

test('marketing tool refuses to guess a customer or bypass its permissions', async () => {
  const start = api.indexOf('function executeCustomerMarketingTask(');
  const end = api.indexOf('function executeTaskLocally(', start);
  const toolSource = api.slice(start, end);
  const makeTool = new Function('state', 'nowIso', 'writeExport', 'completeTask', 'uuid', 'saveState',
    toolSource + '; return executeCustomerMarketingTask;');
  let generationCalls = 0;
  const runtime = { aiGenerate: async () => { generationCalls++; return { mode: 'live', text: 'draft' }; } };
  const tool = makeTool({ customers: [
    { id: 'cust-11111111', name: 'سارة' },
    { id: 'cust-22222222', name: 'سارة' }
  ] }, () => 'now', () => {}, (...args) => args, () => 'x', () => {});
  const ambiguous = await tool(
    { id: 'mkt-2', title: 'رسالة متابعة تسويقية للعميل سارة' },
    { allowedTools: ['draft_ad_copy'] },
    runtime
  );
  assert.equal(ambiguous[1], 'needs_review');
  assert.equal(generationCalls, 0, 'ambiguous customer must not trigger model generation');
  assert.equal(await tool({ title: 'رسالة متابعة تسويقية للعميل سارة' }, { allowedTools: [] }, runtime), null,
    'marketing tool must enforce employee permissions');
});


test('sensitive employee data and browser-backed operations route locally using the shipped roster', () => {
  const start = api.indexOf('var LIVE_SEARCH_INTENT =');
  const end = api.indexOf('function enqueueCloudAITask(', start);
  assert.ok(start >= 0 && end > start, 'intent-aware routing guard exists');
  const route = new Function('getAgent', api.slice(start, end) + '; return taskRequiresLocalExecution;');
  const roster = JSON.parse(fs.readFileSync('office/data.json', 'utf8')).agents;
  const profiles = Object.fromEntries(roster.map((agent) => [agent.id, agent]));
  const check = route((id) => profiles[id]);

  const localCases = [
    ['web-research-team', 'دراسة السوق والمنافسين'],
    ['web-research-team', 'أسعار السوق الحالية'],
    ['web-research-team', 'تقييم فرصة منتج جديد'],
    ['accountant', 'تقرير الأرباح المالية من دفتر القيود'],
    ['accountant', 'تدقيق فواتير الموردين'],
    ['hr-manager', 'تقرير عبء العمل وملفات الموظفين'],
    ['ai-trainer', 'تحديث مهارات الموظف وخطة التدريب'],
    ['security-officer', 'فحص الأسرار والمفاتيح'],
    ['security-officer', 'مراجعة صلاحيات الموظفين'],
    ['security-officer', 'مراجعة أمان Webhook'],
    ['auditors-experts-devs', 'مراجعة معمارية النظام'],
    ['auditors-experts-devs', 'مراجعة معمارية النظام الداخلي'],
    ['auditors-experts-devs', 'فرز عيوب الإصدار الحالي'],
    ['marketing-lead', 'خطة الحملة التسويقية والميزانية'],
    ['marketing-lead', 'إعداد تقويم وجدول النشر'],
    ['sales-customer-success', 'رسالة متابعة تسويقية للعميل سارة'],
    ['general-manager', 'تقرير متابعة المهام وحالة الموظفين'],
    ['general-manager', 'تلخيص المحادثات الداخلية ورسائل الفريق'],
    ['legal-advisor', 'مراجعة عقد الشركة وبنوده']
  ];
  for (const [agentId, title] of localCases) {
    assert.equal(check({ agentId, title }), true, agentId + ' / ' + title + ' must stay on the browser-owned local runner');
  }

  const cloudCases = [
    ['web-research-team', 'اكتب مسودة عامة عن تحسين تجربة المنتج'],
    ['marketing-lead', 'اكتب ثلاثة عناوين إعلانية عامة'],
    ['general-manager', 'لخص ملاحظة عامة بلا بيانات'],
    ['legal-advisor', 'اكتب مسودة إخلاء مسؤولية عامة']
  ];
  for (const [agentId, title] of cloudCases) {
    assert.equal(check({ agentId, title }), false, agentId + ' / ' + title + ' may use text-only cloud drafting');
  }

  assert.equal(check({ id: 'explicit-local', title: 'نص عادي', requiresLocalExecution: true }), true,
    'an explicit local-only requirement always wins');
});


test('the General Manager owns the default company-wide assistant plan', () => {
  assert.match(assistant, /add\('general-manager', 'الإدارة التشغيلية/);
  assert.match(assistant, /var priority = \['general-manager'\]/);
  assert.match(assistant, /senderId: 'general-manager', senderName: 'المدير العام/);
});

test('Supabase office migrations are applied and verified by the default migration runner', () => {
  const runner = fs.readFileSync('scripts/apply_supabase_migrations.py', 'utf8');
  const workflow = fs.readFileSync('.github/workflows/supabase-security-weekly.yml', 'utf8');
  assert.match(runner, /008_office_ai_task_worker\.sql/);
  assert.match(runner, /009_office_official_connectors\.sql/);
  assert.match(runner, /office_client_privileges/);
  assert.match(runner, /office_security_definer_functions/);
  assert.match(workflow, /supabase\/migrations\/\*\*/);
  assert.match(workflow, /scripts\/apply_supabase_migrations\.py/);
});

test('office-relay deployment pins its own project and preserves function-level authentication', () => {
  const config = fs.readFileSync('supabase/config.toml', 'utf8');
  const workflow = fs.readFileSync('.github/workflows/deploy-office-relay.yml', 'utf8');
  assert.match(config, /\[functions\.office-relay\][\s\S]*verify_jwt = false/);
  assert.match(workflow, /SUPABASE_ACCESS_TOKEN/);
  assert.match(workflow, /supabase secrets set --project-ref .*--env-file .*--yes/);
  assert.match(workflow, /OFFICE_CONNECTOR_OWNER_USER_ID=%s/);
  assert.match(workflow, /OFFICE_AI_OWNER_USER_ID/);
  assert.match(workflow, /supabase functions deploy office-relay --project-ref .*--no-verify-jwt/);
  assert.doesNotMatch(workflow, /supabase functions deploy --prune/);
  assert.match(workflow, /SUPABASE_PUBLISHABLE_KEY/);
});

test('Office AI worker and deterministic queue are scheduled but fail-closed; recovery runners remain manual', () => {
  const aiScheduled = fs.readFileSync('.github/workflows/office-ai-task-worker-scheduled.yml', 'utf8');
  const queueBackground = fs.readFileSync('.github/workflows/office-task-queue-background.yml', 'utf8');
  const queueManual = fs.readFileSync('.github/workflows/office-task-queue.yml', 'utf8');
  const queueScheduled = fs.readFileSync('.github/workflows/office-task-queue-scheduled.yml', 'utf8');

  assert.ok(aiScheduled.includes("schedule:"));
  assert.ok(aiScheduled.includes("cron: '7/15 * * * *'"));
  assert.ok(aiScheduled.includes("Verify Cloudflare worker readiness without claiming a task"));
  assert.ok(aiScheduled.includes('"action": "queue_ai_users"'), "preflight must enumerate queues without claiming tasks");
  assert.ok(aiScheduled.includes("Cloudflare and GitHub worker secrets do not match"));
  assert.ok(aiScheduled.includes("AI worker readiness: BLOCKED"));
  assert.ok(aiScheduled.includes("steps.preflight.outputs.ready == 'true'"));
  assert.ok(aiScheduled.includes("no task was claimed"));

  assert.ok(queueScheduled.includes("schedule:"));
  assert.ok(queueScheduled.includes("cron: '*/15 * * * *'"));
  assert.ok(queueScheduled.includes("OFFICE_QUEUE_AUTO_RUN_ENABLED"));
  assert.ok(queueScheduled.includes('No task was claimed or external message sent.'));
  assert.ok(queueScheduled.includes('fail-closed'));
  assert.match(queueScheduled, /group: mdm1-office-task-queue/);

  for (const workflow of [queueBackground, queueManual]) {
    assert.match(workflow, /workflow_dispatch:/);
    assert.doesNotMatch(workflow, /schedule:/);
    assert.match(workflow, /group: mdm1-office-task-queue/);
  }
});

test('official connector documentation distinguishes applied migrations from Edge Function deployment', () => {
  const docs = fs.readFileSync('supabase/connectors.md', 'utf8');
  assert.match(docs, /008_office_ai_task_worker\.sql/);
  assert.match(docs, /009_office_official_connectors\.sql/);
  assert.match(docs, /SUPABASE_ACCESS_TOKEN/);
  assert.match(docs, /OFFICE_AI_OWNER_USER_ID/);
  assert.match(docs, /SUPABASE_DB_URL/);
  assert.match(docs, /fails before connecting to PostgreSQL/);
  assert.match(docs, /fails before applying any migration/);
  assert.match(docs, /Neither failure is a successful deployment/);
  assert.match(docs, /GitHub Actions into Supabase/);
  assert.match(docs, /stable `OFFICE_CONNECTOR_ENCRYPTION_KEY`/);
});

test('cloud monitor distinguishes cron schedules from push and manual workflow runs', () => {
  const uiRuntime = fs.readFileSync('office/standalone-ui.part.js', 'utf8');
  const start = uiRuntime.indexOf('function cloudMonitor()');
  const end = uiRuntime.indexOf('function boot()', start);
  assert.ok(start >= 0 && end > start, 'cloud monitor function exists');
  const monitor = uiRuntime.slice(start, end);
  assert.match(monitor, /\/data\/asset-status\.json/, 'worker runs come from the server-collected report, not the browser');
  assert.match(monitor, /worker_runs/);
  assert.doesNotMatch(monitor, /https:\/\/api\.github\.com/, 'the browser must not call the GitHub API (403 without a token)');
  assert.match(monitor, /run\.event === 'schedule'/);
  assert.match(monitor, /lastScheduledRun/);
  assert.match(monitor, /scheduleRunsScanned/);
  const app = fs.readFileSync('office/app.js', 'utf8');
  assert.match(app, /التشغيل التلقائي/, 'the schedule outcome is its own labelled field');
  assert.match(app, /لا يعمل تلقائيًا — تشغيل يدوي فقط/, 'a workflow without a schedule trigger must not look like a missing scheduled run');
  assert.match(app, /m\.lastOkRun/, 'last success is shown separately from last failure');
  assert.match(app, /m\.failStale/, 'a failure older than a day is shown as history, not current');
  assert.match(app, /m\.nightShift/, 'the night-shift report is shown from the committed file');
  assert.match(app, /m\.errors&&m\.errors\.runs/);
});


test('AI queue result import is idempotent and never regresses a manager review result', () => {
  const start = api.indexOf('function applyAiQueueRows(');
  const end = api.indexOf('function recoverCloudPendingTasks(', start);
  assert.ok(start >= 0 && end > start, 'AI result importer exists');
  assert.match(api.slice(start, end), /result\.taskStatus === 'needs_review'/);
  assert.match(api.slice(start, end), /complete\(t\.id, 'needs_review'/);
  assert.match(api.slice(start, end), /complete\(t\.id, 'failed'/);
  assert.match(api.slice(start, end), /row\.status === 'pending' \|\| row\.status === 'running'/);
  assert.match(api, /recoverCloudPendingTasks\(aiRows, aiReply\.available\)/);
  assert.match(api, /if \(queueAvailable !== true\) return 0/);
});

test('remote task snapshots preserve terminal local results and durable queue IDs', () => {
  const core = fs.readFileSync('office/standalone-core.part.js', 'utf8');
  const start = core.indexOf('function mergeCloudTaskSnapshots(');
  const end = core.indexOf('function applyRemoteBlob(', start);
  assert.ok(start >= 0 && end > start, 'task snapshot merge helper exists');
  const fn = core.slice(start, end);
  assert.match(fn, /localFinal && !remoteFinal/);
  assert.match(fn, /cloudQueueId/);
  assert.match(core, /var mergedTasks = mergeCloudTaskSnapshots\(localTasks, state\.tasks\)/);
});

test('cloud queue diagnostics are exposed without exposing provider credentials', () => {
  const ui = fs.readFileSync('office/standalone-ui.part.js', 'utf8');
  assert.match(ui, /queueDiagnostics:\s*\{/);
  assert.match(ui, /summarize: summarizeAiQueueRows/);
  assert.match(ui, /apply: applyAiQueueRows/);
  assert.match(ui, /recoverPending: recoverCloudPendingTasks/);
  assert.match(ui, /syncDiagnostics:\s*\{/);
  assert.match(ui, /mergeCloudTasks: mergeCloudTaskSnapshots/);
  assert.match(ui, /route: classifyTaskRoute/);
  assert.doesNotMatch(ui, /OPENCODE_API_KEY|GROQ_API_KEY|OPENROUTER_API_KEY/);
});

test('informational identity questions are answered directly, not treated as incomplete tasks', () => {
  assert.match(assistant, /function directAssistantAnswer\(raw\)/);
  assert.match(assistant, /سؤال معلوماتي واضح؛ تمت الإجابة مباشرة/);
  assert.match(assistant, /status: 'answered'/);
  assert.match(assistant, /لا توجد مهمة تنفيذية/);
  assert.match(assistant, /لا أملك فهماً حياً مؤكداً في هذه المحاولة/);
  assert.match(appSource, /if\(s\.answer\)/);
  assert.match(appSource, /💬 إجابة مباشرة/);
  assert.doesNotMatch(assistant.slice(assistant.indexOf('function fallbackUnderstanding'), assistant.indexOf('function understandRequest')), /benchmark مجاني/);
});
test('identity question classification does not create an unresolved ledger item', () => {
  assert.match(assistant, /var informational = \/\(\?:من/);
  assert.match(assistant, /informational \? 'سؤال معلوماتي/);
  assert.match(assistant, /directLedger\.unresolved = \[\]/);
});

test('assistant has a real multi-turn conversational path separate from task planning', () => {
  const start = assistant.indexOf('function chatAssistant(message)');
  const end = assistant.indexOf('function createAssistantSession(message)', start);
  assert.ok(start >= 0 && end > start, 'assistant chat handler exists');
  const chat = assistant.slice(start, end);
  assert.match(chat, /classifyTurn/);
  assert.match(chat, /aiGenerate\(/);
  assert.match(chat, /messages: s\.messages\.slice\(-12\)/);
  assert.match(chat, /لا تنشئ مهاماً ولا تنفذ أدوات/);
  assert.doesNotMatch(chat, /executeLedgerEntry|processProposals|executeAssistant/);
  assert.match(api, /path === '\/api\/assistant\/chat'/);
  assert.match(appSource, /\/api\/assistant\/chat/);
  assert.match(appSource, /s\.chatMode===true/);
});
test('assistant sends normal conversation turns to chat, but keeps explicit requests in planner', () => {
  assert.match(appSource, /turn\.kind==='request'\?'\/api\/assistant\/start':'\/api\/assistant\/chat'/);
});


test('cloud monitor follows the active background worker and exposes review states', () => {
  const ui = fs.readFileSync('office/standalone-ui.part.js', 'utf8');
  assert.match(ui, /\/data\/asset-status\.json/, 'the monitor reads the committed report');
  assert.doesNotMatch(ui, /https:\/\/api\.github\.com/, 'no GitHub API call from the browser');
  const collector = fs.readFileSync('scripts/asset_status_report.py', 'utf8');
  assert.match(collector, /office-ai-task-worker-scheduled\.yml\/runs\?per_page=100/, 'the server collector follows the active scheduled worker');
  assert.doesNotMatch(collector, /office-ai-worker-background/);
  assert.doesNotMatch(ui, /actions\/workflows\/office-ai-task-worker-scheduled\.yml\/runs/);
  assert.match(ui, /needs_review: 0/);
  assert.match(ui, /counts\.running\+\+/);
  assert.match(ui, /counts\.needs_review\+\+/);
  assert.match(ui, /result\.taskStatus/);
});

test('Office scheduler self-heal can enable only the named safe cron workflows', () => {
  const workflow = fs.readFileSync('.github/workflows/office-scheduler-self-heal.yml', 'utf8');
  assert.match(workflow, /workflow_run:.*\r?\n\s*workflows:[\s\S]*Office decision policy tests/);
  for (const name of ['Repo security tests', 'Workflow YAML check', '🚀 Deploy to GitHub Pages', 'Deploy Cloudflare workers', 'MDM1 Office — AI task worker (15-minute schedule)', 'MDM1 Office — Task queue runner (15-minute schedule, fail-closed)', 'Office night shift', 'Office shift (background studies)', 'MDM1 asset monitor (read-only)', 'MDM1 Office — Security headers auditor']) assert.ok(workflow.includes("- '" + name + "'"), name + ' failures must be monitored');
  assert.ok(workflow.includes("github.event.workflow_run.conclusion == 'failure'"));
  assert.ok(workflow.includes("github.event.workflow_run.name == 'Office decision policy tests'"));
  assert.match(workflow, /actions: write/);
  assert.ok(workflow.includes('select(.path =='), 'scheduler self-heal filters workflows by exact path');
  assert.ok(workflow.includes("cron: '*/10 * * * *'"), 'the watchdog must run every 10 minutes');
  assert.ok(workflow.includes('Cancel a stalled doctor agent without interrupting verification'));
  assert.ok(workflow.includes('[ "$age" -ge 1500 ]'));
  assert.ok(workflow.includes('Let the agent fix the scoped alerts'));
  assert.ok(workflow.includes('gh run cancel "$run_id" --repo "$REPO"'));
  assert.ok(workflow.includes('Recover missed scheduled worker ticks'));
  assert.ok(workflow.includes('ensure_recent_tick office-ai-task-worker-scheduled.yml 600'));
  assert.ok(workflow.includes('ensure_recent_tick office-task-queue-scheduled.yml 300'));
  assert.ok(workflow.includes('--limit 100 --json status,createdAt'));
  assert.ok(workflow.includes('dispatching a recovery tick'));
  assert.ok(workflow.includes('.github/workflows/office-scheduler-self-heal.yml'));
  assert.ok(workflow.includes('ensure_active ".github/workflows/office-scheduler-self-heal.yml"'));
  assert.ok(workflow.includes('.github/workflows/office-ai-task-worker-scheduled.yml'));
  assert.ok(workflow.includes('.github/workflows/office-night-shift.yml'));
  assert.ok(workflow.includes('.github/workflows/auto-fix-alerts.yml'));
  assert.ok(workflow.includes('.github/workflows/office-task-queue-scheduled.yml'));
  for (const name of ['office-shift.yml', 'office-asset-monitor.yml', 'office-security-audit.yml']) assert.ok(workflow.includes('.github/workflows/' + name));
  assert.ok(!workflow.includes('.github/workflows/office-web-push.yml'), 'self-heal must not enable scheduled external notifications');

  assert.ok(workflow.includes('actions/workflows/${id}/enable'));
  assert.ok(workflow.includes('"$after" != "active"'));
  assert.ok(workflow.includes('ensure_active ".github/workflows/office-ai-task-worker-scheduled.yml"'));
  assert.ok(workflow.includes('ensure_active ".github/workflows/office-task-queue-scheduled.yml"'));
  assert.ok(workflow.includes('ensure_active ".github/workflows/office-night-shift.yml"'));
  for (const name of ['office-shift.yml', 'office-asset-monitor.yml', 'office-security-audit.yml']) assert.ok(workflow.includes('ensure_active ".github/workflows/' + name + '"'));
  assert.ok(workflow.includes('ensure_active ".github/workflows/auto-fix-alerts.yml"'));
  assert.ok(workflow.includes('Check for failed Office workflows on this exact main commit'));
  assert.ok(workflow.includes('--commit "$TARGET_SHA" --status failure'));
  assert.ok(workflow.includes("github.event_name == 'workflow_dispatch'"));
  assert.ok(workflow.includes("steps.failures.outputs.failed == 'yes'"));
  assert.ok(workflow.includes('Deduplicate doctor dispatches for the same commit'));
  assert.ok(workflow.includes("steps.doctor_gate.outputs.dispatch == 'yes'"));
  assert.ok(workflow.includes('A doctor run is already queued or active for this commit.'));
  assert.ok(workflow.includes('group: mdm1-office-scheduler-recovery-${{ github.event.workflow_run.name || github.event_name }}'));
  assert.ok(workflow.includes('gh workflow run auto-fix-alerts.yml --repo "$GITHUB_REPOSITORY" --ref main'));

  assert.doesNotMatch(workflow, /--prune|secrets set|functions deploy/);
});
