#!/usr/bin/env node
/* Build a supervised fine-tuning (LoRA/SFT) dataset from licensed Arabic FAQ
   content owned by OpenCode. Every sample keeps its source URL and license;
   pages are split source-disjoint (a page never appears in two splits); a
   manifest records SHA-256 hashes and drop counts. Derived output, regenerable
   at any time.

   This prepares data only. It does not train, evaluate or adopt a model, and
   nothing here is evidence of consciousness. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const LICENSE = 'Licensed source owned by OpenCode';
export const MIN_QUESTION = 8;
export const MAX_QUESTION = 300;
export const MIN_ANSWER = 20;
export const MAX_ANSWER = 2000;
const SOURCE_DIRS = ['apps', 'pages', 'tools', 'guides', 'learn'];

/* Secret-looking content must never enter a training set. */
const SECRET_PATTERNS = [
  /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bsk-[A-Za-z0-9]{20,}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/,
  /\b\d{8,10}:AA[A-Za-z0-9_-]{25,}\b/
];
/* Personal contact data is out of scope for this corpus. */
const PII_PATTERNS = [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/, /(?:\+?\d[\d\s-]{8,}\d)/];

export function decodeEntities(text) {
  const named = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return String(text || '').replace(/&(nbsp|amp|lt|gt|quot|apos|#0*39|#x[0-9a-f]+|#\d+);/gi, (match, entity) => {
    const key = entity.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(named, key)) return named[key];
    if (/^#0*39$/.test(key)) return "'";
    if (key.startsWith('#x')) return String.fromCodePoint(parseInt(key.slice(2), 16));
    return String.fromCodePoint(Number(key.slice(1)));
  });
}

export function stripHtml(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/* Question/answer pairs from the FAQ block only: <h3>question</h3><p>answer</p>. */
export function extractFaqPairs(html) {
  const section = /<section[^>]*class="[^"]*\bfaq\b[^"]*"[^>]*>([\s\S]*?)<\/section>/i.exec(String(html || ''));
  if (!section) return [];
  const pairs = [];
  const re = /<h3[^>]*>([\s\S]*?)<\/h3>\s*<p[^>]*>([\s\S]*?)<\/p>/gi;
  let match;
  while ((match = re.exec(section[1]))) {
    pairs.push({ question: stripHtml(match[1]), answer: stripHtml(match[2]) });
  }
  return pairs;
}

export function normalizedKey(pair) {
  const norm = (text) => String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
  return norm(pair.question) + '\u0000' + norm(pair.answer);
}

export function validatePair(pair) {
  const question = String((pair && pair.question) || '').trim();
  const answer = String((pair && pair.answer) || '').trim();
  if (question.length < MIN_QUESTION || question.length > MAX_QUESTION) return 'question-length';
  if (answer.length < MIN_ANSWER || answer.length > MAX_ANSWER) return 'answer-length';
  if (question === answer) return 'identical';
  const text = question + '\n' + answer;
  if (SECRET_PATTERNS.some((re) => re.test(text))) return 'secret-like';
  if (PII_PATTERNS.some((re) => re.test(text))) return 'personal-data-like';
  return null;
}

/* Registrable-domain approximation shared with My-imagination's Rust audit:
   two labels, or three after a country-code second-level suffix. */
export function publisherGroup(host) {
  const labels = String(host || '').toLowerCase().replace(/\.$/, '').split('.').filter(Boolean);
  if (labels.length <= 2) return labels.join('.');
  const tld = labels[labels.length - 1];
  const second = labels[labels.length - 2];
  const multi = tld.length === 2 && ['co', 'com', 'org', 'net', 'ac', 'gov', 'edu', 'ne', 'or', 'go', 'mil', 'sch'].includes(second);
  return labels.slice(-(multi ? 3 : 2)).join('.');
}

export function fnv1a(text) {
  let hash = 0x811c9dc5;
  const value = String(text);
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/* Page-level group: a page never appears in two splits (source-disjoint by
   page, since one site hosts almost all pages). Deterministic: 80/10/10. */
export function splitForPage(pagePath) {
  const bucket = fnv1a(pagePath) % 10;
  return bucket < 8 ? 'train' : bucket < 9 ? 'val' : 'test';
}

export function chatRecord(pair, sourceUrl) {
  return {
    messages: [
      { role: 'user', content: pair.question },
      { role: 'assistant', content: pair.answer }
    ],
    metadata: { source_url: sourceUrl, license: LICENSE }
  };
}

export function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

export function collectPairs(root, files) {
  const kept = [];
  const seen = new Set();
  const stats = { files: 0, raw: 0, duplicates: 0, invalid: 0, invalidReasons: {} };
  for (const rel of files) {
    const full = path.join(root, rel);
    if (!fs.existsSync(full) || !rel.endsWith('.html')) continue;
    stats.files++;
    const html = fs.readFileSync(full, 'utf8');
    const pagePath = '/' + rel.split(path.sep).join('/');
    const sourceUrl = 'https://mdm1.org' + pagePath;
    for (const pair of extractFaqPairs(html)) {
      stats.raw++;
      const reason = validatePair(pair);
      if (reason) { stats.invalid++; stats.invalidReasons[reason] = (stats.invalidReasons[reason] || 0) + 1; continue; }
      const key = normalizedKey(pair);
      if (seen.has(key)) { stats.duplicates++; continue; }
      seen.add(key);
      kept.push({ pair, pagePath, sourceUrl });
    }
  }
  return { kept, stats };
}

export function buildDataset(root) {
  const files = [];
  for (const dir of SOURCE_DIRS) {
    const walk = (rel) => {
      const full = path.join(root, rel);
      if (!fs.existsSync(full)) return;
      for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
        const child = path.join(rel, entry.name);
        if (entry.isDirectory()) walk(child);
        else if (entry.name.endsWith('.html')) files.push(child);
      }
    };
    walk(dir);
  }
  files.sort();
  const { kept, stats } = collectPairs(root, files);
  const splits = { train: [], val: [], test: [] };
  for (const item of kept) splits[splitForPage(item.pagePath)].push(chatRecord(item.pair, item.sourceUrl));
  const serialized = {};
  for (const [name, rows] of Object.entries(splits)) serialized[name] = rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : '');
  const sources = [...new Set(kept.map((item) => publisherGroup(new URL(item.sourceUrl).hostname)))].sort();
  const manifest = {
    format: 'mdm1-lora-sft-v1',
    generated_at: new Date().toISOString(),
    generator: 'scripts/build-lora-dataset.mjs',
    license: LICENSE,
    source_dirs: SOURCE_DIRS,
    source_hosts: sources,
    files_scanned: stats.files,
    pairs_raw: stats.raw,
    pairs_kept: kept.length,
    duplicates_removed: stats.duplicates,
    invalid_removed: stats.invalid,
    invalid_reasons: stats.invalidReasons,
    split_rule: 'Page-level source-disjoint split by FNV-1a of the page path: 80% train, 10% val, 10% test.',
    splits: Object.fromEntries(Object.entries(serialized).map(([name, text]) => [name, { records: splits[name].length, sha256: sha256(text), bytes: Buffer.byteLength(text, 'utf8') }])),
    notes: [
      'Derived from licensed FAQ text owned by OpenCode; regenerate after content changes.',
      'A manifest hash proves file integrity, not data quality or model truth.',
      'Review before training: FAQ answers are marketing content, not verified instructions.',
      'Preparing data does not train or adopt a model, and is not evidence of consciousness.'
    ]
  };
  return { serialized, manifest };
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const outDir = path.join(root, 'training', 'lora-faq-ar');
  const { serialized, manifest } = buildDataset(root);
  fs.mkdirSync(outDir, { recursive: true });
  for (const [name, text] of Object.entries(serialized)) fs.writeFileSync(path.join(outDir, name + '.jsonl'), text, 'utf8');
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`LoRA dataset: kept=${manifest.pairs_kept} train=${manifest.splits.train.records} val=${manifest.splits.val.records} test=${manifest.splits.test.records} duplicates=${manifest.duplicates_removed} invalid=${manifest.invalid_removed}`);
  console.log('out: training/lora-faq-ar/ (manifest.json has SHA-256 per split)');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
