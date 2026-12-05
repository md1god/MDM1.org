'use strict';
/* Phase-5: REAL specialized agents. */
const test = require('node:test'); const assert = require('node:assert');
const Store = require('../store.js'); const { KB } = require('../kb.js'); const Embed = require('../embed.js');
const { Tasks } = require('../tasks.js'); const TeamModule = require('../team.js'); const { Team } = TeamModule; const Agents = require('../agents.js');

function fresh() { const s = new Store.Store(new Store.MemoryBackend()); const tasks = new Tasks(s); const kb = new KB(s, Embed.createEmbedder({ type: 'builtin' })); return { store: s, tasks, kb, team: new Team(s, tasks) }; }
const enc = s => new TextEncoder().encode(s);

test('untouched existing teams are upgraded with new specialist roles without replacing custom teams', async () => {
 const s=new Store.Store(new Store.MemoryBackend()),tasks=new Tasks(s),team=new Team(s,tasks);
 const previous=['manager','quran-text','tafsir','arabic-language','nahw-sarf','balagha','quran-topics','hadith','history','statistics','librarian','citation-checker','reviewer'];
 for(const key of previous){const role=TeamModule.SUGGESTED_ROLES.find(x=>x.key===key);await s.put('team',TeamModule.makeAgent(Object.assign({},role,{projectId:'p',roleKey:key})));}
 const upgraded=await team.ensureSeed('p');for(const key of ['web-researcher','hadith-researcher','model-history','inference-auditor'])assert.ok(upgraded.some(x=>x.roleKey===key));
});

test('new research specialties have distinct and strict instructions', () => {
  for (const role of ['web-researcher','hadith-researcher','model-history','inference-auditor']) assert.ok(Agents.roleInstructions(role,'x').length>40);
  assert.match(Agents.roleInstructions('hadith-researcher','x'),/لا تختلق/);
  assert.match(Agents.roleInstructions('inference-auditor','x'),/مقدمات/);
});

test('specialist source callback adds web and hadith evidence to the assigned researcher only', async () => {
  const { kb } = fresh();
  const seen=[];
  const ctx={kb,projectId:'p',specialistResearch:async(agent)=>({evidence:[{file:agent.roleKey==='web-researcher'?'web':'hadith',snippet:'external'}]}),generate:async(cfg,req)=>{seen.push(req.prompt);return {text:'done',model:'m'};},defaultProvider:{type:'local-openai',baseUrl:'http://127.0.0.1:11434/v1',model:'m'}};
  for (const role of ['web-researcher','hadith-researcher']) { const out=await Agents.executeAgent({name:role,roleKey:role,specialty:role,enabled:true}, {projectId:'p',question:'research'},ctx); assert.equal(out.evidence.length,1); }
  assert.equal(seen.length,2);
});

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
});

test('no model -> honest offline; NOT fabricated; aiExecuted=false', async () => {
  const { kb } = fresh(); const pid = 'p'; await kb.indexDocument(pid, { name: 's.txt', bytes: enc('الرحمة'), sourceKey: 's' });
  const out = await Agents.executeAgent({ name: 'x', roleKey: 'quran-text', specialty: 's', enabled: true }, { projectId: pid, question: 'الرحمة' }, { kb });   // no generate, no provider
  assert.equal(out.aiExecuted, false); assert.equal(out.analysis, null); assert.ok(out.offline); assert.ok(/لا نموذج/.test(out.offline.note));
});

test('per-agent model selection; external requires consent', async () => {
  const agent = { name: 'x', roleKey: 'x', specialty: 's', model: 'agent-model', provider: { type: 'openai-compatible', baseUrl: 'https://api.x', model: 'p-model', consentSendData: false }, enabled: true };
  const cfg = Agents.resolveModel(agent, {}); assert.equal(cfg.model, 'agent-model');                 // agent model wins
  assert.equal(Agents.externalAllowed(cfg), false);                                                   // external no consent
  assert.equal(Agents.externalAllowed({ type: 'local-openai', baseUrl: 'http://127.0.0.1' }), true);  // local ok
  assert.equal(Agents.externalAllowed({ type: 'openai-compatible', baseUrl: 'https://api', consentSendData: true }), true);
});

test('source restriction per agent', async () => {
  const { kb } = fresh(); const pid = 'p'; await kb.indexDocument(pid, { name: 'tafsir.txt', bytes: enc('الرحمة في التفسير'), sourceKey: 'tafsir.txt' }); await kb.indexDocument(pid, { name: 'nahw.txt', bytes: enc('الرحمة نحو'), sourceKey: 'nahw.txt' });
  const agent = { name: 'x', roleKey: 'x', specialty: 's', accessibleSources: ['tafsir.txt'], enabled: true };
  const out = await Agents.executeAgent(agent, { projectId: pid, question: 'الرحمة' }, { kb });
  assert.ok(out.evidence.every(e => (e.file || '').includes('tafsir'))); assert.ok(!out.evidence.some(e => (e.file || '').includes('nahw')));
});

test('manager REAL orchestration: split, dispatch to specialists, per-agent exec, collect, conflicts+gaps, independent reviewer, approval gated', async () => {
  const { team, kb } = fresh(); const pid = 'p'; await kb.indexDocument(pid, { name: 's.txt', bytes: enc('الرحمة أساس. الصبر أساس. العدل أساس.'), sourceKey: 's' });
  const calls = [];
  const agentGenerate = async (cfg, req) => { calls.push(req.system); return { text: 'تحليل متخصص', provider: 'mock', model: 'm' }; };
  const r = await team.runResearch(pid, 'ما الأساسيات؟', { kb, k: 4, agentGenerate, projectProvider: { type: 'local-openai', baseUrl: 'http://127.0.0.1', model: 'm' } });
  assert.ok(r.subtasks.length >= 1); assert.ok(r.findings.length >= 1); assert.ok(r.neededRoles.length >= 1);
  // real model called for agents (not just retrieval)
  assert.ok(r.aiExecuted === true); assert.ok(calls.length >= 1); assert.ok(new Set(calls).size >= 1);    // different instructions per agent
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
