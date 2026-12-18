import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDailyReport, missingSecrets, sameSecret, sourceErrors } from '../src/index.js';
import { parseCallback, verdictKeyboard, escapeHtml } from '../src/telegram.js';

const now = new Date('2026-12-16T09:00:00Z');

test('an empty day still contains an actionable idea and honest revenue', () => {
  const report = buildDailyReport({ stats: { leads: 0, queued: 0, posted: 0, sites: 0 }, leads: [], runs: [], now });
  assert.ok(report.text.includes('لا توجد فرصة مؤكدة اليوم'));
  assert.ok(report.text.includes('فكرة قابلة للتنفيذ'));
  assert.ok(report.text.includes('0 USD'));
});

test('the report lists at most three leads and escapes their text', () => {
  const leads = [1, 2, 3, 4].map((i) => ({
    id: 'a'.repeat(16), source: 'forobeta', title: i === 1 ? '<script>alert(1)</script>' : 'Lead ' + i,
    url: 'https://forobeta.com/temas/x.' + i + '/', status: 'queued', budget: { amount: 100, currency: 'USD' },
  }));
  const report = buildDailyReport({ stats: { leads: 4, queued: 4, posted: 0, sites: 1 }, leads, runs: [], now });
  assert.ok(!report.text.includes('<script>'));
  assert.ok(report.text.includes('&lt;script&gt;'));
  assert.ok(report.text.includes('Lead 2'));
  assert.ok(report.text.includes('Lead 3'));
  assert.ok(!report.text.includes('Lead 4'), 'only the top three are listed');
  assert.equal(report.keyboard.length, 3);
});

test('a foreign-currency budget also shows its USD equivalent', () => {
  const leads = [{ id: 'b'.repeat(16), source: 'forobeta', title: 'Lead', url: 'https://forobeta.com/temas/x/', status: 'queued', budget: { amount: 5000, currency: 'EGP' } }];
  const report = buildDailyReport({ stats: { leads: 1, queued: 1, posted: 0, sites: 0 }, leads, runs: [], now });
  assert.ok(report.text.includes('EGP 5000'));
  assert.ok(report.text.includes('≈ 100 USD'));
});

test('reddit 403/invalid-json noise is hidden and errors are deduped', () => {
  assert.deepEqual(sourceErrors([
    'reddit: reddit blocked: forhire: 403; freelance_forhire: 403',
    'reddit: invalid json',
    'codeur: 500',
    'codeur: 500',
  ]), ['codeur: 500']);
  const report = buildDailyReport({ stats: { leads: 0, queued: 0, posted: 0, sites: 0 }, leads: [],
    runs: [{ errors: ['reddit: reddit blocked: forhire: 403'] }], now });
  assert.ok(!report.text.includes('مصادر تعذّر قراءتها'), 'no noise line when nothing real failed');
});

test('callback data is strict and short enough for Telegram', () => {
  const id = '0123456789abcdef';
  assert.deepEqual(parseCallback('a:' + id), { action: 'approve', leadId: id });
  assert.deepEqual(parseCallback('s:' + id), { action: 'skip', leadId: id });
  assert.equal(parseCallback('a:not-an-id'), null);
  assert.equal(parseCallback('x:' + id), null);
  const kb = verdictKeyboard([{ id }, { id }]);
  for (const row of kb) for (const btn of row) assert.ok(Buffer.byteLength(btn.callback_data) <= 64);
});

test('secrets are reported by name only', () => {
  const missing = missingSecrets({});
  assert.ok(missing.includes('GROQ_API_KEY'));
  assert.ok(missing.includes('TELEGRAM_* or MDM1_NOTIFY_*'), 'telegram names only, either transport');
  assert.ok(missing.every((n) => !/=/.test(n) && n.length < 60));
});

test('shared-secret comparison is exact', () => {
  assert.equal(sameSecret('abc', 'abc'), true);
  assert.equal(sameSecret('abc', 'abd'), false);
  assert.equal(sameSecret('', ''), false);
});

test('escapeHtml covers the three characters Telegram parse_mode cares about', () => {
  assert.equal(escapeHtml('<b>&</b>'), '&lt;b&gt;&amp;&lt;/b&gt;');
});
