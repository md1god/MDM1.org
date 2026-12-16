'use strict';
/* Social Growth pure logic: dedupe, URL identity, contextual comments,
   approval binding and honest counters. */
const test = require('node:test');
const assert = require('node:assert/strict');
const SG = require('../office/social-growth');

test('group and post URLs get one canonical identity (tracking stripped)', () => {
  const a = SG.normalizeUrl('https://www.facebook.com/groups/12345/?ref=share&mibextid=abc');
  const b = SG.normalizeUrl('facebook.com/groups/12345');
  assert.equal(a.ok, true);
  assert.equal(a.kind, 'group');
  assert.equal(a.id, 'fbg-12345');
  assert.equal(a.url, b.url, 'the same group has one URL whatever the tracking params');
  const post = SG.normalizeUrl('https://www.facebook.com/permalink.php?story_fbid=111&id=222&fbclid=zzz');
  assert.equal(post.kind, 'post');
  assert.equal(post.id, 'fbp-111-222');
  assert.ok(!post.url.includes('fbclid'));
  assert.equal(SG.normalizeUrl('https://www.facebook.com/groups/12345/posts/9900/?ref=x').kind, 'post');
  assert.equal(SG.normalizeUrl('https://www.facebook.com/groups/12345/posts/9900/?ref=x').id, 'fbp-g9900');
  assert.equal(SG.normalizeUrl('https://www.instagram.com/p/ABCdef/?igsh=xyz').id, 'ig-ABCdef');
  assert.equal(SG.normalizeUrl('https://www.reddit.com/r/webdev/comments/abc123/t/').id, 'rd-abc123');
  assert.equal(SG.normalizeUrl('https://x.com/u/status/999').id, 'x-999');
  assert.equal(SG.normalizeUrl('https://example.com/whatever').ok, false);
  assert.equal(SG.normalizeUrl('javascript:alert(1)').ok, false);
  assert.equal(SG.normalizeUrl('').ok, false);
});

test('discovery parses pasted text once per URL and never invents entries', () => {
  const out = SG.parseDiscovery('شوف https://www.facebook.com/groups/1/ و https://www.facebook.com/groups/1/?ref=x وبوست https://x.com/a/status/5 ونص بلا رابط');
  assert.equal(out.groups.length, 1, 'the same group twice is one record');
  assert.equal(out.posts.length, 1);
  assert.deepEqual(out.invalid, []);
  const junk = SG.parseDiscovery('https://example.com/nope');
  assert.equal(junk.groups.length + junk.posts.length, 0);
  assert.equal(junk.invalid.length, 1);
});

test('dedupe keeps the first record per key and never mutates the input', () => {
  const items = [{ id: 'a', n: 1 }, { id: 'a', n: 2 }, { id: 'b', n: 3 }];
  const out = SG.dedupe(items, (x) => x.id);
  assert.deepEqual(out.map((x) => x.n), [1, 3]);
  assert.equal(items.length, 3);
});

test('fingerprints are stable across whitespace/diacritics and differ by content', () => {
  assert.equal(SG.fingerprint('مرحبا  بالعالم'), SG.fingerprint('مرحبا بالعالم'));
  assert.equal(SG.fingerprint('مَرْحَبًا بالعالم'), SG.fingerprint('مرحبا بالعالم'));
  assert.notEqual(SG.fingerprint('نص أول'), SG.fingerprint('نص ثانٍ'));
});

test('group classification scores relevance and extracts join terms', () => {
  const good = SG.classifyGroup({ name: 'WordPress Developers', about: 'Group for web developers. Rules: no spam. Join to post.', url: 'https://www.facebook.com/groups/wp/' });
  const weak = SG.classifyGroup({ name: 'Crypto Casino Deals', about: 'betting offers' });
  assert.ok(good.relevance > weak.relevance);
  assert.ok(good.tags.includes('wordpress'));
  assert.ok(good.joinTerms.some((t) => /rules/i.test(t)));
});

test('inbound comments are classified without over-claiming', () => {
  const lead = SG.classifyInbound('موقعي لا يعمل، كم سعر الإصلاح؟ الميزانية 100 دولار');
  assert.equal(lead.intent, 'lead');
  assert.ok(lead.leadScore >= 70);
  assert.equal(SG.classifyInbound('مشكوور على الأداة يا جماعة').intent, 'thanks');
  assert.equal(SG.classifyInbound('crypto casino loan https://a https://b').intent, 'spam');
  assert.equal(SG.classifyInbound('كيف أحفظ الملف؟').intent, 'question');
});

test('comments are contextual, useful-first and never an ad by default', () => {
  const bug = SG.suggestComments({ excerpt: 'My WordPress site shows error 500 and is broken' });
  assert.ok(bug.length >= 2);
  assert.ok(bug.every((v) => v.includesLink === false), 'no service link when the post did not ask for a service');
  assert.ok(bug[0].text.includes('Console'), 'debug advice fits the bug context');
  assert.notEqual(bug[0].text, bug[1].text, 'variants are not duplicates');

  const price = SG.suggestComments({ excerpt: 'I need a developer, what is the price?' }, { linkAllowed: true });
  assert.ok(price.some((v) => v.includesLink), 'the service link is offered when the post asks for a service and links are allowed');
  const hosts = (t) => SG.urlsIn(t).map((u) => u.hostname);
  assert.ok(price.filter((v) => v.includesLink).every((v) => hosts(v.text).includes('mdm1.org') && hosts(v.text).includes('md1usd.com')), 'every linked comment names both official sites');
  assert.ok(price.every((v) => v.text.startsWith('http') === false));

  const priceNoLinks = SG.suggestComments({ excerpt: 'I need a developer, what is the price?' }, { linkAllowed: false });
  assert.ok(priceNoLinks.every((v) => !v.includesLink), 'a platform that forbids links never gets one');

  const reddit = SG.suggestComments({ excerpt: 'I need a developer, what is the price?', platform: 'reddit' }, { linkAllowed: true });
  assert.ok(reddit.every((v) => !v.includesLink), 'Reddit comments never carry the service link, even when asked');
  assert.ok(reddit.length >= 1);
});

test('approval binding breaks when the text or the destination changes', () => {
  const binding = SG.approvalBinding({ platform: 'facebook', postUrl: 'https://www.facebook.com/groups/1/', text: 'تعليق مفيد أول' });
  assert.equal(SG.approvalStillValid(binding, { platform: 'facebook', postUrl: 'https://www.facebook.com/groups/1/', text: 'تعليق مفيد أول', status: 'pending' }), true);
  assert.equal(SG.approvalStillValid(binding, { platform: 'facebook', postUrl: 'https://www.facebook.com/groups/1/', text: 'تعليق مفيد معدّل', status: 'pending' }), false, 'edited text invalidates');
  assert.equal(SG.approvalStillValid(binding, { platform: 'facebook', postUrl: 'https://www.facebook.com/groups/2/', text: 'تعليق مفيد أول', status: 'pending' }), false, 'another destination invalidates');
  assert.equal(SG.approvalStillValid(binding, { platform: 'facebook', postUrl: 'https://www.facebook.com/groups/1/', text: 'تعليق مفيد أول', status: 'rejected' }), false);
});

test('counters: a suggestion or an approval is never a posted comment', () => {
  const st = SG.stats({
    groups: [{ id: 'g1' }, { id: 'g1' }, { id: 'g2' }],
    posts: [{ id: 'p1' }],
    comments: [
      { status: 'needs_review' },
      { status: 'approved' },
      { status: 'posted', postedUrl: 'https://www.facebook.com/groups/1/posts/9/' },
      { status: 'posted' },
      { status: 'rejected' }
    ],
    inbound: [{ intent: 'lead' }, { intent: 'question' }]
  });
  assert.equal(st.groups, 2);
  assert.equal(st.opportunities, 4, 'rejected is not an opportunity');
  assert.equal(st.approved, 2);
  assert.equal(st.posted, 1, 'posted without a real URL is not counted');
  assert.equal(st.leads, 1);
  assert.match(st.note, /ليس منشورًا/);
});

test('competitor reviews are classified, merged and answered with our real position', () => {
  const text = 'الدعم لا يرد أبدًا وانتظرت يومين على رد. الأسعار غالية جدًا مقارنة بما حصلت عليه.';
  const cls = SG.classifyComplaint(text);
  assert.ok(cls.counts.support >= 1, 'support complaint found');
  assert.ok(cls.counts.price >= 1, 'price complaint found');
  assert.equal(cls.severity, 2, 'support/quality complaints are severity 2');
  assert.ok(cls.quotes.length >= 1 && cls.quotes.length <= 3);
  assert.ok(!cls.quotes.join(' ').includes('@'), 'no emails kept');

  const first = SG.competitorProfile({ url: 'https://www.example-competitor.com/services', name: 'Rival Co', pricing: '20$/mo', strengths: 'fast، cheap' });
  assert.equal(first.id, 'cmp-host-example-competitor.com');
  assert.equal(first.url, 'https://www.example-competitor.com/services');
  assert.deepEqual(first.strengths, ['fast', 'cheap']);

  const second = SG.mergeCompetitor(first, { url: 'https://www.example-competitor.com/services', weaknesses: cls.counts, reviewQuotes: cls.quotes, reviewCount: 1 });
  assert.equal(second.id, first.id, 'the same competitor stays one record');
  assert.equal(second.weaknesses.support, cls.counts.support);
  assert.equal(second.reviewCount, 1);
  assert.deepEqual(second.strengths, first.strengths, 'strengths are kept');

  const third = SG.mergeCompetitor(second, { url: 'https://www.example-competitor.com/services', weaknesses: { support: 1 }, reviewCount: 1 });
  assert.equal(third.weaknesses.support, second.weaknesses.support + 1, 'review complaints accumulate');
  assert.equal(third.reviewCount, 2);

  for (const k of ['price', 'speed', 'support', 'quality', 'trust', 'complexity', 'privacy', 'missing']) {
    const pos = SG.counterPosition(k);
    assert.ok(pos.approach && pos.label, 'every complaint category has an answer: ' + k);
    assert.doesNotMatch(pos.approach, /\d+\s*%/, 'no invented percentage in our answer: ' + k);
  }
  assert.match(SG.counterPosition('price').approach, /49/);
  assert.match(SG.counterPosition('price').proof, /mdm1\.org\/services/);

  const sum = SG.competitorSummary([third]);
  assert.equal(sum.competitors, 1);
  assert.equal(sum.reviews, 2);
  assert.equal(sum.topWeaknesses[0].category, 'support');
});

test('the module never carries credentials', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'office', 'social-growth.js'), 'utf8');
  assert.doesNotMatch(src, /sk-[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{10,}|re_[A-Za-z0-9]{12,}|service_role|password\s*[:=]/i);
});
