const test = require('node:test');
const assert = require('node:assert/strict');
const Discovery = require('../discovery-orchestrator.js');

const scope = { note: 'نطاق اختبار', ayahs: [{ surah_number: 18, ayah_number: 1, text: 'الحمد لله' }] };
const evidence = [{ id: 'lex-1', kind: 'dictionary', text: 'دليل لغوي' }];
function profile(id, family) { return { id, family, type: 'openai-compatible', baseUrl: 'https://example.invalid/v1', model: id, consentSendData: true, enabled: true }; }

test('validators skip null claim entries instead of throwing', () => {
  const indexes = { refs: { '18:1': true }, evidence: { 'lex-1': true } };
  const out = Discovery.validateClaims([null, 'junk', { text: 'دعوى صالحة', ayahRefs: ['18:1'], evidenceIds: ['lex-1'] }], indexes, 30);
  assert.equal(out.accepted.length, 1);
  const review = Discovery.validateReview({ findings: [null, { text: 'تحقق', ayahRefs: ['18:1'], evidenceIds: [], claimIds: [] }], gaps: [] }, indexes, []);
  assert.equal(review.ok, true);
  assert.equal(review.findings.length, 1);
});

test('a hostname that merely contains localhost is not treated as a local endpoint', async () => {
  let calls = 0;
  const evil = { ...profile('evil', 'family-a'), baseUrl: 'https://localhost.evil.example/v1', consentSendData: false };
  const evil2 = { ...profile('evil2', 'family-b'), baseUrl: 'https://127.0.0.1.evil.example/v1', consentSendData: false };
  const result = await Discovery.run('سؤال', scope, evidence, [evil, evil2], async () => { calls++; return { text: '{}' }; });
  assert.equal(result.status, 'not_run');
  assert.equal(calls, 0);
});

test('requires two distinct, explicitly consented model families', async () => {
  const result = await Discovery.run('سؤال', scope, evidence, [profile('a1','family-a'), profile('a2','family-a')], async () => ({ text: '{}' }));
  assert.equal(result.status, 'not_run');
  assert.equal(result.availableFamilies.length, 1);
});

test('same endpoint and model cannot be relabelled as two independent families', async () => {
  const a = profile('a','family-a'), b = profile('b','family-b');
  b.baseUrl = a.baseUrl; b.model = a.model;
  const result = await Discovery.run('سؤال', scope, evidence, [a,b], async () => ({ text: '{}' }));
  assert.equal(result.status, 'not_run');
  assert.equal(result.availableFamilies.length, 1);
});

test('analysts receive no peer outputs and claims must cite supplied evidence', async () => {
  const seen = [];
  const profiles = [profile('a','family-a'), profile('b','family-b'), profile('c','family-c')];
  const generate = async (p, req) => {
    seen.push({ family: p.family, prompt: req.prompt });
    if (req.prompt.includes('أنت محلل مستقل')) return { text: JSON.stringify({ summary:'ملاحظة', claims:[
      { text:'دعوى مسندة', kind:'hypothesis', ayahRefs:['18:1'], evidenceIds:['lex-1'], rationale:'مقدمة قابلة للفحص' },
      { text:'دعوى مختلقة', ayahRefs:['99:99'], evidenceIds:[] }
    ]}) };
    if (req.prompt.includes('أنت مدقق الأدلة')) return { text: JSON.stringify({ findings:[], gaps:[] }) };
    if (req.prompt.includes('أنت المراجع المعارض')) return { text: JSON.stringify({ findings:[], gaps:[] }) };
    return { text: JSON.stringify({ overview:'تركيب', claims:[], disagreements:[], next_tests:[], limitations:[] }) };
  };
  const result = await Discovery.run('سؤال', scope, evidence, profiles, generate);
  assert.equal(result.analyses.length, 2);
  assert.equal(result.analyses[0].claims.length, 1);
  assert.equal(result.analyses[0].rejected.length, 1);
  const analystCalls = seen.filter(x => x.prompt.includes('أنت محلل مستقل'));
  assert.ok(analystCalls.length >= 2, 'at least two independent analyst calls');
  assert.ok(analystCalls.every(x => !x.prompt.includes('A1-C1')), 'no analyst receives peer claims');
  assert.equal(result.verification.status, 'completed-not-proof');
  assert.equal(result.adversarial.status, 'completed-attempted-falsification');
  assert.equal(result.synthesis.status, 'completed-unverified');
});

test('rejects synthesis claims with invented claim IDs or unsupported references', async () => {
  const profiles = [profile('a','family-a'), profile('b','family-b'), profile('c','family-c')];
  const generate = async (p, req) => {
    if (req.prompt.includes('أنت محلل مستقل')) return { text: JSON.stringify({ claims:[{ text:'claim', ayahRefs:['18:1'], evidenceIds:['lex-1'] }] }) };
    if (req.prompt.includes('أنت مدقق الأدلة') || req.prompt.includes('أنت المراجع المعارض')) return { text: JSON.stringify({ findings:[], gaps:[] }) };
    return { text: JSON.stringify({ overview:'x', claims:[{ text:'bad', sourceClaimIds:['fake'], ayahRefs:['18:1'], evidenceIds:['lex-1'] }], disagreements:[], next_tests:[], limitations:[] }) };
  };
  const result = await Discovery.run('سؤال', scope, evidence, profiles, generate);
  assert.equal(result.synthesis.claims.length, 0);
  assert.equal(result.synthesis.rejectedClaims, 1);
});

test('synthesis cannot attach a valid but unrelated ayah to a real source claim', async () => {
  const profiles = [profile('a','family-a'), profile('b','family-b'), profile('c','family-c')];
  const generate = async (p, req) => {
    if (req.prompt.includes('أنت محلل مستقل')) return { text: JSON.stringify({ claims:[{ text:'claim', ayahRefs:['18:1'], evidenceIds:['lex-1'] }] }) };
    if (req.prompt.includes('أنت مدقق الأدلة') || req.prompt.includes('أنت المراجع المعارض')) return { text: JSON.stringify({ findings:[], gaps:[] }) };
    return { text: JSON.stringify({ overview:'x', claims:[{ text:'unrelated', sourceClaimIds:['A1-C1'], ayahRefs:['18:99'], evidenceIds:['lex-1'] }], disagreements:[], next_tests:[], limitations:[] }) };
  };
  const result = await Discovery.run('سؤال', scope, evidence, profiles, generate);
  assert.equal(result.synthesis.claims.length, 0);
  assert.equal(result.synthesis.rejectedClaims, 1);
});

test('prior memory is visible to analysts only as non-evidence context and derivations are audited', async () => {
  const profiles = [profile('a','family-a'), profile('b','family-b'), profile('c','family-c')];
  const analystPrompts = [];
  const generate = async (p, req) => {
    if (req.prompt.includes('أنت محلل مستقل')) {
      analystPrompts.push(req.prompt);
      return { text: JSON.stringify({ claims: [{
        text: 'فرضية', ayahRefs: ['18:1'], evidenceIds: ['lex-1'],
        inference: {
          kind: 'deductive',
          premises: [{ id: 'P1', text: 'مقدمة', ayahRefs: ['18:1'], evidenceIds: [] }],
          steps: [{ id: 'S1', rule: 'quoted_text_entailment', from: ['P1'], conclusion: 'فرضية' }],
          conclusion: 'فرضية'
        }
      }] }) };
    }
    if (req.prompt.includes('أنت مدقق الأدلة') || req.prompt.includes('أنت المراجع المعارض')) {
      return { text: JSON.stringify({ findings: [], gaps: [] }) };
    }
    return { text: JSON.stringify({ overview: 'x', claims: [], disagreements: [], next_tests: [], limitations: [] }) };
  };
  const result = await Discovery.run('سؤال', scope, evidence, profiles, generate, {
    priorMemory: [{ snippet: 'فرضية سابقة غير إثباتية' }]
  });
  assert.ok(analystPrompts.length >= 2);
  assert.ok(analystPrompts.every(x => x.includes('فرضية سابقة غير إثباتية')));
  assert.equal(result.analyses[0].claims[0].inferenceAudit.status, 'traceable-deduction-needs-formal-review');
});

test('model family identity is explicit rather than inferred from model names', () => {
  assert.equal(Discovery.familyOf(profile('x','Qwen family')), 'qwen family');
});

test('external web/hadith evidence is flagged unverified in the source packet', () => {
  const D = require('../discovery-orchestrator.js');
  const pk = D.sourcePacket({ ayahs: [] }, [{ chunkId: 'web:1', kind: 'web-source', file: 'x', text: 't', verified: false }, { chunkId: 'k1', kind: 'project-source', file: 'y', text: 'u' }]);
  assert.equal(pk.evidence[0].unverifiedExternal, true);
  assert.equal(pk.evidence[1].unverifiedExternal, undefined);
});

test('imported analyses are validated like API output, flagged as imported, and never invent evidence', async () => {
  const profiles = [profile('a','family-a'), profile('b','family-b'), profile('c','family-c')];
  const generate = async (p, req) => ({ text: req.prompt.includes('أنت محلل مستقل') ? JSON.stringify({ summary: 's', claims: [{ text: 'دعوى من API', ayahRefs: ['18:1'], evidenceIds: ['lex-1'] }] }) : '{}', provider: 'p', model: p.model });
  const imported = [
    { family: 'deepseek', model: 'ds-x', text: '```json\n' + JSON.stringify({ summary: 'خارجي', claims: [{ text: 'دعوى خارجية', ayahRefs: ['18:1'], evidenceIds: ['lex-1'] }, { text: 'مختلقة', ayahRefs: ['99:99'], evidenceIds: [] }] }) + '\n```' },
    { family: 'deepseek', model: 'dup', text: '{}' },
    { family: 'kimi', model: 'k', text: 'ليس JSON' }
  ];
  const result = await Discovery.run('سؤال', scope, evidence, profiles, generate, { importedAnalyses: imported });
  const ext = result.analyses.filter((a) => a.imported);
  assert.equal(ext.length, 3);
  assert.equal(ext[0].claims.length, 1); assert.equal(ext[0].rejected.length, 1); assert.equal(ext[0].provider, 'manual-import');
  assert.equal(ext[1].error, 'duplicate-imported-family');
  assert.equal(ext[2].status, 'invalid-output');
  assert.ok(Discovery.externalPrompt('سؤال', scope, evidence, []).includes('أنت محلل مستقل'));
});

test('each analyst gets a named role, skills and tools', async () => {
  const profiles = [profile('a','family-a'), profile('b','family-b'), profile('c','family-c')];
  const generate = async (p, req) => {
    if (req.prompt.includes('محلل')) return { text: JSON.stringify({ claims:[{ text:'claim', ayahRefs:['18:1'], evidenceIds:['lex-1'] }] }) };
    if (req.prompt.includes('مدقق')) return { text: JSON.stringify({ findings:[], gaps:[] }) };
    if (req.prompt.includes('معارض')) return { text: JSON.stringify({ findings:[], gaps:[] }) };
    return { text: JSON.stringify({ overview:'x', claims:[], disagreements:[], next_tests:[], limitations:[] }) };
  };
  const result = await Discovery.run('سؤال', scope, evidence, profiles, generate);
  for (const a of result.analyses) {
    assert.ok(a.role && a.role.length > 3, 'named role');
    assert.ok(Array.isArray(a.skills) && a.skills.length >= 2, 'skills');
    assert.ok(Array.isArray(a.tools) && a.tools.length >= 1, 'tools');
  }
  assert.notEqual(result.analyses[0].role, result.analyses[1].role, 'researchers are not clones');
});

test('connection failure fails over to an unused family and records the trail', async () => {
  const profiles = [profile('a','family-a'), profile('b','family-b'), profile('c','family-c')];
  const generate = async (p, req) => {
    if (p.family === 'family-a') throw new Error('Failed to fetch');
    if (req.prompt.includes('محلل')) return { text: JSON.stringify({ claims:[{ text:'claim', ayahRefs:['18:1'], evidenceIds:['lex-1'] }] }) };
    return { text: JSON.stringify({ overview:'x', claims:[], disagreements:[], next_tests:[], limitations:[] }) };
  };
  const result = await Discovery.run('سؤال', scope, evidence, profiles, generate);
  const a1 = result.analyses.find(a => a.id === 'A1');
  assert.equal(a1.status, 'hypotheses-collected');
  assert.equal(a1.family, 'family-c');
  assert.equal(a1.primaryFamily, 'family-a');
  assert.ok(a1.failover.length >= 1);
  assert.match(a1.failover[0].reason, /Failed to fetch/);
});

test('invalid analyst JSON gets one repair retry instead of immediate invalid-output', async () => {
  const calls = {};
  const profiles = [profile('a','family-a'), profile('b','family-b'), profile('c','family-c')];
  const generate = async (p, req) => {
    if (req.prompt.includes('محلل')) {
      calls[p.family] = (calls[p.family] || 0) + 1;
      if (p.family === 'family-a' && calls[p.family] === 1) return { text: 'not json at all' };
      return { text: JSON.stringify({ claims:[{ text:'claim', ayahRefs:['18:1'], evidenceIds:['lex-1'] }] }) };
    }
    if (req.prompt.includes('مدقق') || req.prompt.includes('معارض')) return { text: JSON.stringify({ findings:[], gaps:[] }) };
    return { text: JSON.stringify({ overview:'x', claims:[], disagreements:[], next_tests:[], limitations:[] }) };
  };
  const result = await Discovery.run('سؤال', scope, evidence, profiles, generate);
  assert.equal(calls['family-a'], 2, 'one retry on the same model');
  assert.equal(result.analyses.find(a => a.id === 'A1').status, 'hypotheses-collected');
});

test('reviewer gaps explain missing claims instead of blaming model families', async () => {
  const profiles = [profile('a','family-a'), profile('b','family-b'), profile('c','family-c')];
  const generate = async (p, req) => {
    if (req.prompt.includes('محلل')) return { text: JSON.stringify({ claims:[{ text:'ungrounded', ayahRefs:['99:99'], evidenceIds:[] }] }) };
    return { text: JSON.stringify({ findings:[], gaps:[] }) };
  };
  const result = await Discovery.run('سؤال', scope, evidence, profiles, generate);
  assert.ok(result.verification.gaps.some(g => g.includes('لا توجد ادعاءات مقبولة')));
  assert.ok(result.synthesis.limitations.some(g => g.includes('لا توجد ادعاءات')));
  assert.ok(!result.verification.gaps.join(' ').includes('عائلة نموذج مستقلة متاحة لمدقق الأدلة'));
});

test('preflight reports why selected profiles are excluded', async () => {
  const a = profile('a', 'family-a');
  const duplicate = profile('b', 'family-a');
  const unknown = { ...profile('c', ''), model: 'openrouter/free' };
  const noConsent = { ...profile('d', 'family-d'), consentSendData: false };
  const result = await Discovery.run('سؤال', scope, evidence, [a, duplicate, unknown, noConsent], async () => ({ text: '{}' }));
  assert.equal(result.status, 'not_run');
  assert.equal(result.reason, 'requires-two-distinct-consented-model-families');
  assert.deepEqual(result.profileDiagnostics.map(x => x.status), ['eligible', 'rejected', 'rejected', 'rejected']);
  assert.ok(result.profileDiagnostics[1].reasons.includes('duplicate-family'));
  assert.ok(result.profileDiagnostics[2].reasons.includes('unknown-family'));
  assert.ok(result.profileDiagnostics[3].reasons.includes('consent-required'));
});

test('preflight reports a missing generation function distinctly', async () => {
  const result = await Discovery.run('سؤال', scope, evidence, [profile('a','family-a'), profile('b','family-b')], null);
  assert.equal(result.status, 'not_run');
  assert.equal(result.reason, 'generator-unavailable');
  assert.equal(result.profileDiagnostics.filter(x => x.status === 'eligible').length, 2);
});
