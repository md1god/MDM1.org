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
