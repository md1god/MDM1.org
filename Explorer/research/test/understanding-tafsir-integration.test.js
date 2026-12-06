'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Research = require('../research.js');
const { Team } = require('../team.js');
const Store = require('../store.js');
const { Tasks } = require('../tasks.js');

function hit(id, file, kind, text, extra = {}) {
  return Object.assign({ chunkId: id, file, kind, text, snippet: text, score: 0.9 }, extra);
}

test('direct research with linguistic and synthetic layers retrieves only cited tafsir evidence', async () => {
  const tafsirA = hit('tafsir-a', 'تفسير الطبري.txt', 'tafsir', 'قال الطبري: الرحمة فضل وإحسان.', { sourceUrl: 'https://books.test/tabari', sourceType: 'tafsir' });
  const tafsirB = hit('tafsir-b', 'تفسير ابن كثير.txt', 'tafsir', 'قال ابن كثير: الرحمة من آثار الإحسان.', { sourceUrl: 'https://books.test/ibn-kathir', sourceType: 'tafsir' });
  const dictionary = hit('dictionary', 'لسان العرب.txt', 'text', 'رحم: الرقة والعطف.', { sourceType: 'dictionary' });
  const quran = { surah_number: 1, ayah_number: 1 };
  const searches = [];
  const kb = {
    search: async (_project, query) => { searches.push(query); return [tafsirA, tafsirB, dictionary]; },
    listChunks: async () => [tafsirA, tafsirB, dictionary]
  };
  const result = await Research.research(kb, 'direct-layers', 'ما معنى الرحمة؟', {
    quranReferences: [quran],
    externalEvidence: [tafsirA, tafsirB, dictionary],
    understandingLayers: ['linguistic', 'synthetic'],
    maxLenses: 5,
    maxRetries: 0
  });
  const keys = result.lenses.map((lens) => lens.key);
  assert.ok(keys.includes('linguistic'));
  assert.ok(keys.includes('synthetic'));
  assert.ok(result.lenses.filter((lens) => lens.query).every((lens) => lens.evidence.length > 0));
  assert.ok(result.evidence.some((item) => item.sourceUrl === 'https://books.test/tabari'));
  assert.ok(result.evidence.some((item) => item.sourceUrl === 'https://books.test/ibn-kathir'));
  assert.ok(searches.some((query) => /الجذور|الاستعمالات/.test(query)));
  const synthetic = result.lenses.find((lens) => lens.key === 'synthetic');
  assert.equal(synthetic.status, 'hypothesis-only');
  assert.equal(synthetic.query, null);
});

test('research team applies inductive-deductive layer to uploaded tafsir evidence and preserves provenance', async () => {
  const tafsir = hit('team-tafsir', 'تفسير مرفوع.md', 'tafsir', 'النص التفسيري المرفوع: الرحمة معنى جامع.', { sourceType: 'tafsir' });
  const logic = hit('team-logic', 'منهج الاستدلال.txt', 'text', 'المقدمة والنتيجة واختبار المثال المضاد.', { sourceType: 'logic' });
  const quran = hit('team-quran', 'quran-local', 'quran', 'نص محلي للاختبار.', { sourceType: 'quran' });
  const kb = { search: async () => [tafsir, logic, quran], listChunks: async () => [tafsir, logic, quran] };
  const store = new Store.Store(new Store.MemoryBackend());
  const tasks = new Tasks(store);
  const team = new Team(store, tasks);
  const result = await team.runResearch('team-layers', 'استنبط بنية الاستدلال من التفسير', {
    kb, k: 4, quranReferences: [{ surah_number: 1, ayah_number: 1 }],
    understandingLayers: ['inductive_deductive'],
    agentGenerate: async () => ({ text: 'تحليل فريق تجريبي', provider: 'mock', model: 'team-model' }),
    projectProvider: { type: 'local-openai', baseUrl: 'http://127.0.0.1:11434/v1', model: 'team-model' }
  });
  const allLenses = (result.draft.agentLenses || []).concat(result.draft.lenses || []);
  assert.ok(allLenses.some((lens) => lens.key === 'inductive_deductive' && lens.status === 'applied'));
  assert.ok(result.draft.agentFindings.some((finding) => (finding.evidence || []).some((item) => item.file === 'تفسير مرفوع.md')));
});
