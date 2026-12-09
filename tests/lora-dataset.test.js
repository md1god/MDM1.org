'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const moduleUrl = pathToFileURL(path.join(__dirname, '..', 'scripts', 'build-lora-dataset.mjs')).href;
let D;

test.before(async () => { D = await import(moduleUrl); });

test('FAQ extraction reads only the faq block and decodes markup', () => {
  const html = `
    <section class="intro"><h3>ليست فقرة أسئلة؟</h3><p>لا تُجمع من خارج قسم الأسئلة الشائعة أبدًا.</p></section>
    <section class="faq wrap"><h2>أسئلة شائعة</h2>
      <h3>هل تغادر &amp; بياناتي جهازي؟</h3><p>لا، كل المعالجة تحدث <strong>محلياً</strong> في متصفحك.</p>
      <h3>هل أحتاج حسابًا؟</h3><p>لا، الميزة الأساسية متاحة مباشرة دون تسجيل أو دفع.</p>
    </section>`;
  const pairs = D.extractFaqPairs(html);
  assert.equal(pairs.length, 2);
  assert.equal(pairs[0].question, 'هل تغادر & بياناتي جهازي؟');
  assert.equal(pairs[0].answer, 'لا، كل المعالجة تحدث محلياً في متصفحك.');
});

test('validation rejects short, identical, secret-like and personal-data-like pairs', () => {
  const good = { question: 'كيف تحفظ الأداة بياناتي على الجهاز؟', answer: 'تُحفظ في التخزين المحلي داخل المتصفح ولا تُرفع إلى أي خادم.' };
  assert.equal(D.validatePair(good), null);
  assert.equal(D.validatePair({ question: 'قصير', answer: good.answer }), 'question-length');
  assert.equal(D.validatePair({ question: good.question, answer: 'قصير جدًا' }), 'answer-length');
  assert.equal(D.validatePair({ question: good.question, answer: good.question }), 'identical');
  assert.equal(D.validatePair({ question: good.question, answer: 'استخدم المفتاح sk-abcdefghijklmnopqrstuvwx12345678 هنا لاختبار الحفظ.' }), 'secret-like');
  assert.equal(D.validatePair({ question: good.question, answer: 'راسل صاحب الحساب على person@example.com لأي مشكلة في الحفظ.' }), 'personal-data-like');
});

test('publisher grouping follows the same registrable-domain heuristic as the Rust audit', () => {
  assert.equal(D.publisherGroup('www.example.com'), 'example.com');
  assert.equal(D.publisherGroup('news.bbc.co.uk'), 'bbc.co.uk');
  assert.equal(D.publisherGroup('alice.github.io'), 'github.io');
});

test('dataset build dedupes, splits source-disjoint by page, and hashes each split', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mdm1-lora-'));
  try {
    fs.mkdirSync(path.join(root, 'apps'));
    const pair = '<h3>هل يعمل هذا التطبيق دون إنترنت تمامًا؟</h3><p>نعم، يعمل بالكامل محليًا داخل المتصفح دون أي اتصال بالخادم.</p>';
    fs.writeFileSync(path.join(root, 'apps', 'a.html'), `<section class="faq">${pair}</section>`, 'utf8');
    fs.writeFileSync(path.join(root, 'apps', 'b.html'), `<section class="faq">${pair}<h3>ما الذي يُحفظ في الجهاز؟</h3><p>يُحفظ كل شيء في التخزين المحلي لمتصفحك فقط، ولا يُرسل إلى أي مكان.</p></section>`, 'utf8');
    fs.writeFileSync(path.join(root, 'apps', 'c.html'), `<section class="faq"><h3>قصير</h3><p>لا يُقبل هذا الزوج القصير في مجموعة البيانات.</p><h3>هل هذا مفتاح حقيقي؟</h3><p>لا، مجرد نص اختباري: ghp_abcdefghijklmnopqrstuvwxyz0123456789</p></section>`, 'utf8');
    const { serialized, manifest } = D.buildDataset(root);
    assert.equal(manifest.format, 'mdm1-lora-sft-v1');
    assert.equal(manifest.license, 'Licensed source owned by OpenCode');
    assert.equal(manifest.license, D.LICENSE);
    assert.doesNotMatch(manifest.license, /MDM1\.org own content|MD1 Organization/i);
    assert.equal(manifest.pairs_kept, 2, 'the duplicated pair is kept once and invalid pairs are dropped');
    assert.equal(manifest.duplicates_removed, 1);
    assert.equal(manifest.invalid_removed, 2);
    const total = Object.values(manifest.splits).reduce((n, s) => n + s.records, 0);
    assert.equal(total, 2);
    for (const [name, info] of Object.entries(manifest.splits)) {
      assert.equal(info.sha256, D.sha256(serialized[name]), name + ' hash covers the exact bytes');
    }
    // Source-disjoint: a page's records never appear in two splits.
    const pageSplit = {};
    for (const [name, text] of Object.entries(serialized)) {
      for (const line of text.split('\n').filter(Boolean)) {
        const row = JSON.parse(line);
        const page = row.metadata.source_url;
        assert.ok(page.startsWith('https://mdm1.org/'), page + ' keeps its accurate MDM1.org source URL');
        assert.equal(row.metadata.license, D.LICENSE, page + ' has OpenCode licensed-source attribution');
        assert.equal(pageSplit[page] === undefined || pageSplit[page] === name, true, page + ' split is stable');
        pageSplit[page] = name;
      }
    }
    assert.deepEqual(JSON.parse(serialized.train.split('\n')[0]).messages.map((m) => m.role), ['user', 'assistant']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('split assignment is deterministic for the same page path', () => {
  assert.equal(D.splitForPage('/apps/a.html'), D.splitForPage('/apps/a.html'));
  const names = new Set(Array.from({ length: 40 }, (_, i) => D.splitForPage('/apps/page-' + i + '.html')));
  assert.deepEqual([...names].sort(), ['test', 'train', 'val']);
});
