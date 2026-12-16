import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseBudget, detectLang, classifyLead, replyTemplate, replyProblems,
  hostFromUrl, normalizeSiteUrl, emailLooksValid, nextCheckVerdict,
  sslDaysLeft, stableId,
} from '../src/util.js';

const now = new Date('2026-12-16T10:00:00Z');

test('parseBudget reads the common shapes and keeps the higher range bound', () => {
  assert.deepEqual(parseBudget('Budget: $1,200'), { amount: 1200, currency: 'USD' });
  assert.deepEqual(parseBudget('presupuesto 450€'), { amount: 450, currency: 'EUR' });
  assert.deepEqual(parseBudget('USD 100-250 for the fix'), { amount: 250, currency: 'USD' });
  assert.equal(parseBudget('no price mentioned'), null);
});

test('detectLang distinguishes Arabic, Spanish and English', () => {
  assert.equal(detectLang('محتاج مساعدة في موقعي'), 'ar');
  assert.equal(detectLang('Hola, necesito arreglar mi sitio web'), 'es');
  assert.equal(detectLang('Hello, I need help with my website'), 'en');
});

test('a real website repair request fits', () => {
  const cls = classifyLead({
    title: 'WordPress site hacked, need fix',
    body: 'My WordPress site is broken after an update. Budget $150. Need it fixed this week.',
    postedAt: new Date(now.getTime() - 3600000).toISOString(),
  }, now);
  assert.equal(cls.fits, true);
  assert.equal(cls.hardIgnore, false);
  assert.equal(cls.requiresOwner, false);
  assert.ok(cls.score >= 3);
});

test('sales posts are ignored', () => {
  const cls = classifyLead({ title: 'Vendo cuentas de CapCut lo mejor en precio', body: 'promoción' }, now);
  assert.equal(cls.sales, true);
  assert.equal(cls.hardIgnore, true);
  assert.equal(cls.fits, false);
});

test('payment or subscription requirements are ignored', () => {
  const cls = classifyLead({
    title: 'Website developer needed',
    body: 'Registration fee required to apply. Build a landing page.',
  }, now);
  assert.equal(cls.hardIgnore, true);
  assert.equal(cls.fits, false);
});

test('identity checks and NDAs are surfaced to the owner instead of dropped', () => {
  const cls = classifyLead({
    title: 'Fix a React website',
    body: 'We need a developer to fix our React site. KYC identity verification required. Budget $120.',
  }, now);
  assert.equal(cls.fits, true);
  assert.equal(cls.requiresOwner, true);
  assert.ok(cls.blockers.includes('identity'));
});

test('budgets above $200 always need the owner', () => {
  const cls = classifyLead({
    title: 'Corporate website and WordPress',
    body: 'Need a responsive corporate site. Budget $500.',
  }, now);
  assert.equal(cls.fits, true);
  assert.equal(cls.requiresOwner, true);
});

test('currency is converted before the $200 owner threshold', () => {
  const small = classifyLead({
    title: 'Fix my WordPress site',
    body: 'Small bug on my website. Budget ₹2,000 INR.',
  }, now);
  assert.equal(small.budget.currency, 'INR');
  assert.equal(small.requiresOwner, false, '₹2,000 is about $24, below the threshold');

  const large = classifyLead({
    title: 'Fix my WordPress site',
    body: 'Big migration on my website. Budget ₹60,000 INR.',
  }, now);
  assert.equal(large.requiresOwner, true, '₹60,000 is about $720, above the threshold');
});

test('the template mentions the real starting price and the service link', () => {
  for (const lang of ['ar', 'en', 'es', 'fr', 'de', 'pt']) {
    const text = replyTemplate(lang, { title: 'Fix my site' });
    assert.ok(text.includes('49'), lang + ' price');
    assert.match(text, /(^|\s)https:\/\/mdm1\.org\/services\/(\s|$)/, lang + ' link');
    assert.equal(replyProblems(text, lang), '');
  }
});

test('reply guard rejects invented claims, contact details and missing facts', () => {
  assert.equal(replyProblems('I have 10 years of experience and a portfolio. 49 USD https://mdm1.org/services/', 'en'), 'unsupported claim');
  assert.equal(replyProblems('Mail me at a@b.com. 49 USD https://mdm1.org/services/', 'en'), 'contains an email address');
  assert.equal(replyProblems('I can fix this carefully and quickly, just send the page URL and the error message.', 'en'), 'missing 49 USD price');
  assert.equal(replyProblems('I can help with this website fix for 49 USD, send the details.', 'en'), 'missing service link');
});

test('host validation rejects local, IP and malformed values', () => {
  assert.equal(hostFromUrl('https://Example.com/path'), 'example.com');
  assert.equal(hostFromUrl('localhost'), null);
  assert.equal(hostFromUrl('http://127.0.0.1'), null);
  assert.equal(hostFromUrl('not a url'), null);
  assert.equal(normalizeSiteUrl('example.com'), 'https://example.com/');
  assert.equal(normalizeSiteUrl('javascript:alert(1)'), null);
});

test('email validation is strict enough for a public form', () => {
  assert.equal(emailLooksValid('owner@example.com'), true);
  assert.equal(emailLooksValid('owner@example'), false);
  assert.equal(emailLooksValid('a@b.com\nBcc: x@y.com'), false);
});

test('two consecutive failures are needed before a down alert', () => {
  const first = nextCheckVerdict({ fail_streak: 0, last_status: 'ok' }, { ok: false });
  assert.deepEqual(first.alerts, []);
  assert.equal(first.streak, 1);
  const second = nextCheckVerdict({ fail_streak: 1, last_status: 'down' }, { ok: false });
  assert.deepEqual(second.alerts, ['down']);
  const recovered = nextCheckVerdict({ fail_streak: 2, last_status: 'down' }, { ok: true });
  assert.ok(recovered.alerts.includes('recovered'));
});

test('SSL and latency thresholds alert', () => {
  assert.deepEqual(nextCheckVerdict({ fail_streak: 0, last_status: 'ok' }, { ok: true, ssl_days: 10 }).alerts, ['ssl_expiring']);
  assert.deepEqual(nextCheckVerdict({ fail_streak: 0, last_status: 'ok' }, { ok: true, latency_ms: 5000 }).alerts, ['slow']);
  assert.equal(sslDaysLeft('2026-12-26T00:00:00Z', now), 9);
});

test('stable ids are deterministic and differ per source', () => {
  assert.equal(stableId('a|1'), stableId('a|1'));
  assert.notEqual(stableId('a|1'), stableId('b|1'));
  assert.match(stableId('a|1'), /^[0-9a-f]{16}$/);
});
