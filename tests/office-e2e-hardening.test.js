'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const OFFICE = path.join(__dirname, '..', 'office');
const PARTS = [
  'decision-policy.js', 'conversation-intelligence.js', 'autopilot-engine.js', 'vault-gate.js',
  'standalone-core.part.js', 'standalone-model.part.js', 'standalone-domain.part.js',
  'standalone-api.part.js', 'standalone-autopilot.part.js', 'standalone-promo.part.js',
  'standalone-shift.part.js', 'standalone-revenue.part.js', 'standalone-engine.part.js',
  'standalone-ui.part.js'
];
const SOURCE = PARTS.map((p) => fs.readFileSync(path.join(OFFICE, p), 'utf8')).join('\n');
const AGENTS = JSON.parse(fs.readFileSync(path.join(OFFICE, 'data.json'), 'utf8')).agents;

function storage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear()
  };
}

function element() {
  return {
    style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    children: [], childNodes: [], attributes: {},
    appendChild(c) { this.children.push(c); return c; }, removeChild() {}, remove() {}, insertBefore(c) { return c; },
    setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
    addEventListener() {}, removeEventListener() {}, click() {}, focus() {}, blur() {},
    querySelector() { return null; }, querySelectorAll() { return []; }, insertAdjacentHTML() {},
    innerHTML: '', textContent: '', innerText: '', value: '', checked: false, disabled: false,
    getBoundingClientRect() { return { width: 0, height: 0, top: 0, left: 0 }; },
    closest() { return null; }, contains() { return false; }
  };
}

/* Loads the real Office bundle with a DOM-shaped sandbox. Network is disabled
   unless a test supplies a narrow fixture, so no task can silently call a model
   or a live endpoint and report an invented result. */
function loadOffice(options) {
  options = options || {};
  const sb = {};
  sb.globalThis = sb;
  sb.console = console;
  sb.setTimeout = () => 0;
  sb.clearTimeout = () => {};
  sb.setInterval = () => 0;
  sb.clearInterval = () => {};
  sb.crypto = webcrypto;
  sb.btoa = (s) => Buffer.from(s, 'binary').toString('base64');
  sb.atob = (s) => Buffer.from(s, 'base64').toString('binary');
  sb.TextEncoder = TextEncoder;
  sb.TextDecoder = TextDecoder;
  sb.URL = URL;
  sb.URLSearchParams = URLSearchParams;
  sb.Blob = class {};
  sb.File = class {};
  const FakeResponse = class {
    constructor(body, init) {
      this._body = body;
      this.status = (init && init.status) || 200;
      this.ok = this.status >= 200 && this.status < 400;
    }
    text() { return Promise.resolve(String(this._body)); }
    json() { return Promise.resolve(JSON.parse(this._body)); }
  };
  sb.Response = FakeResponse;
  sb.Headers = class {};
  sb.Request = class {};
  sb.AbortController = class { constructor() { this.signal = {}; } abort() {} };
  sb.DOMException = class extends Error {};
  sb.localStorage = storage();
  sb.sessionStorage = storage();
  sb.location = {
    href: 'https://mdm1.org/office/', origin: 'https://mdm1.org', hostname: 'mdm1.org',
    pathname: '/office/', search: '', hash: '', reload() {}
  };
  sb.navigator = {
    userAgent: 'node', language: 'ar', languages: ['ar', 'en'], onLine: true,
    serviceWorker: { controller: null, getRegistration: () => Promise.resolve(null), register: () => Promise.resolve(null) }
  };
  sb.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  sb.getComputedStyle = () => ({ getPropertyValue: () => '' });
  sb.MutationObserver = class { observe() {} disconnect() {} };
  sb.IntersectionObserver = class { observe() {} disconnect() {} };
  sb.ResizeObserver = class { observe() {} disconnect() {} };
  sb.Image = class {};
  sb.fetch = options.fetchImpl
    ? ((url, init) => options.fetchImpl(url, init, FakeResponse))
    : (() => Promise.reject(new Error('network disabled in test harness')));
  sb.addEventListener = () => {};
  sb.removeEventListener = () => {};
  sb.dispatchEvent = () => true;
  sb.OFFICE_CONFIG = { storageKey: 'mdm1_office_test', relayUrl: 'https://relay.invalid', auth: { publishableKey: 'pk' } };
  sb.MDM1Auth = {
    status: () => ({ googleReady: false, signedIn: false }),
    requireGoogle: () => Promise.reject(new Error('auth disabled in test harness'))
  };
  sb.document = {
    readyState: 'loading', visibilityState: 'hidden', title: '',
    body: element(), head: element(), documentElement: element(),
    createElement: () => element(), createElementNS: () => element(), createTextNode: () => element(),
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true,
    execCommand: () => false, cookie: ''
  };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(SOURCE, sb, { filename: 'office-bundle.js' });
  const Office = sb.window.MDM1Office;
  Office.data.agents = AGENTS.map((a) => ({ ...a }));
  return Office;
}

let seq = 0;
function addTask(Office, fields) {
  const task = Object.assign({
    id: 'test-' + (++seq),
    status: 'queued',
    createdAt: new Date().toISOString(),
    description: ''
  }, fields);
  Office.state.tasks.push(task);
  return task;
}

async function runLocal(Office, fields) {
  const task = addTask(Office, fields);
  const returned = await Office.tasks.runLocal(task.id);
  return { task, returned };
}

test('cloud monitor counts needs_review separately from manager-approved work', () => {
  const O = loadOffice();
  const counts = O.queueDiagnostics.summarize([
    { status: 'pending' },
    { status: 'running' },
    { status: 'done', result: { taskStatus: 'needs_review' } },
    { status: 'done', result: { taskStatus: 'done' } },
    { status: 'failed' },
    { status: 'error' }
  ]);
  assert.equal(JSON.stringify(counts), JSON.stringify({ pending: 1, running: 1, needs_review: 1, done: 1, failed: 2, total: 6 }));
});

test('a finished worker result is imported once and cannot be overwritten by a late failure', () => {
  const O = loadOffice();
  const task = addTask(O, {
    id: 'test-queue-import', agentId: 'accountant', title: 'تقرير مالي من دفتر القيود',
    status: 'working', executionMode: 'cloud'
  });
  const done = [{
    id: 'q-import-1', task_ref: task.id, status: 'done',
    result: {
      taskStatus: 'needs_review', text: 'نتيجة قابلة للمراجعة من العامل',
      provider: 'groq', model: 'free-model', completedAt: '2026-11-30T10:00:00.000Z'
    }
  }];
  assert.equal(O.queueDiagnostics.apply(done), 1);
  assert.equal(task.status, 'needs_review');
  assert.equal(task.meta.queueId, 'q-import-1');
  assert.equal(task.meta.provider, 'groq');
  assert.equal(task.meta.model, 'free-model');
  assert.equal(task.meta.completedAt, '2026-11-30T10:00:00.000Z');

  const lateFailure = [{ id: 'q-import-2', task_ref: task.id, status: 'failed', result: { error: 'timeout' } }];
  assert.equal(O.queueDiagnostics.apply(lateFailure), 0, 'terminal tasks must not regress');
  assert.equal(task.status, 'needs_review');
  assert.equal(task.result, 'نتيجة قابلة للمراجعة من العامل');
  assert.equal(task.meta.queueId, 'q-import-1');
});

test('cloud_pending tasks are reconciled with the durable queue or safely released', () => {
  const O = loadOffice();
  const old = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const adopted = addTask(O, {
    id: 'test-recover-adopt', agentId: 'general-manager', title: 'مهمة عامة',
    status: 'working', executionMode: 'cloud_pending', createdAt: old, updatedAt: old
  });
  const released = addTask(O, {
    id: 'test-recover-release', agentId: 'general-manager', title: 'مهمة عامة أخرى',
    status: 'queued', executionMode: 'cloud_pending', createdAt: old, updatedAt: old
  });
  const unavailable = O.queueDiagnostics.recoverPending([], false, {
    getTasks: () => [released],
    saveState: () => {},
    startLocal: () => { throw new Error('must not start local work while queue is unavailable'); }
  });
  assert.equal(unavailable, 0, 'a failed queue read must not trigger a duplicate local run');
  assert.equal(released.executionMode, 'cloud_pending');

  let localStarts = 0;
  const recovered = O.queueDiagnostics.recoverPending([
    { id: 'q-recover-1', task_ref: adopted.id, created_at: '2026-11-30T09:00:00.000Z' }
  ], true, {
    getTasks: () => [adopted, released],
    saveState: () => {},
    startLocal: () => { localStarts++; }
  });
  assert.equal(recovered, 2);
  assert.equal(localStarts, 1, 'only the verified-absent task is released to the local runner');
  assert.equal(adopted.executionMode, 'cloud');
  assert.equal(adopted.cloudQueueId, 'q-recover-1');
  assert.equal(released.executionMode, 'local');
  assert.equal(released.cloudQueueError, 'cloud_enqueue_incomplete');
});

test('real company tasks route to local execution when they require browser-owned data', () => {
  const O = loadOffice();
  const cases = [
    ['web-research-team', 'اكتب مسودة عامة للتحسين', 'cloud'],
    ['web-research-team', 'دراسة السوق والمنافسين', 'local'],
    ['web-research-team', 'تقييم فرصة منتج جديد', 'local'],
    ['accountant', 'تقرير مالي من دفتر القيود', 'local'],
    ['accountant', 'تدقيق فواتير الموردين', 'local'],
    ['hr-manager', 'تقرير عبء العمل وملفات الموظفين', 'local'],
    ['ai-trainer', 'خطة تدريب وتحديث مهارات الموظف', 'local'],
    ['security-officer', 'فحص الأسرار والمفاتيح', 'local'],
    ['security-officer', 'مراجعة صلاحيات الموظفين', 'local'],
    ['security-officer', 'مراجعة أمان Webhook', 'local'],
    ['auditors-experts-devs', 'مراجعة معمارية النظام', 'local'],
    ['auditors-experts-devs', 'فرز عيوب الإصدار', 'local'],
    ['marketing-lead', 'خطة الحملة التسويقية والميزانية', 'local'],
    ['marketing-lead', 'تقويم وجدول النشر', 'local'],
    ['marketing-lead', 'اكتب ثلاثة عناوين إعلانية عامة', 'cloud'],
    ['sales-customer-success', 'رسالة متابعة تسويقية للعميل سارة', 'local'],
    ['general-manager', 'تقرير متابعة المهام وحالة الموظفين', 'local'],
    ['general-manager', 'تلخيص المحادثات الداخلية', 'local'],
    ['general-manager', 'لخص ملاحظة عامة بلا بيانات', 'cloud'],
    ['legal-advisor', 'مراجعة عقد الشركة وبنوده', 'local'],
    ['legal-advisor', 'اكتب مسودة إخلاء مسؤولية عامة', 'cloud']
  ];
  for (const [agentId, title, expected] of cases) {
    assert.equal(O.tasks.route({ agentId, title }), expected, agentId + ': ' + title);
  }
  assert.equal(O.tasks.route({ id: 'test-override', title: 'نص عادي', requiresLocalExecution: true }), 'local');
});

test('a stale remote snapshot cannot erase a saved result or its queue id', () => {
  const O = loadOffice();
  const local = [
    { id: 'sync-a', status: 'needs_review', result: 'نتيجة محفوظة', completedAt: '2026-11-30T10:00:00.000Z', cloudQueueId: 'q-a' },
    { id: 'sync-b', status: 'done', result: 'نتيجة أحدث', completedAt: '2026-11-30T11:00:00.000Z' },
    { id: 'sync-c', status: 'queued', cloudQueueId: 'q-c' }
  ];
  const remote = [
    { id: 'sync-a', status: 'queued' },
    { id: 'sync-b', status: 'done', result: 'نتيجة أقدم', completedAt: '2026-11-30T09:00:00.000Z' },
    { id: 'sync-c', status: 'working' }
  ];
  const merged = O.syncDiagnostics.mergeCloudTasks(local, remote);
  const a = merged.tasks.find((x) => x.id === 'sync-a');
  const b = merged.tasks.find((x) => x.id === 'sync-b');
  const c = merged.tasks.find((x) => x.id === 'sync-c');
  assert.equal(a.status, 'needs_review');
  assert.equal(a.result, 'نتيجة محفوظة');
  assert.equal(b.result, 'نتيجة أحدث');
  assert.equal(c.cloudQueueId, 'q-c');
  assert.equal(merged.keptLocal, 1);
  assert.equal(merged.updated, 1);
  assert.equal(merged.adopted, 1);
});

test('department runners produce reviewable local evidence without live business data', async (t) => {
  await t.test('executive brief reads the saved Office state only', async () => {
    const O = loadOffice();
    const { task } = await runLocal(O, {
      agentId: 'executive-assistant', title: 'موجز تنفيذي لمتابعة المهام'
    });
    assert.equal(task.status, 'done');
    assert.equal(task.toolEvidence.tool, 'manage_daily_brief');
    assert.match(task.result, /الموجز التنفيذي الداخلي/);
    assert.doesNotMatch(task.result, /أُرسل|تم الإرسال/);
  });

  await t.test('finance report uses the ledger as recorded and states its limits', async () => {
    const O = loadOffice();
    const { task } = await runLocal(O, {
      agentId: 'accountant', title: 'تقرير مالي من دفتر القيود'
    });
    assert.equal(task.status, 'done');
    assert.equal(task.toolEvidence.tool, 'generate_pnl_report');
    assert.equal(task.toolEvidence.entries, 0);
    assert.equal(task.toolEvidence.revenueUsd, 0);
    const report = O.state.exportContents[task.toolEvidence.report];
    assert.match(report, /لا توجد قيود مالية صالحة/);
    assert.match(report, /صافي الفرق ليس صافي ربح محاسبي/);
  });

  await t.test('HR workload report uses the real roster and task queue', async () => {
    const O = loadOffice();
    const { task } = await runLocal(O, {
      agentId: 'hr-manager', title: 'تقرير عبء العمل والموارد البشرية'
    });
    assert.equal(task.status, 'done');
    assert.equal(task.toolEvidence.tool, 'read_agent_profiles');
    assert.ok(task.toolEvidence.staffCount >= AGENTS.length);
    assert.ok(Array.isArray(task.toolEvidence.pressureFlags));
    assert.match(task.result, /لم يتم إنشاء موظفين/);
  });

  await t.test('security scan is reachable and reports metadata only', async () => {
    const O = loadOffice();
    const { task } = await runLocal(O, {
      agentId: 'security-officer', title: 'فحص الأسرار والمفاتيح'
    });
    assert.equal(task.status, 'done');
    assert.equal(task.toolEvidence.tool, 'secret_scan');
    assert.ok(task.toolEvidence.severityCounts);
    const report = O.state.exportContents[task.toolEvidence.report];
    assert.match(report, /لم تُضمّن أي قيمة سرية/);
    assert.doesNotMatch(report, /ghp_|gsk_|sk-or-/);
  });

  await t.test('developer code audit scans only sandbox files and executes no code', async () => {
    const O = loadOffice();
    O.state.sandboxFiles.push({ filename: 'fixture.js', content: 'const answer = 42;\n' });
    const { task } = await runLocal(O, {
      agentId: 'auditors-experts-devs', title: 'تدقيق الكود'
    });
    assert.equal(task.status, 'done');
    assert.equal(task.toolEvidence.tool, 'code_audit');
    assert.equal(task.toolEvidence.filesScanned, 1);
    assert.equal(task.toolEvidence.findingCount, 0);
    assert.match(task.result, /لم يُنفذ الكود/);
  });

  await t.test('CRM draft with no matched customer stays in review, with no message sent', async () => {
    const O = loadOffice();
    const { task } = await runLocal(O, {
      agentId: 'marketing-lead', title: 'مسودة تواصل للعميل'
    });
    assert.equal(task.status, 'needs_review');
    assert.equal(task.meta.tool, 'draft_ad_copy');
    assert.equal(task.meta.customerMatches, 0);
    assert.match(task.result, /حدّد اسم العميل أو معرّفه/);
  });

  await t.test('live-research intent uses the browser search adapter and records sources', async () => {
    const fetchImpl = (url, init, ResponseClass) => {
      if (/r\.jina\.ai\/http:\/\/html\.duckduckgo\.com/.test(String(url))) {
        return Promise.resolve(new ResponseClass(
          '[مصدر اختبار](https://example.com/market-report)\n\nنتيجة بحث حقيقية للاختبار وليست مقالة موسوعية.',
          { status: 200 }
        ));
      }
      if (/html\.duckduckgo\.com/.test(String(url))) {
        return Promise.reject(new Error('force the documented Jina reader fallback in this DOM-free test'));
      }
      return Promise.reject(new Error('unexpected network call: ' + String(url).slice(0, 80)));
    };
    const O = loadOffice({ fetchImpl });
    const { task } = await runLocal(O, {
      agentId: 'web-research-team', title: 'دراسة السوق والمنافسين', description: 'ابحث عن مصادر عامة'
    });
    assert.equal(task.researchMeta.live, true);
    assert.match(task.researchMeta.engine, /DuckDuckGo HTML\/Jina/);
    assert.equal(task.researchMeta.sources.length, 1);
    assert.match(task.researchMeta.sources[0].url, /example\.com\/market-report/);
    assert.equal(task.status, 'needs_review', 'no model key means no live answer may be invented');
  });

  await t.test('ordinary general task is not falsely reported as completed without a live model', async () => {
    const O = loadOffice();
    const { task } = await runLocal(O, {
      agentId: 'general-manager', title: 'لخص ملاحظة داخلية'
    });
    assert.equal(O.tasks.route(task), 'cloud');
    assert.equal(task.status, 'needs_review');
    assert.match(task.result, /غير حي/);
  });
});

test('OpenRouter credential check uses read-only GET /key and never reads the response body', async () => {
  let responseMode = '401';
  let bodyReads = 0;
  const calls = [];
  const O = loadOffice({
    fetchImpl: (url, init) => {
      calls.push({ url: String(url), init: init || {} });
      if (responseMode === 'network') return Promise.reject(new Error('network unavailable'));
      if (responseMode === '200') {
        return Promise.resolve({
          status: 200,
          ok: true,
          text() { bodyReads++; throw new Error('body must not be read'); },
          json() { bodyReads++; throw new Error('body must not be read'); }
        });
      }
      return Promise.resolve({
        status: 401,
        ok: false,
        text() { bodyReads++; throw new Error('body must not be read'); },
        json() { bodyReads++; throw new Error('body must not be read'); }
      });
    }
  });
  const verify = O.connectionDiagnostics.verifyOpenRouterKey;

  const missing = await verify('');
  assert.equal(missing.status, 'missing');
  assert.equal(calls.length, 0, 'missing credentials must not make a request');
  const secureBase = O.settings.openrouterBase;
  O.settings.openrouterBase = 'http://openrouter.invalid/api/v1';
  const insecure = await verify('fixture-key-not-real');
  assert.equal(insecure.status, 'insecure_endpoint');
  assert.equal(calls.length, 0, 'non-HTTPS endpoints must not receive the key');
  O.settings.openrouterBase = secureBase;

  const rejected = await verify('fixture-key-not-real');
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.httpStatus, 401);
  responseMode = '200';
  const accepted = await verify('fixture-key-not-real');
  assert.equal(accepted.status, 'accepted');
  assert.equal(accepted.httpStatus, 200);
  responseMode = 'network';
  const unavailable = await verify('fixture-key-not-real');
  assert.equal(unavailable.status, 'unavailable');
  assert.equal(bodyReads, 0, 'the helper must not inspect usage or other response data');
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.match(call.url, /\/key$/);
    assert.doesNotMatch(call.url, /chat\/completions/);
    assert.equal(call.init.method, 'GET');
    assert.equal(call.init.headers.authorization, 'Bearer fixture-key-not-real');
    assert.equal(call.init.body, undefined);
    assert.equal(call.init.cache, 'no-store');
  }

  const acceptedLabel = O.connectionStatusLabel('openrouter', true, accepted, null);
  assert.match(acceptedLabel, /مفتاح OpenRouter مقبول/);
  assert.match(acceptedLabel, /لم يرسل.*طلب توليد/);
  assert.doesNotMatch(acceptedLabel, /متصل|fixture-key-not-real/);
  assert.match(O.connectionStatusLabel('openrouter', true, { status: 'missing' }, null), /كتالوج OpenRouter عام/);
  assert.match(O.connectionStatusLabel('openrouter', true, rejected, null), /رفض المفتاح/);
  assert.match(O.connectionStatusLabel('openrouter', true, null, { ok: true, at: Date.now() }), /رد حي ناجح/);
  assert.match(O.connectionStatusLabel('openrouter', true, null, { ok: false, at: Date.now() }), /فشل نموذج الاختبار المحدد/);
});
