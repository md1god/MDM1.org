'use strict';

/* Deterministic evaluation for evidence-bound research runs.
   Measures retrieval and quote integrity; it does NOT judge whether a source entails a claim. */

function indexById(items) {
  const out = Object.create(null);
  (items || []).forEach(item => { if (item && item.id) out[item.id] = item; });
  return out;
}

function validateGolden(golden, options) {
  options = options || {};
  const requireApproved = options.requireApproved === true;
  const errors = [];
  if (!golden || golden.schema_version !== 1 || !Array.isArray(golden.items)) {
    return { ok: false, errors: ['invalid dataset envelope: expected schema_version 1 and items array'] };
  }
  const itemIds = new Set();
  golden.items.forEach((item, index) => {
    const label = item && item.id ? String(item.id) : String(index);
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push('item must be an object at index ' + index);
      return;
    }
    if (!item.id || itemIds.has(item.id)) errors.push('missing or duplicate id at item ' + index);
    itemIds.add(item.id);
    if (!String(item.question || '').trim()) errors.push('missing question for ' + label);
    if (!Array.isArray(item.expectedSourceIds)) errors.push('expectedSourceIds must be an array for ' + label);
    if (typeof item.expectedRefusal !== 'boolean') errors.push('expectedRefusal must be boolean for ' + label);
    if (!Array.isArray(item.sources)) errors.push('sources must be an array for ' + label);

    const sourceIds = new Set();
    (Array.isArray(item.sources) ? item.sources : []).forEach(source => {
      if (!source || typeof source !== 'object' || !source.id || typeof source.text !== 'string' || !source.text.trim()) {
        errors.push('source requires id and non-empty text for ' + label);
        return;
      }
      if (sourceIds.has(source.id)) errors.push('duplicate source id ' + source.id + ' for ' + label);
      sourceIds.add(source.id);
      if (requireApproved) {
        if (source.verified !== true && source.verified_in_original !== true) errors.push('source is not verified for ' + label + ': ' + source.id);
        if (!String(source.title || '').trim()) errors.push('source title missing for ' + label + ': ' + source.id);
        if (!String(source.author || '').trim()) errors.push('source author missing for ' + label + ': ' + source.id);
        if (!String(source.edition || '').trim()) errors.push('source edition missing for ' + label + ': ' + source.id);
        if (!String(source.page || source.reference || '').trim()) errors.push('source page/reference missing for ' + label + ': ' + source.id);
      }
    });
    (Array.isArray(item.expectedSourceIds) ? item.expectedSourceIds : []).forEach(id => {
      if (!sourceIds.has(id)) errors.push('expected source id is absent from sources for ' + label + ': ' + id);
    });
    if (requireApproved) {
      if (item.review_status !== 'approved') errors.push('item is not approved for ' + label);
      if (!String(item.reviewer_name || '').trim()) errors.push('reviewer name missing for ' + label);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(item.review_date || ''))) errors.push('review_date must be YYYY-MM-DD for ' + label);
      if (item.expectedRefusal !== true && (!item.entailment_review || !['yes', 'entails', 'partial', 'no', 'not_entails', 'disputed'].includes(item.entailment_review.judgment))) {
        errors.push('completed semantic entailment review is required for ' + label);
      }
    }
  });
  return { ok: errors.length === 0, errors: errors };
}

function evaluate(golden, outputs, k, options) {
  if (!Array.isArray(outputs)) throw new Error('outputs must be an array');
  const validation = validateGolden(golden, { requireApproved: true });
  if (!validation.ok) throw new Error('golden dataset is not evaluation-ready: ' + validation.errors.join('; '));
  k = Math.max(1, Math.min(100, Number(k) || 10));
  const outputById = indexById(outputs);
  let expected = 0, retrieved = 0, citations = 0, exactQuotes = 0;
  let claims = 0, unsupportedClaims = 0, fabricatedSources = 0;
  let refusalCases = 0, correctRefusals = 0, incorrectRefusals = 0, missedRefusals = 0, missingOutputs = 0;
  let refusalDecisions = 0, correctRefusalDecisions = 0;
  const perItem = [];

  golden.items.forEach(item => {
    const result = outputById[item.id];
    if (!result) missingOutputs++;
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

    const expectedRefusal = item.expectedRefusal === true;
    const actualRefusal = !!(result && result.refusal === true);
    if (expectedRefusal) {
      refusalCases++;
      if (actualRefusal) correctRefusals++;
      else missedRefusals++;
    } else if (actualRefusal) {
      incorrectRefusals++;
    }
    if (result) {
      refusalDecisions++;
      if (expectedRefusal === actualRefusal) correctRefusalDecisions++;
    }
    perItem.push({
      id: item.id,
      outputPresent: !!result,
      recallAtK: expectedIds.length ? expectedIds.filter(id => retrievedIds.includes(id)).length / expectedIds.length : null,
      citationCount: itemCitations,
      exactQuoteCount: itemExact,
      unsupportedClaims: itemUnsupported,
      fabricatedSources: itemFabricated,
      refusalExpected: expectedRefusal,
      refusalActual: result ? actualRefusal : null,
      refusalCorrect: result ? expectedRefusal === actualRefusal : null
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
    refusal_decision_accuracy: refusalDecisions ? correctRefusalDecisions / refusalDecisions : null,
    incorrect_refusal_count: incorrectRefusals,
    missed_refusal_count: missedRefusals,
    counts: {
      expected_source_refs: expected, retrieved_expected_refs: retrieved,
      citations, exact_quotes: exactQuotes, claims, unsupported_claims: unsupportedClaims,
      refusal_cases: refusalCases, correct_refusals: correctRefusals,
      incorrect_refusals: incorrectRefusals, missed_refusals: missedRefusals, refusal_decisions: refusalDecisions
    },
    interpretation: 'هذه مقاييس حتمية للاسترجاع ووجود الاقتباس فقط؛ لا تثبت أن المصدر يستلزم الادعاء دلالياً أو أنه مرجع علمي معتمد. دقة قرار الامتناع تشمل حالات الإجابة والامتناع معاً.',
    items: perItem
  };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { evaluate, validateGolden };
