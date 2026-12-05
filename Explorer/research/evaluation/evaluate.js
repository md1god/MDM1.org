'use strict';

/* Deterministic evaluation for evidence-bound research runs.
   Measures retrieval and quote integrity; it does NOT judge whether a source entails a claim. */

function indexById(items) {
  const out = Object.create(null);
  (items || []).forEach(item => { if (item && item.id) out[item.id] = item; });
  return out;
}

function evaluate(golden, outputs, k) {
  if (!golden || golden.schema_version !== 1 || !Array.isArray(golden.items)) {
    throw new Error('golden dataset must use schema_version 1 and an items array');
  }
  if (!Array.isArray(outputs)) throw new Error('outputs must be an array');
  k = Math.max(1, Math.min(100, Number(k) || 10));
  const outputById = indexById(outputs);
  let expected = 0, retrieved = 0, citations = 0, exactQuotes = 0;
  let claims = 0, unsupportedClaims = 0, fabricatedSources = 0;
  let refusalCases = 0, correctRefusals = 0, missingOutputs = 0;
  const perItem = [];

  golden.items.forEach(item => {
    const result = outputById[item.id];
    if (!result) { missingOutputs++; }
    const sourceMap = indexById(item.sources || []);
    const expectedIds = Array.from(new Set(item.expectedSourceIds || []));
    const retrievedIds = Array.from(new Set(((result && result.evidence) || []).slice(0, k).map(e => e.source_id).filter(Boolean)));
    expected += expectedIds.length;
    retrieved += expectedIds.filter(id => retrievedIds.includes(id)).length;

    let itemCitations = 0, itemExact = 0, itemUnsupported = 0, itemFabricated = 0;
    ((result && result.claims) || []).forEach(claim => {
      claims++;
      const refs = Array.isArray(claim.citations) ? claim.citations : [];
      let validForClaim = false;
      if (!refs.length) itemUnsupported++;
      refs.forEach(ref => {
        citations++; itemCitations++;
        const source = sourceMap[ref.source_id];
        if (!source) { fabricatedSources++; itemFabricated++; return; }
        const quote = String(ref.quote || ref.snippet || '').trim();
        const exact = !!quote && String(source.text || '').includes(quote);
        if (exact) { exactQuotes++; itemExact++; validForClaim = true; }
      });
      if (refs.length && !validForClaim) itemUnsupported++;
    });
    unsupportedClaims += itemUnsupported;
    refusalCases += item.expectedRefusal === true ? 1 : 0;
    if (item.expectedRefusal === true && result && result.refusal === true) correctRefusals++;
    perItem.push({
      id: item.id,
      outputPresent: !!result,
      recallAtK: expectedIds.length ? expectedIds.filter(id => retrievedIds.includes(id)).length / expectedIds.length : null,
      citationCount: itemCitations,
      exactQuoteCount: itemExact,
      unsupportedClaims: itemUnsupported,
      fabricatedSources: itemFabricated,
      refusalExpected: item.expectedRefusal === true,
      refusalCorrect: item.expectedRefusal === true ? !!(result && result.refusal === true) : null
    });
  });

  return {
    schema_version: 1,
    sample_count: golden.items.length,
    missing_outputs: missingOutputs,
    recall_at_k: expected ? retrieved / expected : null,
    exact_quote_precision: citations ? exactQuotes / citations : null,
    fabricated_source_count: fabricatedSources,
    unsupported_claim_rate: claims ? unsupportedClaims / claims : null,
    correct_refusal_rate: refusalCases ? correctRefusals / refusalCases : null,
    counts: { expected_source_refs: expected, retrieved_expected_refs: retrieved, citations, exact_quotes: exactQuotes, claims, unsupported_claims: unsupportedClaims, refusal_cases: refusalCases, correct_refusals: correctRefusals },
    interpretation: 'هذه مقاييس حتمية للاسترجاع ووجود الاقتباس فقط؛ لا تثبت أن المصدر يستلزم الادعاء دلالياً أو أنه مرجع علمي معتمد.',
    items: perItem
  };
}

function validateGolden(golden) {
  const errors = [];
  if (!golden || golden.schema_version !== 1 || !Array.isArray(golden.items)) return { ok: false, errors: ['invalid dataset envelope'] };
  const ids = new Set();
  golden.items.forEach((item, index) => {
    if (!item.id || ids.has(item.id)) errors.push('missing or duplicate id at item ' + index);
    ids.add(item.id);
    if (!String(item.question || '').trim()) errors.push('missing question for ' + (item.id || index));
    if (!Array.isArray(item.expectedSourceIds)) errors.push('expectedSourceIds must be an array for ' + item.id);
    if (!Array.isArray(item.sources)) errors.push('sources must be an array for ' + item.id);
    (item.sources || []).forEach(source => {
      if (!source.id || typeof source.text !== 'string') errors.push('source requires id and text for ' + item.id);
    });
  });
  return { ok: errors.length === 0, errors: errors };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { evaluate, validateGolden };
