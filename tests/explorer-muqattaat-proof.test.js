'use strict';
/* Proof gates for Explorer (Mufassir):
 * - muqatta'at: a statistical verdict only after Holm correction on the Monte
 *   Carlo p, recount excluding the opening ayah, a second-seed replication,
 *   and a minimum effect size;
 * - discovery synthesis: 'well_supported' is capped by a deterministic gate
 *   (grounded derivations + verifier support + completed falsification + no
 *   contradictory corpus check), never by model confidence alone. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const MQ = require(path.join(__dirname, '..', 'Explorer/research/muqattaat.js'));
const Discovery = require(path.join(__dirname, '..', 'Explorer/research/discovery-orchestrator.js'));

function rng(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/* Deterministic synthetic corpus: uniform filler letters everywhere, a real
 * enrichment planted in surah 2 ayahs 2..8 (survives excluding ayah 1), and a
 * fragile enrichment planted ONLY in surah 10 ayah 1 (must fail the gate). */
function syntheticCorpus() {
  const rand = rng(20261212);
  const filler = (n) => {
    let s = '';
    for (let i = 0; i < n; i++) s += MQ.LETTERS[Math.floor(rand() * 28)];
    return s;
  };
  const surahs = [];
  for (let n = 1; n <= 114; n++) {
    const ayahs = [];
    for (let a = 0; a < 8; a++) ayahs.push({ text: filler(40) });
    if (n === 2) for (let a = 1; a < 8; a++) ayahs[a] = { text: ayahs[a].text + 'الم'.repeat(35) };
    if (n === 10) ayahs[0] = { text: 'الر'.repeat(60) + ayahs[0].text };
    surahs.push({ ayahs });
  }
  return { surahs };
}

test('muqattaat verify: planted enrichment that survives every robustness variant is supported', () => {
  const r = MQ.verify(syntheticCorpus(), { draws: 4000, seed: 42 });
  assert.equal(r.ok, true);
  const row2 = r.rows.find((x) => x.surah === 2);
  assert.equal(row2.verdict, 'supported-after-robustness', JSON.stringify(row2));
  assert.deepEqual(row2.checks, { corrected: true, excludeOpening: true, replication: true, effect: true });
  assert.ok(r.verifiedCount >= 1);
});

test('muqattaat verify: enrichment living only in the opening ayah is not proven', () => {
  const r = MQ.verify(syntheticCorpus(), { draws: 4000, seed: 42 });
  const row10 = r.rows.find((x) => x.surah === 10);
  assert.equal(row10.verdict, 'not-proven');
  assert.equal(row10.checks.excludeOpening, false);
});

test('muqattaat analyze: corrected p now uses the Monte Carlo resolution (can reach < 0.05)', () => {
  const r = MQ.analyze(syntheticCorpus(), { draws: 4000, seed: 42 });
  assert.equal(r.ok, true);
  assert.ok(r.rows.some((x) => x.pSetAdj < 0.05), 'Holm over pSet must be able to pass');
  // The old surah-share Holm is retained for transparency and documented as unable to pass.
  assert.ok(r.rows.every((x) => x.pSurahAdj >= 29 / 114 - 1e-9));
});

test('muqattaat verify: incomplete corpus is rejected, never graded', () => {
  const r = MQ.verify({ surahs: [{ ayahs: [{ text: 'الم' }] }] }, { draws: 10 });
  assert.equal(r.ok, false);
});

function gateClaim(overrides) {
  const claim = Object.assign({ status: 'well_supported', sourceClaimIds: ['A1-C1'] }, overrides || {});
  const index = {
    'A1-C1': {
      id: 'A1-C1',
      inferenceAudit: { status: 'formal-scheme-valid-source-semantics-unverified' },
      checkResults: [{ status: 'confirmed' }]
    }
  };
  const verification = { status: 'completed-not-proof', findings: [{ claimIds: ['A1-C1'], disposition: 'supported' }] };
  const adversarial = { status: 'completed-attempted-falsification', findings: [] };
  return Discovery.proofGateClaim(claim, index, verification, adversarial);
}

test('proof gate: fully grounded + verifier-supported + falsification completed keeps well_supported', () => {
  const g = gateClaim();
  assert.equal(g.status, 'well_supported');
  assert.deepEqual(g.gateReasons, []);
  assert.equal(g.proof.formalValid, true);
});

test('proof gate: insufficient derivation caps well_supported to unresolved', () => {
  const claim = { status: 'well_supported', sourceClaimIds: ['A1-C1'] };
  const index = { 'A1-C1': { id: 'A1-C1', inferenceAudit: { status: 'insufficient-derivation' }, checkResults: [] } };
  const g = Discovery.proofGateClaim(claim, index,
    { findings: [{ claimIds: ['A1-C1'], disposition: 'supported' }] },
    { status: 'completed-attempted-falsification', findings: [] });
  assert.equal(g.status, 'unresolved');
  assert.ok(g.gateReasons.length > 0);
});

test('proof gate: adversarial challenge and contradictory corpus checks both cap the claim', () => {
  const challenged = gateClaim();
  const g1 = Discovery.proofGateClaim({ status: 'plausible', sourceClaimIds: ['A1-C1'] },
    { 'A1-C1': { id: 'A1-C1', inferenceAudit: { status: 'traceable-deduction-needs-formal-review' }, checkResults: [] } },
    { findings: [] },
    { status: 'completed-attempted-falsification', findings: [{ claimIds: ['A1-C1'], disposition: 'contradicted' }] });
  assert.equal(g1.status, 'disputed');

  const claim = { status: 'well_supported', sourceClaimIds: ['A1-C1'] };
  const index = { 'A1-C1': { id: 'A1-C1', inferenceAudit: { status: 'formal-scheme-valid-source-semantics-unverified' }, checkResults: [{ status: 'contradicted' }] } };
  const g2 = Discovery.proofGateClaim(claim, index,
    { findings: [{ claimIds: ['A1-C1'], disposition: 'supported' }] },
    { status: 'completed-attempted-falsification', findings: [] });
  assert.equal(g2.status, 'unresolved');
  assert.ok(g2.proof.corpusContradicted);
  assert.ok(challenged.gateReasons !== undefined);
});
