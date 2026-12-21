import test from 'node:test';
import assert from 'node:assert/strict';
import { scoutOnce, threadIdFor } from '../src/scout.js';
import { toIsoDay } from '../src/util.js';

class FakeStore {
  constructor() {
    this.leads = new Map();
    this.replies = [];
    this.runs = [];
  }
  async insertLead(lead) {
    const key = `${lead.source}|${lead.externalId}`;
    for (const l of this.leads.values()) {
      if (`${l.source}|${l.externalId}` === key) return 'duplicate';
    }
    this.leads.set(lead.id, { ...lead });
    return 'inserted';
  }
  async getLead(id) { return this.leads.get(id) || null; }
  async updateLead(id, patch) { Object.assign(this.leads.get(id), patch); }
  async insertReply(r) { this.replies.push({ ...r }); }
  async countPostedToday(day) {
    return this.replies.filter((r) => r.status === 'posted' && String(r.postedAt || '').slice(0, 10) === day).length;
  }
  async countQueuedToday(day) {
    return this.replies.filter((r) => r.status === 'queued' && String(r.createdAt || '').slice(0, 10) === day).length;
  }
  async threadReplied(threadId) {
    return this.replies.some((r) => r.threadId === threadId && ['queued', 'posted'].includes(r.status));
  }
  async recordRun(run) { this.runs.push(run); }
  async listLeads(status) { return [...this.leads.values()].filter((l) => l.status === status); }
}

function fakeFetchers(forobetaItems, hnItems = []) {
  const empty = async () => [];
  return {
    fetchHackerNews: async () => hnItems,
    fetchGithubBounties: empty,
    fetchReddit: empty,
    fetchFreelancer: empty,
    fetchCodeur: empty,
    fetchPeoplePerHour: empty,
    fetchForoBeta: async () => forobetaItems,
    fetchWorkana: empty,
  };
}

const now = new Date('2026-12-16T12:00:00Z');

test('thread ids are extracted for ForoBeta and kept as URLs elsewhere', () => {
  assert.equal(threadIdFor('forobeta', 'https://forobeta.com/temas/ayuda-web.12345/'), '12345');
  assert.equal(threadIdFor('hn', 'https://news.ycombinator.com/item?id=1'), 'https://news.ycombinator.com/item?id=1');
});

test('scout queues one public ForoBeta request, flags owner decisions, skips sales', async () => {
  const store = new FakeStore();
  const items = [
    {
      source: 'forobeta', externalId: '12345', url: 'https://forobeta.com/temas/ayuda-web.12345/',
      title: 'Ayuda con mi web WordPress no funciona', body: 'Hola, mi sitio WordPress da error 500 y necesito ayuda urgente. Presupuesto 100 USD.',
      postedAt: new Date(now.getTime() - 3600000).toISOString(), lang: 'es',
    },
    {
      source: 'forobeta', externalId: '22222', url: 'https://forobeta.com/temas/vendo-cuentas.22222/',
      title: 'Vendo cuentas CapCut lo mejor en precio', body: 'Promoción, cuentas privadas baratas.',
      postedAt: now.toISOString(), lang: 'es',
    },
    {
      source: 'forobeta', externalId: '33333', url: 'https://forobeta.com/temas/kyc-web.33333/',
      title: 'Necesito arreglar mi web', body: 'KYC identity verification required. Presupuesto 150 USD.',
      postedAt: now.toISOString(), lang: 'es',
    },
    {
      source: 'forobeta', externalId: '44444', url: 'https://forobeta.com/temas/corporativa.44444/',
      title: 'Sitio corporativo WordPress', body: 'Necesito un sitio corporativo responsive. Presupuesto 500 USD.',
      postedAt: now.toISOString(), lang: 'es',
    },
    {
      source: 'forobeta', externalId: '12345', url: 'https://forobeta.com/temas/ayuda-web.12345/',
      title: 'duplicate of the first request', body: 'same URL',
      postedAt: now.toISOString(), lang: 'es',
    },
  ];
  const hn = [{
    source: 'hn', externalId: 'hn-1', url: 'https://news.ycombinator.com/item?id=1',
    title: 'Need help fixing my website', body: 'My WordPress site is broken, budget $80.',
    postedAt: new Date(now.getTime() - 7200000).toISOString(), lang: 'en',
  }];
  const run = await scoutOnce({ store, now, fetchers: fakeFetchers(items, hn), ai: null });
  assert.equal(run.found, 5);
  assert.equal(run.queued, 0, 'the scout must never auto-queue a public reply');
  assert.equal(run.needsOwner, 3, 'KYC, $500 and clean public replies all require owner approval');
  assert.equal(run.drafted, 4, 'every fitting request gets an honest draft');

  const review = store.replies.find((r) => r.status === 'needs_owner');
  assert.ok(review);
  assert.ok(review.text.includes('49'));
  assert.match(review.text, /(^|\s)https:\/\/mdm1\.org\/services\/(\s|$)/);

  const leads = [...store.leads.values()];
  assert.equal(leads.filter((l) => l.status === 'skipped').length, 1, 'sales post skipped');
  assert.equal(leads.filter((l) => l.status === 'needs_owner').length, 3);
  assert.ok(leads.some((l) => l.status === 'drafted' && l.source === 'hn'));
});

test('a second run does not duplicate or re-draft the same requests', async () => {
  const store = new FakeStore();
  const items = [{
    source: 'forobeta', externalId: '55555', url: 'https://forobeta.com/temas/web.55555/',
    title: 'Ayuda con mi sitio web', body: 'Mi sitio WordPress está lento y necesito ayuda. Presupuesto 90 USD.',
    postedAt: now.toISOString(), lang: 'es',
  }];
  await scoutOnce({ store, now, fetchers: fakeFetchers(items), ai: null });
  const replies = store.replies.length;
  const second = await scoutOnce({ store, now, fetchers: fakeFetchers(items), ai: null });
  assert.equal(second.duplicates, 1);
  assert.equal(store.replies.length, replies);
});

test('the daily approved-reply cap turns new requests into drafts, not queue items', async () => {
  const store = new FakeStore();
  const day = toIsoDay(now);
  for (let i = 0; i < 5; i += 1) {
    store.replies.push({ status: 'posted', postedAt: day + 'T08:00:00Z', threadId: 'x' + i, createdAt: day + 'T08:00:00Z' });
  }
  const items = [{
    source: 'forobeta', externalId: '66666', url: 'https://forobeta.com/temas/web.66666/',
    title: 'Ayuda con mi web', body: 'Necesito arreglar mi WordPress. Presupuesto 80 USD.',
    postedAt: now.toISOString(), lang: 'es',
  }];
  const run = await scoutOnce({ store, now, fetchers: fakeFetchers(items), ai: null });
  assert.equal(run.queued, 0);
  const lead = [...store.leads.values()][0];
  assert.equal(lead.status, 'drafted');
  assert.match(lead.reason, /daily approved-reply limit/);
});

test('an already answered thread is never queued twice', async () => {
  const store = new FakeStore();
  store.replies.push({ status: 'posted', threadId: '77777', postedAt: now.toISOString(), createdAt: now.toISOString() });
  const items = [{
    source: 'forobeta', externalId: '77777', url: 'https://forobeta.com/temas/web.77777/',
    title: 'Ayuda con mi web', body: 'Necesito arreglar WordPress. Presupuesto 70 USD.',
    postedAt: now.toISOString(), lang: 'es',
  }];
  const run = await scoutOnce({ store, now, fetchers: fakeFetchers(items), ai: null });
  assert.equal(run.queued, 0);
  const lead = [...store.leads.values()][0];
  assert.equal(lead.status, 'drafted');
  assert.match(lead.reason, /already replied/);
});
