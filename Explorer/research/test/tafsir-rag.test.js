const test = require('node:test');
const assert = require('node:assert/strict');
const TafsirRAG = require('../tafsir-rag.js');
const Understanding = require('../understanding-layers.js');

test('parses exact ayah references and bounded ranges', () => {
  assert.deepEqual(TafsirRAG.parseAyahRefs('2:255, 3:1-3, 114:6'), [
    { surah_number: 2, ayah_number: 255 },
    { surah_number: 3, ayah_number: 1 },
    { surah_number: 3, ayah_number: 2 },
    { surah_number: 3, ayah_number: 3 },
    { surah_number: 114, ayah_number: 6 }
  ]);
  assert.deepEqual(TafsirRAG.parseAyahRefs('115:1, 2:1-2:99, bad'), []);
});

test('deduplicates and bounds ayah references', () => {
  assert.deepEqual(TafsirRAG.uniqueRefs([
    { surah_number: 2, ayah_number: 3 },
    { surah_number: 2, ayah_number: 3 },
    { surah_number: 0, ayah_number: 1 }
  ]), [{ surah_number: 2, ayah_number: 3, surah_name: null }]);
});

test('chooses Arabic tafsir books by transparent priority order', () => {
  const books = [
    { id: 1, name: 'تفسير ابن كثير', language: { code: 'ar' } },
    { id: 2, name: 'English Ibn Kathir', language: { code: 'en' } },
    { id: 3, name: 'جامع البيان الطبري', language: { code: 'ar' } },
    { id: 4, name: 'تفسير القرطبي', language: { code: 'ar' } }
  ];
  assert.deepEqual(TafsirRAG.pickDefaultBooks(books, 3).map(x => x.id), [3, 1, 4]);
});

test('understanding lenses keep the 20 user-defined core types', () => {
  assert.equal(Understanding.layers.length, 20);
  assert.equal(Understanding.get('symbolic').id, 19);
  assert.equal(Understanding.get('spiritual').id, 20);
});

test('sensory lens is not forced when there is no sensory evidence', () => {
  assert.equal(Understanding.applicability('perceptual', ['quran', 'tafsir']).status, 'not_applicable');
  assert.equal(Understanding.applicability('perceptual', ['recitation']).status, 'applicable');
});

test('intuition and generative synthesis are hypothesis modes, not source authority', () => {
  assert.equal(Understanding.get('intuitive').mode, 'hypothesis');
  assert.equal(Understanding.get('synthetic').mode, 'hypothesis');
});
