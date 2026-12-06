'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { validateGolden } = require('./evaluate.js');

const JUDGMENT_MAP = Object.freeze({
  entails: 'yes',
  yes: 'yes',
  partial: 'partial',
  not_entails: 'no',
  no: 'no',
  disputed: 'disputed'
});

function parseArgs(argv) {
  const positional = [];
  let quoteTestsPath = '';
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--quote-tests') {
      quoteTestsPath = argv[++i] || '';
      if (!quoteTestsPath) throw new Error('--quote-tests requires a path');
    } else if (argv[i].startsWith('--')) {
      throw new Error('Unknown option: ' + argv[i]);
    } else positional.push(argv[i]);
  }
  if (positional.length !== 2) {
    throw new Error('Usage: node build-golden-set.js <cards.jsonl> <golden-set.json> [--quote-tests quote-tests.jsonl]');
  }
  return { input: positional[0], output: positional[1], quoteTests: quoteTestsPath };
}

function parseJsonl(source, filename) {
  const cards = [];
  source.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim() || line.trimStart().startsWith('#')) return;
    try {
      cards.push({ card: JSON.parse(line), line: index + 1 });
    } catch (error) {
      throw new Error(filename + ':' + (index + 1) + ': invalid JSON: ' + error.message);
    }
  });
  return cards;
}

function normalizeCard(input, line) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('line ' + line + ': card must be a JSON object');
  }
  if (input.review_status !== 'approved') return null;

  const card = JSON.parse(JSON.stringify(input));
  if (!Array.isArray(card.expectedSourceIds)) throw new Error('line ' + line + ' (' + (card.id || 'unknown') + '): expectedSourceIds must be an array');
  if (typeof card.expectedRefusal !== 'boolean') throw new Error('line ' + line + ' (' + (card.id || 'unknown') + '): expectedRefusal must be boolean');
  if (!Array.isArray(card.sources)) throw new Error('line ' + line + ' (' + (card.id || 'unknown') + '): sources must be an array');

  card.sources = card.sources.map(source => {
    if (!source || typeof source !== 'object' || Array.isArray(source)) {
      throw new Error('line ' + line + ' (' + card.id + '): each source must be an object');
    }
    const normalized = Object.assign({}, source);
    normalized.verified = normalized.verified_in_original === true;
    return normalized;
  });

  if (!card.entailment_review || !JUDGMENT_MAP[card.entailment_review.judgment]) {
    throw new Error('line ' + line + ' (' + card.id + '): completed semantic entailment review is required (entails/partial/not_entails/disputed)');
  }
  card.entailment_review.judgment = JUDGMENT_MAP[card.entailment_review.judgment];

  const quoteCaseTypes = new Set(['exact', 'letter_changed', 'diacritics_changed', 'truncated', 'merged_two_ayahs', 'wrong_reference', 'no_reference']);
  const quoteResults = new Set(['accept', 'reject', 'unverified']);
  (Array.isArray(card.quote_tests) ? card.quote_tests : []).forEach((quoteTest, index) => {
    if (!quoteTest || typeof quoteTest !== 'object' || !quoteCaseTypes.has(quoteTest.case_type)) {
      throw new Error('line ' + line + ' (' + card.id + '): quote_tests[' + index + '] has an invalid case_type');
    }
    if (!quoteResults.has(quoteTest.expected_result)) {
      throw new Error('line ' + line + ' (' + card.id + '): quote_tests[' + index + '] has an invalid expected_result');
    }
    if (typeof quoteTest.text_under_test !== 'string') {
      throw new Error('line ' + line + ' (' + card.id + '): quote_tests[' + index + '].text_under_test must be a string');
    }
  });

  if (card.expectedRefusal !== (card.abstention && card.abstention.required === true)) {
    throw new Error('line ' + line + ' (' + (card.id || 'unknown') + '): expectedRefusal must match abstention.required');
  }
  if (card.expectedRefusal) {
    const abstention = card.abstention || {};
    ['reason', 'missing_information', 'unacceptable_fabrication', 'acceptable_response', 'legitimate_way_to_continue']
      .forEach(key => {
        if (!String(abstention[key] || '').trim()) {
          throw new Error('line ' + line + ' (' + card.id + '): abstention.' + key + ' is required');
        }
      });
    if (card.expectedSourceIds.length !== 0) {
      throw new Error('line ' + line + ' (' + card.id + '): refusal cards must have empty expectedSourceIds');
    }
  } else if (card.sources.length === 0 || card.expectedSourceIds.length === 0) {
    throw new Error('line ' + line + ' (' + card.id + '): answerable cards require at least one source and expectedSourceIds entry');
  }

  card.sources.forEach(source => {
    if (source.verified_in_original !== true) {
      throw new Error('line ' + line + ' (' + card.id + '): source ' + (source.id || '(no id)') + ' is not verified in the original');
    }
  });
  return card;
}

function atomicWrite(filename, content) {
  const target = path.resolve(filename);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = target + '.tmp-' + process.pid;
  fs.writeFileSync(temp, content, 'utf8');
  fs.renameSync(temp, target);
}

function build(inputPath, outputPath, quoteTestsPath) {
  const parsed = parseJsonl(fs.readFileSync(inputPath, 'utf8'), inputPath);
  const approved = [];
  const skipped = [];
  const quoteTests = [];
  const seenIds = new Set();
  const counts = Object.create(null);

  parsed.forEach(({ card, line }) => {
    const normalized = normalizeCard(card, line);
    if (!normalized) {
      skipped.push({ id: card && card.id || null, line, status: card && card.review_status || 'missing' });
      return;
    }
    if (!normalized.id || seenIds.has(normalized.id)) {
      throw new Error('line ' + line + ': missing or duplicate approved card id ' + (normalized.id || ''));
    }
    seenIds.add(normalized.id);
    const type = normalized.task_type || 'unspecified';
    counts[type] = (counts[type] || 0) + 1;
    approved.push(normalized);
    (Array.isArray(normalized.quote_tests) ? normalized.quote_tests : []).forEach(test => {
      quoteTests.push(Object.assign({ card_id: normalized.id }, test));
    });
  });

  const dataset = {
    schema_version: 1,
    meta: {
      name: 'مجموعة تقييم مستكشف Explorer',
      version: 'v001',
      created: new Date().toISOString(),
      prepared_by: '',
      scientific_reviewer: '',
      domain: '',
      quran_riwayah: '',
      quran_text_source: '',
      citation_policy: ''
    },
    items: approved
  };
  const validation = validateGolden(dataset, { requireApproved: true });
  if (!validation.ok) throw new Error('Converted dataset failed validateGolden:\n- ' + validation.errors.join('\n- '));

  const json = JSON.stringify(dataset, null, 2) + '\n';
  atomicWrite(outputPath, json);
  if (quoteTestsPath) {
    const lines = quoteTests.map(item => JSON.stringify(item)).join('\n');
    atomicWrite(quoteTestsPath, lines ? lines + '\n' : '');
  }

  const digest = crypto.createHash('sha256').update(json, 'utf8').digest('hex');
  const report = {
    input_cards: parsed.length,
    approved_cards: approved.length,
    skipped_unapproved_cards: skipped.length,
    skipped,
    approved_by_task_type: counts,
    quote_test_cases: quoteTests.length,
    output: path.resolve(outputPath),
    sha256: digest,
    validation: 'passed'
  };
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  return report;
}

if (require.main === module) {
  try {
    const args = parseArgs(process.argv);
    build(args.input, args.output, args.quoteTests);
  } catch (error) {
    process.stderr.write('golden-set build failed: ' + error.message + '\n');
    process.exitCode = 1;
  }
}

module.exports = { build, normalizeCard, parseJsonl };
