'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const CM = require('../constraint-matcher.js');
const Discovery = require('../discovery-orchestrator.js');
const Report = require('../discovery-report.js');

const scope = { note: 'ن', ayahs: [{ surah_number: 28, ayah_number: 9, text: 'نص' }, { surah_number: 28, ayah_number: 8, text: 'نص آخر' }] };
const evidence = [
  { id: 'e1', kind: 'external-source', source: 'a.example', unverifiedExternal: true, text: 'x' },
  { id: 'e2', kind: 'project-source', source: 'b.example', text: 'y' }
];
const indexes = { refs: { '28:9': true, '28:8': true }, evidence: { e1: true, e2: true } };
function profile(id, family) { return { id, family, type: 'openai-compatible', baseUrl: 'https://' + id + '.invalid/v1', model: id, consentSendData: true, enabled: true }; }

test('constraints must cite refs that exist in the supplied ayahs; invented refs and duplicate ids are rejected', () => {
  const out = CM.validateConstraints({ constraints: [
    { id: 'K1', text: 'قيد أول', type: 'identity', ayahRefs: ['28:9'] },
    { id: 'K2', text: 'قيد بآية مختلقة', type: 'number', ayahRefs: ['99:1'] },
    { id: 'K1', text: 'معرّف مكرر', ayahRefs: ['28:8'] },
    { id: 'K3', text: 'بلا آيات', ayahRefs: [] }, null
  ] }, indexes, 20);
  assert.equal(out.constraints.length, 1);
  assert.equal(out.rejected, 4);
});

test('matches must reference known constraints and known evidence; strong/partial need evidence ids', () => {
  const cs = [{ id: 'K1', text: 'a', type: 'identity', ayahRefs: ['28:9'] }];
  const out = CM.validateMatches({ matches: [
    { constraintId: 'K1', candidate: 'س', evidenceIds: ['e2'], fit: 'strong', reason: 'r' },
    { constraintId: 'K9', candidate: 'س', evidenceIds: ['e2'], fit: 'strong' },
    { constraintId: 'K1', candidate: 'س', evidenceIds: ['zzz'], fit: 'strong' },
    { constraintId: 'K1', candidate: 'س', evidenceIds: [], fit: 'partial' }
  ], unmatched: ['K1', 'K7'] }, cs, indexes, 80);
  assert.equal(out.matches.length, 1);
  assert.equal(out.rejected, 3);
  assert.deepEqual(out.unmatched, ['K1']);
});

test('scoring never calls a one-or-two-constraint match convincing, and surfaces an equally good alternative', () => {
  const cs = ['K1', 'K2', 'K3', 'K4'].map((id) => ({ id, text: id, type: 'attribute', ayahRefs: ['28:9'] }));
  const packet = { evidence: [{ id: 'e1', source: 'a.example', unverifiedExternal: true }, { id: 'e2', source: 'b.example' }] };
  const main = [{ constraintId: 'K1', candidate: 'رمسيس', evidenceIds: ['e1'], fit: 'strong' }, { constraintId: 'K2', candidate: 'رمسيس', evidenceIds: ['e1'], fit: 'strong' }];
  const alt = [{ constraintId: 'K1', candidate: 'آخر', evidenceIds: ['e2'], fit: 'strong' }, { constraintId: 'K2', candidate: 'آخر', evidenceIds: ['e2'], fit: 'strong' }];
  const t = CM.score(cs, main, alt, packet);
  assert.equal(t.candidates[0].strong, 2);
  assert.equal(t.candidates[0].coincidenceRisk, 'high');
  assert.equal(t.candidates[0].unmatched, 2);
  assert.ok(t.warnings.some((w) => /بديل/.test(w)));
  assert.match(t.note, /لا يعني التطابق الإثبات/);
});

test('orchestrator runs extractor, matcher and adversary across families and the report carries the table', async () => {
  const profiles = [profile('a', 'fam-a'), profile('b', 'fam-b'), profile('c', 'fam-c')];
  const seen = {};
  const generate = async (p, req) => {
    const prompt = req.prompt;
    if (prompt.includes('أنت مستخرج قيود')) { seen.extractor = p.id; return { text: JSON.stringify({ constraints: [{ id: 'K1', text: 'قيد', type: 'identity', ayahRefs: ['28:9'] }, { id: 'K2', text: 'قيد ثان', type: 'relation', ayahRefs: ['28:8'] }] }), provider: 'p', model: p.model }; }
    if (prompt.includes('أنت مطابق قيود')) { seen.matcher = p.id; return { text: JSON.stringify({ matches: [{ constraintId: 'K1', candidate: 'مرشح', evidenceIds: ['e2'], fit: 'strong', reason: 'r' }, { constraintId: 'K2', candidate: 'مرشح', evidenceIds: ['nope'], fit: 'strong' }], unmatched: [] }), provider: 'p', model: p.model }; }
    if (prompt.includes('أنت خصم علمي')) { seen.adversary = p.id; return { text: JSON.stringify({ matches: [{ constraintId: 'K1', candidate: 'بديل', evidenceIds: ['e1'], fit: 'partial', reason: 'r' }] }), provider: 'p', model: p.model }; }
    return { text: JSON.stringify({ summary: 's', claims: [{ text: 'دعوى', ayahRefs: ['28:9'], evidenceIds: ['e2'] }] }), provider: 'p', model: p.model };
  };
  const result = await Discovery.run('سؤال', scope, evidence, profiles, generate, { constraintMatching: true });
  const cm = result.constraintMatching;
  assert.equal(cm.status, 'completed-unverified');
  assert.equal(cm.constraints.length, 2);
  assert.equal(cm.matches.length, 1, 'match with unknown evidence id is dropped');
  assert.equal(new Set([seen.extractor, seen.matcher, seen.adversary]).size, 3, 'three roles on three distinct families');
  assert.equal(cm.table.candidates[0].coincidenceRisk, 'high');
  const md = Report.build('سؤال', result, {});
  assert.ok(md.includes('## مطابقة القيود'));
  assert.ok(md.includes('مرشح'));
  const off = await Discovery.run('سؤال', scope, evidence, profiles, generate, {});
  assert.equal(off.constraintMatching, null, 'off by default');
});

test('constraint matching warns when no evidence was supplied instead of showing a silent empty table', async () => {
  const profiles = [profile('a', 'fam-a'), profile('b', 'fam-b'), profile('c', 'fam-c')];
  const generate = async (p, req) => {
    if (req.prompt.includes('أنت مستخرج قيود')) return { text: JSON.stringify({ constraints: [{ id: 'K1', text: 'قيد', type: 'identity', ayahRefs: ['28:9'] }] }), provider: 'p', model: p.model };
    if (req.prompt.includes('أنت مطابق قيود') || req.prompt.includes('أنت خصم علمي')) return { text: JSON.stringify({ matches: [], unmatched: ['K1'] }), provider: 'p', model: p.model };
    return { text: JSON.stringify({ summary: 's', claims: [] }), provider: 'p', model: p.model };
  };
  const result = await Discovery.run('سؤال', scope, [], profiles, generate, { constraintMatching: true });
  assert.ok(result.constraintMatching.warnings.some((w) => /لا توجد أدلة/.test(w)));
});

test('markdown export includes run-level warnings, not just table warnings', () => {
  const md = CM.toMarkdown({ constraints: [{ id: 'K1', text: 'قيد', type: 'identity', ayahRefs: ['28:9'] }], table: { candidates: [], alternatives: [], warnings: [], note: 'ن' }, warnings: ['تحذير على مستوى التشغيل'] });
  assert.ok(md.includes('تحذير على مستوى التشغيل'));
});
