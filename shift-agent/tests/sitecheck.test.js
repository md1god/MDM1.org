import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSite, subscribe, weeklyReportText, alertText, checkText } from '../src/sitecheck.js';

class FakeSiteStore {
  constructor() { this.sites = []; }
  async createSite(site) {
    if (this.sites.some((s) => s.email === site.email && s.host === site.host)) throw new Error('duplicate');
    this.sites.push({ ...site, verified: 0, active: 1, fail_streak: 0, last_status: 'unknown' });
  }
  async getSiteByToken(token) { return this.sites.find((s) => s.token === token) || null; }
  async findSiteByEmailHost(email, host) { return this.sites.find((s) => s.email === email && s.host === host) || null; }
  async verifySite(token) { const s = this.getSiteByToken(token); if (s) s.verified = 1; return !!s; }
}

const site = { id: 's_1', host: 'example.com', url: 'https://example.com', email: 'owner@example.com' };

test('a healthy site records status, latency, SSL and blocklist', async () => {
  const check = await checkSite(site, {
    now: new Date('2026-12-16T10:00:00Z'),
    fetch: async () => ({ status: 200, url: 'https://example.com/', body: { cancel: async () => {} } }),
    sslInfo: async () => ({ days: 45 }),
    blocklistInfo: async () => ({ blocked: false }),
  });
  assert.equal(check.ok, true);
  assert.equal(check.httpStatus, 200);
  assert.equal(check.httpsOk, true);
  assert.equal(check.sslDays, 45);
  assert.equal(check.blocklisted, false);
  assert.ok(check.latencyMs >= 0);
});

test('a 5xx response is a failure and is recorded as such', async () => {
  const check = await checkSite(site, {
    fetch: async () => ({ status: 503, url: 'https://example.com/', body: { cancel: async () => {} } }),
    sslInfo: async () => ({ days: 10 }),
    blocklistInfo: async () => ({ blocked: false }),
  });
  assert.equal(check.ok, false);
  assert.equal(check.httpStatus, 503);
  assert.match(check.detail, /HTTP 503/);
});

test('a thrown fetch is a failure, not a crash', async () => {
  const check = await checkSite(site, {
    fetch: async () => { throw new Error('timeout'); },
    sslInfo: async () => ({ days: null, error: 'no certificate found' }),
    blocklistInfo: async () => ({ blocked: false }),
  });
  assert.equal(check.ok, false);
  assert.match(check.detail, /timeout/);
});

test('subscription requires a valid URL, email and explicit consent', async () => {
  const store = new FakeSiteStore();
  assert.equal((await subscribe({}, store, { url: 'localhost', email: 'owner@example.com', consent: true })).status, 400);
  assert.equal((await subscribe({}, store, { url: 'example.com', email: 'bad', consent: true })).status, 400);
  assert.equal((await subscribe({}, store, { url: 'example.com', email: 'owner@example.com' })).status, 400);
  const ok = await subscribe({}, store, { url: 'example.com', email: 'Owner@Example.com', consent: true });
  assert.equal(ok.ok, true);
  assert.equal(ok.host, 'example.com');
  assert.ok(ok.token.length >= 32);
  assert.equal(store.sites[0].email, 'owner@example.com');
});

test('the same email and host cannot subscribe twice', async () => {
  const store = new FakeSiteStore();
  await subscribe({}, store, { url: 'https://example.com/path', email: 'owner@example.com', consent: true });
  const again = await subscribe({}, store, { url: 'example.com', email: 'owner@example.com', consent: true });
  assert.equal(again.ok, false);
  assert.equal(again.status, 409);
});

test('report and alert text carry the host, HTTP state and SSL days', () => {
  const check = { ok: true, httpStatus: 200, httpsOk: true, latencyMs: 120, sslDays: 30, blocklisted: false, detail: '' };
  const weekly = weeklyReportText({ host: 'example.com' }, [{ ...check, latency_ms: 120, http_status: 200, ssl_days: 30 }]);
  assert.ok(weekly.includes('example.com'));
  assert.ok(weekly.includes('30'));
  const alert = alertText({ host: 'example.com', url: 'https://example.com' }, check, ['slow']);
  assert.ok(alert.includes('الاستجابة بطيئة'));
  assert.ok(checkText({ url: 'https://example.com' }, check).includes('HTTP: 200'));
});
