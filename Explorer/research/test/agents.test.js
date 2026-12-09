'use strict';
/* Phase-5: REAL specialized agents. */
const test = require('node:test'); const assert = require('node:assert');
const Store = require('../store.js'); const { KB } = require('../kb.js'); const Embed = require('../embed.js');
const { Tasks } = require('../tasks.js'); const { Team } = require('../team.js'); const Agents = require('../agents.js'); const Research = require('../research.js');

function fresh() { const s = new Store.Store(new Store.MemoryBackend()); const tasks = new Tasks(s); const kb = new KB(s, Embed.createEmbedder({ type: 'builtin' })); return { store: s, tasks, kb, team: new Team(s, tasks) }; }
const enc = s => new TextEncoder().encode(s);

test('every agent has own instructions; specialties are NOT just renames; not one shared instruction', () => {
  const roles = ['quran-text', 'tafsir', 'nahw-sarf', 'hadith', 'history', 'statistics', 'librarian', 'citation-checker', 'reviewer', 'manager'];
  const instrs = roles.map(r => Agents.roleInstructions(r, 'x'));
  assert.ok(new Set(instrs).size === instrs.length, 'unique instructions per role');
  assert.notEqual(Agents.roleInstructions('nahw-sarf', 'x'), Agents.roleInstructions('hadith', 'x'));
  assert.ok(/النص القرآني الأصلي/.test(Agents.roleInstructions('quran-text', 'x')));
  assert.ok(/درجة/.test(Agents.roleInstructions('hadith', 'x')));
});

test('real model call per agent when model enabled; agent-specific instructions sent', async () => {
  const { kb } = fresh(); const pid = 'p'; await kb.indexDocument(pid, { name: 's.txt', bytes: enc('الرحمة أساس'), sourceKey: 's' });
  const calls = [];
  const ctx = { kb, projectId: pid, generate: async (cfg, req) => { calls.push({ cfg, req }); return { text: 'تحليل وكيل', provider: 'mock', model: cfg.model || 'm' }; }, defaultProvider: { type: 'local-openai', baseUrl: 'http://127.0.0.1:11434/v1', model: 'm' } };
  const agent = { name: 'باحث نحو', roleKey: 'nahw-sarf', specialty: 'النحو', instructions: 'INSTRUCTIONS-NAHW', permissions: { read: true }, tools: ['kb.search'], accessibleSources: ['project-kb'], outputFormat: 'md', handoff: 'manager', enabled: true };
  const out = await Agents.executeAgent(agent, { id: 't', projectId: pid, question: 'ما معنى الرحمة؟' }, ctx);
  assert.equal(out.aiExecuted, true); assert.equal(out.analysis, 'تحليل وكيل'); assert.equal(calls.length, 1); assert.equal(calls[0].req.system, 'INSTRUCTIONS-NAHW');   // own instructions
  assert.ok(out.evidence.length >= 1); assert.equal(out.status, 'succeeded'); assert.equal(out.handoff.to, 'manager');
  assert.ok(out.lenses.some(lens => lens.key === 'critical'));
  assert.ok(calls[0].req.prompt.includes('عدسات استكشاف ملائمة للأدلة'));
});

test('no model -> honest offline; NOT fabricated; aiExecuted=false', async () => {
  const { kb } = fresh(); const pid = 'p'; await kb.indexDocument(pid, { name: 's.txt', bytes: enc('الرحمة'), sourceKey: 's' });
  const out = await Agents.executeAgent({ name: 'x', roleKey: 'quran-text', specialty: 's', enabled: true }, { projectId: pid, question: 'الرحمة' }, { kb });   // no generate, no provider
  assert.equal(out.aiExecuted, false); assert.equal(out.analysis, null); assert.ok(out.offline); assert.ok(/لا نموذج/.test(out.offline.note));
});

test('per-agent model selection; external requires consent', async () => {
  const agent = { name: 'x', roleKey: 'x', specialty: 's', model: 'agent-model', provider: { type: 'openai-compatible', baseUrl: 'https://api.x', model: 'p-model', consentSendData: false }, enabled: true };
  const cfg = Agents.resolveModel(agent, {}); assert.equal(cfg.model, 'agent-model');                 // agent model wins
  assert.equal(Agents.externalAllowed(cfg, { permissions: { externalSend: true } }), false);          // provider consent missing
  assert.equal(Agents.externalAllowed({ type: 'local-openai', baseUrl: 'http://127.0.0.1' }), true);  // local ok
  const external = { type: 'openai-compatible', baseUrl: 'https://api', consentSendData: true };
  assert.equal(Agents.externalAllowed(external, { permissions: { externalSend: false } }), false);    // agent permission missing
  assert.equal(Agents.externalAllowed(external, { permissions: { externalSend: true } }), true);      // both gates granted
});

test('agent read permission and tool allowlist prevent KB access', async () => {
  const { kb } = fresh(); const pid = 'p';
  await kb.indexDocument(pid, { name: 'private.txt', bytes: enc('معلومة خاصة'), sourceKey: 'private.txt' });
  let searches = 0;
  const guardedKb = { search: async (...args) => { searches++; return kb.search(...args); } };
  const noRead = await Agents.executeAgent(
    { name: 'no-read', permissions: { read: false, externalSend: false }, tools: ['kb.search'], enabled: true },
    { projectId: pid, question: 'معلومة' }, { kb: guardedKb }
  );
  assert.equal(searches, 0);
  assert.deepEqual(noRead.evidence, []);
  assert.equal(noRead.aiExecuted, false);

  const noTool = await Agents.executeAgent(
    { name: 'no-search-tool', permissions: { read: true }, tools: [], enabled: true },
    { projectId: pid, question: 'معلومة' }, { kb: guardedKb }
  );
  assert.equal(searches, 0);
  assert.deepEqual(noTool.evidence, []);
});

test('external model call requires both provider consent and agent externalSend permission', async () => {
  let calls = 0;
  const cfg = { type: 'openai-compatible', baseUrl: 'https://api.example', model: 'remote', consentSendData: true };
  const ctx = { generate: async () => { calls++; return { text: 'sent' }; }, defaultProvider: cfg };
  const out = await Agents.executeAgent(
    { name: 'restricted', permissions: { read: true, externalSend: false }, tools: [], enabled: true },
    { projectId: 'p', question: 'test' }, ctx
  );
  assert.equal(calls, 0);
  assert.equal(out.error, 'external-consent-required');
});

test('source restriction per agent', async () => {
  const { kb } = fresh(); const pid = 'p'; await kb.indexDocument(pid, { name: 'tafsir.txt', bytes: enc('الرحمة في التفسير'), sourceKey: 'tafsir.txt' }); await kb.indexDocument(pid, { name: 'nahw.txt', bytes: enc('الرحمة نحو'), sourceKey: 'nahw.txt' });
  const agent = { name: 'x', roleKey: 'x', specialty: 's', accessibleSources: ['tafsir.txt'], enabled: true };
  const out = await Agents.executeAgent(agent, { projectId: pid, question: 'الرحمة' }, { kb });
  assert.ok(out.evidence.every(e => (e.file || '').includes('tafsir'))); assert.ok(!out.evidence.some(e => (e.file || '').includes('nahw')));
  assert.ok(out.lenses.every(lens => (lens.evidence || []).every(e => (e.file || '').includes('tafsir'))));
});

test('manager REAL orchestration: split, dispatch to specialists, per-agent exec, collect, conflicts+gaps, independent reviewer, approval gated', async () => {
  const { team, kb } = fresh(); const pid = 'p'; await kb.indexDocument(pid, { name: 's.txt', bytes: enc('الرحمة أساس. الصبر أساس. العدل أساس.'), sourceKey: 's' });
  const calls = [];
  const agentGenerate = async (cfg, req) => { calls.push(req.system); return { text: 'تحليل متخصص', provider: 'mock', model: 'm' }; };
  const r = await team.runResearch(pid, 'ما الأساسيات؟', { kb, k: 4, agentGenerate, projectProvider: { type: 'local-openai', baseUrl: 'http://127.0.0.1', model: 'm' } });
  assert.ok(r.subtasks.length >= 1); assert.ok(r.findings.length >= 1); assert.ok(r.neededRoles.length >= 1);
  // real model called for agents (not just retrieval)
  assert.ok(r.aiExecuted === true); assert.ok(calls.length >= 1); assert.ok(new Set(calls).size >= 2, 'agents must receive different instructions, not one shared string');
  // findings carry per-agent output + instructions + log
  const f = r.findings.find(x => x.agent); assert.ok(f && 'aiExecuted' in f && 'instructionsUsed' in f);
  // independent reviewer + approval only after review
  assert.ok(r.reviewer); assert.notEqual(r.reviewer, 'مدير البحث العلمي'); assert.ok('approved' in r.draft); assert.ok(r.draft.review);
  if (r.approved) assert.equal(r.draft.review.passed, true); else assert.ok(r.draft.approval.reasons !== undefined);
  // no fabricated AI result when no model
  assert.ok(r.findings.every(x => x.aiExecuted || x.offline || x.error !== undefined));
});

test('failed agent -> failed task, not fake success; retry; no fabricated finding', async () => {
  const { team, kb } = fresh(); const pid = 'p'; await kb.indexDocument(pid, { name: 's', bytes: enc('x'), sourceKey: 's' });
  const agentGenerate = async () => { throw new Error('model down'); };
  const r = await team.runResearch(pid, 'q?', { kb, k: 4, agentGenerate, projectProvider: { type: 'local-openai', baseUrl: 'http://127.0.0.1' } });
  assert.ok(r.findings.every(x => !x.analysis));                 // no fabricated output
  assert.ok(r.findings.some(x => x.aiExecuted === false));
  assert.equal(r.aiExecuted, false); assert.equal(r.approved, r.draft.approved);
});

test('specialist agent runs an evidence-gated lens query and receives its rule in the prompt', async () => {
  const evidence = {
    chunkId: 'agent-quran-1', file: 'quran.txt', kind: 'quran',
    text: 'نص مصدر قرآني محلي للاختبار.', snippet: 'نص مصدر قرآني محلي للاختبار.', score: 0.9
  };
  const kb = {
    search: async () => [evidence],
    listChunks: async () => [{ id: evidence.chunkId, file: evidence.file, kind: 'quran', text: evidence.text }]
  };
  let prompt = '';
  const out = await Agents.executeAgent({
    name: 'باحث النص', roleKey: 'quran-text', specialty: 'النص القرآني',
    instructions: 'تعليمات الاختبار', enabled: true, accessibleSources: ['project-kb']
  }, { projectId: 'lens-agent', question: 'ما تفسير الآية؟' }, {
    kb, quranReferences: [{ surah_number: 1, ayah_number: 1 }],
    defaultProvider: { type: 'local-openai', baseUrl: 'http://127.0.0.1:11434/v1', model: 'm' },
    generate: async (_cfg, req) => { prompt = req.prompt; return { text: 'تحليل تجريبي' }; }
  });
  assert.ok(out.lenses.some((lens) => lens.key === 'literal' && lens.status === 'applied'));
  assert.ok(out.evidence.some((item) => item.file === 'quran.txt'));
  assert.match(prompt, /الفهم الحرفي والظاهر/);
});

test('team draft retains evidence-gated lenses proposed by its specialist agents', async () => {
  const { store, tasks } = fresh();
  const team = new Team(store, tasks);
  const evidence = {
    chunkId: 'team-quran-1', file: 'quran.txt', kind: 'quran',
    text: 'نص مصدر محلي للاختبار.', snippet: 'نص مصدر محلي للاختبار.', score: 0.9
  };
  const kb = {
    search: async () => [evidence],
    listChunks: async () => [{ id: evidence.chunkId, file: evidence.file, kind: 'quran', text: evidence.text }]
  };
  const result = await team.runResearch('lens-project', 'ما تفسير الآية؟', {
    kb, k: 3,
    agentGenerate: async () => ({ text: 'تحليل مختص', provider: 'mock', model: 'agent-model' }),
    projectProvider: { type: 'local-openai', baseUrl: 'http://127.0.0.1:11434/v1', model: 'agent-model' }
  });
  assert.ok(result.draft.agentLenses.length > 0);
  assert.ok(result.draft.lenses.some((lens) => !!lens.agent));
  assert.ok(result.draft.agentLenses.every((lens) => lens.agent));
});

test('research exposes evidence-gated lens planning to agent runtime', () => {
  const lenses = Research.suggestLenses('ما معنى الرحمة؟', [{ file: 's.txt', text: 'الرحمة أساس' }], [], 1);
  assert.ok(lenses.some((lens) => lens.key === 'critical'));
});
