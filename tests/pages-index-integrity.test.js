const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { generateIndexHTML } = require('../scripts/page-index');

const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

test('pages-registry: only numeric entries are pages; tool markers carry no page number', () => {
  const reg = JSON.parse(read('pages-registry.json'));
  const raw = JSON.parse(read('data/tools.json'));
  const tools = Array.isArray(raw) ? raw : (raw.tools || []);
  const h1 = new Map(tools.map(t => [t.slug, t.h1]));
  for (const e of reg) {
    if (e.kind === 'tool') {
      assert.strictEqual(e.number, undefined, `tool marker has a page number: ${e.slug}`);
      const slug = String(e.slug).replace('../tools/', '').replace(/\.html$/, '');
      if (h1.has(slug)) assert.strictEqual(e.title, h1.get(slug), `stale tool name: ${slug}`);
    } else {
      assert.match(String(e.number), /^\d+$/, `non-numeric page number: ${e.slug}`);
    }
  }
});

test('pages-registry: no leaked scout/idea id used as a public title', () => {
  const reg = JSON.parse(read('pages-registry.json'));
  const leak = /\b(?:Plan|Plano|Rencana)\s+[0-9a-f]{8,}\b/i;
  const bad = reg.filter(e => leak.test(String(e.title || '')));
  assert.deepStrictEqual(bad, []);
});

test('pages/index.html lists every tool once, as a tool, with its real name', () => {
  const html = read('pages/index.html');
  const links = [...html.matchAll(/href="(\.\.\/tools\/[^"]+\.html)"/g)].map(m => m[1]);
  const seen = new Map();
  for (const l of links) seen.set(l, (seen.get(l) || 0) + 1);
  const dupes = [...seen].filter(([, n]) => n > 1);
  assert.deepStrictEqual(dupes, []);
  assert.ok(!html.includes('صفحة #أداة'), 'tool entry rendered as a numbered page');
  assert.ok(!html.includes('Plan أداة8'), 'placeholder tool name published');
  assert.ok(!/\bPlan\s+[0-9a-f]{8,}\b/i.test(html), 'leaked id in the timeline');
});

test('page 905 no longer exposes the internal idea id', () => {
  const page = read('pages/905.html');
  assert.ok(!page.includes('E18a613aa5'));
  assert.match(page, /<title>LocalForge —/);
});

test('index renderer labels tool markers as tools and pages with numbers', () => {
  const html = generateIndexHTML([
    { number: 905, slug: '905', title: 'LocalForge — خطة مشروع كاملة', date: '2026-12-12T15:50:21.672Z' },
    { slug: '../tools/bmi-calculator', title: 'BodyMetric', date: '2026-10-11T07:00:00.000Z', kind: 'tool' },
  ]);
  assert.ok(html.includes('data-tool="bmi-calculator"'));
  assert.ok(html.includes('<div class="tl-date">أداة</div>'));
  assert.ok(html.includes('<div class="tl-date">صفحة #905</div>'));
  assert.ok(!html.includes('صفحة #undefined'));
});
