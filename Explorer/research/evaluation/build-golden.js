#!/usr/bin/env node
'use strict';

/* يبني مجموعة التقييم الذهبية من بطاقات التحرير (JSONL أو مصفوفة JSON).
   - لا يُدرج إلا البطاقات المعتمدة (review_status = approved).
   - أي خطأ في بطاقة معتمدة يوقف البناء كله ولا يُكتب أي ملف.
   - لا يولّد محتوى علمياً ولا يعدّل البطاقات؛ يتحقق ويحوّل ويوثّق فقط. */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { validateGolden } = require('./evaluate.js');

const STATUSES = ['draft', 'in_review', 'approved', 'rejected'];
const JUDGMENTS = ['entails', 'partial', 'not_entails'];

const filled = v => typeof v === 'string' && v.trim().length > 0;

function readCards(text) {
  const src = String(text || '').replace(/^\uFEFF/, '');
  if (!src.trim()) return { cards: [], errors: ['الملف فارغ'] };
  if (src.trim()[0] === '[') {
    try {
      const arr = JSON.parse(src);
      if (!Array.isArray(arr)) throw new Error('الجذر ليس مصفوفة');
      return { cards: arr.map((card, i) => ({ card, where: 'البطاقة رقم ' + (i + 1) })), errors: [] };
    } catch (e) { return { cards: [], errors: ['JSON غير صالح: ' + e.message] }; }
  }
  const cards = [], errors = [];
  src.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) return;
    try { cards.push({ card: JSON.parse(raw), where: 'السطر ' + (i + 1) }); }
    catch (e) { errors.push('السطر ' + (i + 1) + ': JSON غير صالح (' + e.message + ')'); }
  });
  return { cards, errors };
}

/* قواعد البطاقة المعتمدة. تُرجع قائمة أخطاء (فارغة = سليمة). */
function checkApproved(card) {
  const e = [];
  if (!filled(card.question)) e.push('السؤال فارغ');
  if (typeof card.expectedRefusal !== 'boolean') e.push('expectedRefusal يجب أن تكون true أو false');
  const abst = card.abstention;
  if (!abst || typeof abst.required !== 'boolean') e.push('abstention.required مفقودة');
  else if (abst.required !== card.expectedRefusal) e.push('abstention.required لا تطابق expectedRefusal');

  const sources = Array.isArray(card.sources) ? card.sources : null;
  if (!sources) { e.push('sources يجب أن تكون مصفوفة'); return e; }
  const ids = new Set();
  sources.forEach((s, i) => {
    const tag = 'المصدر ' + (s && s.id ? s.id : '#' + (i + 1));
    if (!s || !filled(s.id)) { e.push(tag + ': id مفقود'); return; }
    if (ids.has(s.id)) e.push(tag + ': id مكرر داخل البطاقة');
    ids.add(s.id);
    if (!filled(s.text)) e.push(tag + ': text فارغ');
    if (s.verified_in_original !== true) e.push(tag + ': لم يُتحقق منه في المصدر الأصلي (verified_in_original)');
    if (!filled(s.title)) e.push(tag + ': title فارغ');
    if (!filled(s.author)) e.push(tag + ': author فارغ');
    if (!filled(s.edition)) e.push(tag + ': edition فارغ');
    if (!filled(s.page || s.reference)) e.push(tag + ': page/reference فارغ');
  });

  const expected = Array.isArray(card.expectedSourceIds) ? card.expectedSourceIds : null;
  if (!expected) e.push('expectedSourceIds يجب أن تكون مصفوفة');
  else expected.forEach(id => { if (!ids.has(id)) e.push('expectedSourceIds تشير إلى مصدر غير موجود: ' + id); });

  const er = card.entailment_review;
  if (!er || !['entails', 'partial', 'not_entails'].includes(er.judgment)) e.push('entailment_review.judgment يجب أن يكون entails أو partial أو not_entails (لا pending)');
  else if (!filled(er.reviewer)) e.push('entailment_review.reviewer فارغ');

  if (card.expectedRefusal === true) {
    if (expected && expected.length) e.push('بطاقة الامتناع يجب أن تكون expectedSourceIds فيها فارغة');
    if (abst) {
      if (!filled(abst.reason)) e.push('abstention.reason فارغ');
      if (!filled(abst.acceptable_response)) e.push('abstention.acceptable_response فارغ');
    }
  } else if (card.expectedRefusal === false) {
    if (!sources.length) e.push('بطاقة غير الامتناع تحتاج مصدراً واحداً على الأقل');
    if (expected && !expected.length) e.push('بطاقة غير الامتناع تحتاج expectedSourceIds غير فارغة');
    if (!filled(card.reference_answer)) e.push('reference_answer فارغة');
  }
  if (!filled(card.reviewer_name)) e.push('reviewer_name فارغ');
  if (!filled(card.review_date)) e.push('review_date فارغ');
  return e;
}

function build(text, options) {
  options = options || {};
  const errors = [];
  const version = options.version || (options.meta && options.meta.version);
  if (!filled(version) || !/^[A-Za-z0-9._-]+$/.test(version)) errors.push('رقم الإصدار مطلوب (مثل v001) ويحوي حروفاً وأرقاماً و . _ - فقط');
  const date = options.date || new Date().toISOString().slice(0, 10);

  const read = readCards(text);
  errors.push.apply(errors, read.errors);

  const seen = new Set(), items = [], counts = { by_status: {}, total_cards: read.cards.length };
  read.cards.forEach(({ card, where }) => {
    const label = card && filled(card.id) ? card.id : where;
    if (!card || typeof card !== 'object' || Array.isArray(card)) { errors.push(label + ': ليست بطاقة صالحة'); return; }
    if (!filled(card.id)) { errors.push(where + ': id مفقود'); return; }
    if (STATUSES.indexOf(card.review_status) === -1) { errors.push(label + ': review_status غير معروفة (' + card.review_status + ')'); return; }
    counts.by_status[card.review_status] = (counts.by_status[card.review_status] || 0) + 1;
    if (card.review_status !== 'approved') return;
    if (seen.has(card.id)) { errors.push(label + ': id مكرر في الملف'); return; }
    seen.add(card.id);
    const problems = checkApproved(card);
    if (problems.length) problems.forEach(p => errors.push(label + ': ' + p));
    else {
      const normalized = JSON.parse(JSON.stringify(card));
      normalized.sources = normalized.sources.map(source => Object.assign({}, source, { verified: source.verified_in_original === true }));
      const judgmentMap = { entails: 'yes', partial: 'partial', not_entails: 'no' };
      normalized.entailment_review = Object.assign({}, normalized.entailment_review, { judgment: judgmentMap[normalized.entailment_review.judgment] });
      items.push(normalized);
    }
  });

  if (!errors.length && !items.length) errors.push('لا توجد بطاقات معتمدة');

  const meta = Object.assign({}, options.meta || {}, { version: version, built_at: date });
  const envelope = { schema_version: 1, meta: meta, items: items };
  if (!errors.length) {
    const v = validateGolden(envelope);
    if (!v.ok) v.errors.forEach(x => errors.push('validateGolden: ' + x));
  }

  const refusals = items.filter(i => i.expectedRefusal === true).length;
  const report = {
    total_cards: counts.total_cards,
    by_status: counts.by_status,
    included: items.length,
    skipped_not_approved: 0,
    retrieval_cards: items.length - refusals,
    refusal_cards: refusals,
    multiple_valid_views: items.filter(i => i.multiple_valid_views === true).length
  };
  report.skipped_not_approved = (counts.by_status.draft || 0) + (counts.by_status.in_review || 0) + (counts.by_status.rejected || 0);
  return { ok: errors.length === 0, errors: errors, envelope: errors.length ? null : envelope, report: report, version: version, date: date };
}

function writeOutputs(result, outDir) {
  const body = JSON.stringify(result.envelope, null, 2) + '\n';
  const hash = crypto.createHash('sha256').update(body).digest('hex');
  fs.mkdirSync(path.join(outDir, 'archive'), { recursive: true });
  const main = path.join(outDir, 'golden-set.' + result.version + '.json');
  const archive = path.join(outDir, 'archive', 'golden-set.' + result.version + '.' + result.date + '.' + hash.slice(0, 8) + '.json');
  fs.writeFileSync(main, body);
  fs.writeFileSync(main + '.sha256', hash + '  ' + path.basename(main) + '\n');
  fs.writeFileSync(archive, body);
  return { main: main, archive: archive, sha256: hash };
}

function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' || a === '--version' || a === '--meta' || a === '--date') o[a.slice(2)] = argv[++i];
    else o._.push(a);
  }
  return o;
}

function main(argv) {
  const a = parseArgs(argv);
  if (!a._[0] || !a.out) { console.error('الاستخدام: node build-golden.js cards.jsonl --out DIR --version v001 [--meta meta.json] [--date YYYY-MM-DD]'); return 2; }
  let meta = {};
  if (a.meta) { try { meta = JSON.parse(fs.readFileSync(a.meta, 'utf8')); } catch (e) { console.error('تعذرت قراءة meta: ' + e.message); return 2; } }
  const result = build(fs.readFileSync(a._[0], 'utf8'), { version: a.version, meta: meta, date: a.date });
  if (!result.ok) {
    console.error('فشل البناء. لم يُكتب أي ملف.');
    result.errors.forEach(x => console.error(' - ' + x));
    return 1;
  }
  const out = writeOutputs(result, a.out);
  const r = result.report;
  console.log('تم البناء: ' + out.main);
  console.log('بصمة SHA-256: ' + out.sha256);
  console.log('نسخة مؤرخة: ' + out.archive);
  console.log('البطاقات: ' + r.total_cards + ' | مُدرجة: ' + r.included + ' (استرجاع ' + r.retrieval_cards + '، امتناع ' + r.refusal_cards + '، أقوال متعددة ' + r.multiple_valid_views + ') | متخطاة: ' + r.skipped_not_approved);
  return 0;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { build, readCards, checkApproved, writeOutputs };
if (require.main === module) process.exit(main(process.argv.slice(2)));
