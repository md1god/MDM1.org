'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Research = require('../research.js');
const Tafsir = require('../tafsir-rag.js');

test('research continues with explicit gaps when one initial KB query fails', async () => {
  let calls = 0;
  const kb = {
    search: async () => {
      calls++;
      if (calls === 1) throw new Error('storage temporarily unavailable');
      return [];
    },
    listChunks: async () => []
  };
  const result = await Research.research(kb, 'p', 'سؤال بحثي مركب', { maxRetries: 0 });
  assert.ok(calls >= 1);
  assert.equal(result.retrievalErrors.length, 1);
  assert.match(result.retrievalErrors[0].error, /storage temporarily unavailable/);
  assert.ok(result.missing.length > 0);
  assert.ok(result.limitations.some((item) => item.includes('تعذر تنفيذ بعض استعلامات الاسترجاع')));
  assert.equal(result.verified, false);
});

test('tafsir retrieval survives a failing local Quran search callback', async () => {
  const client = Tafsir.createClient({
    baseUrl: 'https://quranpedia.test/v1',
    fetch: async (url) => ({
      ok: true,
      json: async () => (url.includes('/surah/tafsirs/') ? [] : {}),
      text: async () => ''
    })
  });
  const result = await client.retrieve('سؤال عن التفسير', {}, {
    quranSearch: () => { throw new Error('local Quran corpus unavailable'); }
  });
  assert.equal(result.evidence.length, 0);
  assert.ok(result.warnings.some((warning) => warning.includes('local Quran corpus unavailable')));
});

test('unverified free-form model output never enters final findings', async () => {
  const evidence = {
    chunkId: 'c1', file: 'source.txt', snippet: 'نص موثق', text: 'نص موثق',
    score: 0.8, mode: 'keyword'
  };
  const kb = {
    search: async () => [evidence],
    listChunks: async () => [{ id: 'c1', file: 'source.txt', text: 'نص موثق' }]
  };
  const result = await Research.research(kb, 'p', 'ما الدليل على النص؟', {
    maxRetries: 0,
    generate: async () => ({ text: 'ادعاء مولّد بلا إحالات على مستوى الفقرة', provider: 'test' })
  });
  assert.equal(result.modelAnalysis.status, 'unverified');
  assert.equal(result.modelAnalysis.displayable, false);
  assert.doesNotMatch(result.finalAnswer, /ادعاء مولّد بلا إحالات/);
  assert.match(result.finalAnswer, /نص موثق/, 'extractive answer must use the verified evidence text');
});

test('structured model claims display only when their exact citations match supplied evidence', async () => {
  const evidence = {
    chunkId: 'c1', file: 'source.txt', snippet: 'نص موثق محفوظ…', text: 'هذا نص موثق محفوظ في المصدر الأصلي.',
    score: 0.8, mode: 'keyword'
  };
  const kb = {
    search: async () => [evidence],
    listChunks: async () => [{ id: 'c1', file: 'source.txt', text: evidence.text }]
  };
  const result = await Research.research(kb, 'p', 'ما الدليل على النص؟', {
    maxRetries: 0,
    generate: async () => ({
      provider: 'test', text: JSON.stringify({ claims: [{
        text: 'يقدم المصدر نصاً محفوظاً ذا صلة بالسؤال.',
        citations: [{ chunkId: 'c1', snippet: 'نص موثق محفوظ' }]
      }] })
    })
  });
  assert.equal(result.modelAnalysis.status, 'validated');
  assert.equal(result.modelAnalysis.displayable, true);
  assert.equal(result.modelAnalysis.validation.semanticEntailmentChecked, false);
  assert.equal(result.modelAnalysis.claims.length, 1);
  assert.equal(result.modelAnalysis.claims[0].citations[0].chunkId, 'c1');
  assert.doesNotMatch(result.finalAnswer, /يقدم المصدر نصاً محفوظاً/);
});


test('a structured model claim is hidden if any one of its citations is invalid', async () => {
  const evidence = { chunkId: 'c1', file: 'source.txt', snippet: 'نص أصلي', text: 'هذا نص أصلي محفوظ.' };
  const kb = {
    search: async () => [evidence],
    listChunks: async () => [{ id: 'c1', file: 'source.txt', text: evidence.text }]
  };
  const result = await Research.research(kb, 'p', 'سؤال', {
    maxRetries: 0,
    generate: async () => ({ text: JSON.stringify({ claims: [{
      text: 'ادعاء بإحالتين إحداهما مختلقة',
      citations: [
        { chunkId: 'c1', snippet: 'نص أصلي' },
        { chunkId: 'c1', snippet: 'اقتباس غير موجود' }
      ]
    }] }) })
  });
  assert.equal(result.modelAnalysis.status, 'unverified');
  assert.equal(result.modelAnalysis.displayable, false);
});
test('structured model claims with invented quotations remain hidden', async () => {
  const evidence = { chunkId: 'c1', file: 'source.txt', snippet: 'نص أصلي', text: 'هذا نص أصلي محفوظ.' };
  const kb = {
    search: async () => [evidence],
    listChunks: async () => [{ id: 'c1', file: 'source.txt', text: evidence.text }]
  };
  const result = await Research.research(kb, 'p', 'سؤال', {
    maxRetries: 0,
    generate: async () => ({ text: JSON.stringify({ claims: [{
      text: 'ادعاء مختلق', citations: [{ chunkId: 'c1', snippet: 'اقتباس غير موجود' }]
    }] }) })
  });
  assert.equal(result.modelAnalysis.status, 'unverified');
  assert.equal(result.modelAnalysis.displayable, false);
  assert.doesNotMatch(result.finalAnswer, /ادعاء مختلق/);
});

