'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Research = require('../research.js');
const Tasks = require('../tasks.js');
const Agents = require('../agents.js');
const KB = require('../kb.js');
const Report = require('../report.js');

test('citation verifier accepts only a contiguous quotation from its source', () => {
  const source = { id: 'c1', file: 'tafsir.txt', text: 'قال الطبري في تفسير هذه الآية إن المعنى كذا.' };
  assert.equal(Research.verifyCitation({ chunkId: 'c1', snippet: 'في تفسير هذه الآية' }, { c1: source }).ok, true);
  const invented = Research.verifyCitation({ chunkId: 'c1', snippet: 'في تفسير هذه الآية معنى آخر' }, { c1: source });
  assert.equal(invented.ok, false);
  assert.ok(invented.issues.includes('quote-not-exact-in-source'));
});

test('citation verifier rejects empty quotations and Quran text supplied as a quote', () => {
  const quran = { id: 'q1', kind: 'quran', text: 'نص آية محفوظ كما هو' };
  assert.ok(Research.verifyCitation({ chunkId: 'q1', snippet: '' }, { q1: quran }).issues.includes('empty-quotation'));
  assert.ok(Research.verifyCitation({ chunkId: 'q1', snippet: 'نص آية محفوظ كما هو', quote: 'نص آية محفوظ كما هو' }, { q1: quran }).issues.includes('quran-reference-required'));
});

test('deterministic review is not labelled scholarly verified and evidence gaps block it', () => {
  const chunk = { id: 'c1', file: 'tafsir.txt', text: 'نص موثق.' };
  const result = { claims: [{ text: 'نص موثق.', category: Research.CATEGORY.TAFSIR_QUOTE, citations: [{ chunkId: 'c1', snippet: 'نص موثق.' }] }], missing: [] };
  const review = Research.criticalReview(result, { c1: chunk });
  assert.equal(review.passed, true);
  assert.equal(review.verified, false);
  assert.equal(review.citationsVerified, true);
  result.missing = ['سؤال فرعي بلا دليل'];
  assert.equal(Research.criticalReview(result, { c1: chunk }).passed, false);
});

test('task with no AI execution is never marked succeeded', async () => {
  const records = new Map();
  const store = {
    put: async (table, value) => { records.set(table + ':' + value.id, value); return value; },
    get: async (table, id) => records.get(table + ':' + id) || null,
    byProject: async () => [],
    del: async (table, id) => records.delete(table + ':' + id)
  };
  const tasks = new Tasks.Tasks(store);
  const task = await tasks.create({ projectId: 'p1', title: 'no model' });
  const result = await tasks.run(task.id, async () => ({ status: 'not_executed', note: 'no model' }));
  assert.equal(result.status, 'not_executed');
  assert.notEqual(result.status, 'succeeded');
});

test('agent without configured model reports not_executed', async () => {
  const agent = { name: 'باحث', roleKey: 'tafsir', specialty: 'تفسير', enabled: true, accessibleSources: ['project-kb'], permissions: {} };
  const result = await Agents.executeAgent(agent, { id: 't1', projectId: 'p1', question: 'سؤال' }, { kb: { search: async () => [] } });
  assert.equal(result.aiExecuted, false);
  assert.equal(result.status, 'not_executed');
});

test('Quran original files are excluded from generic KB chunking, while tafsir remains indexable', () => {
  const kb = new KB.KB({ byProject: async () => [] });
  assert.equal(kb.isQuranFile('The Quran.html'), true);
  assert.equal(kb.isQuranFile('المصحف الشريف.html'), true);
  assert.equal(kb.isQuranFile('Tafsir al-Quran volume 1.pdf'), false);
  assert.equal(kb.isQuranFile('تفسير القرآن.pdf'), false);
});

test('agents receive Quran references without Quran verse text', async () => {
  let capturedPrompt = '';
  const agent = { name: 'باحث', roleKey: 'tafsir', specialty: 'تفسير', enabled: true, accessibleSources: ['project-kb'], permissions: {} };
  const result = await Agents.executeAgent(agent, { id: 't2', projectId: 'p1', question: 'السؤال' }, {
    kb: { search: async () => [] },
    defaultProvider: { type: 'local-openai', baseUrl: 'http://localhost:1234/v1', model: 'writer-model' },
    quranReferences: [{ surah_name: 'البقرة', surah_number: 2, ayah_number: 255 }],
    generate: async (cfg, req) => { capturedPrompt = req.prompt; return { text: 'تحليل', provider: 'local-openai', model: 'writer-model' }; }
  });
  assert.equal(result.aiExecuted, true);
  assert.match(capturedPrompt, /سورة البقرة \(2\):255/);
  assert.match(capturedPrompt, /لا تكتب نص أي آية/);
  assert.doesNotMatch(capturedPrompt, /نص الآية المحفوظة/);
});

test('reports render Quran verses from corpus data but suppress unverified model analysis', () => {
  const result = {
    projectId: 'p1', question: 'سؤال', scope: { question: 'سؤال' }, type: 'بحث', mode: 'hybrid',
    evidence: [], claims: [], conflicts: [], limitations: [], confidence: 0,
    modelAnalysis: { text: 'ادعاء غير مدقق', status: 'unverified', displayable: false },
    quranVerses: [{ surah_number: 2, surah_name: 'البقرة', ayah_number: 255, text: 'نص الآية من المصحف المحلي' }]
  };
  const report = Report.buildReport(result, {});
  assert.equal(report.analysis, '');
  assert.equal(report.quranVerses[0].text, 'نص الآية من المصحف المحلي');
  assert.match(Report.renderMarkdown(report), /نص الآية من المصحف المحلي/);
  assert.doesNotMatch(Report.renderMarkdown(report), /ادعاء غير مدقق/);
});
