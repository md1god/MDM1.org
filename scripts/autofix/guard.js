#!/usr/bin/env node
/* Auto-fix guard: the untrusted code-scanning alerts and failed-run logs may
 * only cause small, in-scope, non-privileged edits.
 *
 *   node scripts/autofix/guard.js guard   # policy on the agent's changes -> .autofix/guard.json
 *   node scripts/autofix/guard.js test    # runs the relevant tests, parses real results
 *
 * The workflow commits verified, scoped changes directly to main by default;
 * a PR path is available only when a manual run explicitly requests it.
 * This gate decides whether the changes are safe and verified. Skipped tests
 * are never counted as success.
 *
 * Pure functions are exported for tests/autofix-guard.test.js.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = process.cwd();
const AF = path.join(ROOT, '.autofix');

/* Files the agent may never touch, whatever the untrusted input says. */
const DENY = [
  [/^\.github\//, 'CI/workflow configuration'],
  [/^\.autofix/, 'the agent\'s own input/output'],
  [/^scripts\/autofix\//, 'the guard and its instructions'],
  [/^tests\//, 'tests must never be edited by the fixer'],
  [/(^|\/)(package(-lock)?\.json|wrangler[^/]*\.toml|supabase\/config\.toml)$/, 'dependency/deploy configuration'],
  [/(^|\/)([^/]*(secret|credential|token)[^/]*)$/i, 'secret material'],
  [/(^|\/)\.env[^/]*$/, 'environment secrets'],
  [/\.(pem|key|p12|pfx)$/i, 'key material'],
];
/* Added lines that would quietly weaken verification. */
const DISABLE = [
  [/\.only\s*\(/, 'focusing one test (.only) hides the rest'],
  [/\.skip\s*\(|xtest\(|xit\(/, 'disabling a test'],
  [/@pytest\.mark\.skip|unittest\.skip/, 'disabling a test'],
  [/codeql\[|eslint-disable|@ts-ignore|@ts-nocheck|#\s*noqa|#\s*nosec|pragma:\s*no cover/, 'suppressing a warning'],
  [/continue-on-error:\s*true|if:\s*false/, 'disabling CI behaviour'],
];
const MAX_FILES = 40;
const MAX_ADDED_LINES = 800;
const CODE_EXT = /\.(?:js|mjs|cjs|ts|tsx|jsx|html|py|json|css|md|sql|toml|yml|yaml)$/i;
const TEST_FILE = /^tests\/[A-Za-z0-9._-]+\.(test\.js|test\.mjs|py)$/;

const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/^\.\//, '');
const exists = (p) => { try { return fs.statSync(path.join(ROOT, p)).isFile(); } catch (e) { return false; } };

function parseAlerts(text) {
  return String(text || '').split('\n').filter(Boolean).map((line) => {
    try { return JSON.parse(line); } catch (e) { return null; }
  }).filter(Boolean);
}

/* Every file the problem itself points at: alert paths plus paths that
   actually exist in this repo and appear in the failed-run log. */
function relatedPaths(alertsText, failureLog) {
  const out = new Set();
  for (const a of parseAlerts(alertsText)) if (a.path) out.add(norm(a.path));
  const re = /(?:[A-Za-z0-9_.@-]+\/)*[A-Za-z0-9_.@-]+\.(?:js|mjs|cjs|ts|tsx|jsx|html|py|json|css|md|sql|toml|yml|yaml)/g;
  for (const m of String(failureLog || '').matchAll(re)) {
    const p = norm(m[0]);
    if (CODE_EXT.test(p) && exists(p)) out.add(p);
  }
  return [...out];
}

/* Changed files of the working tree (the .autofix folder itself excluded). */
function changedFiles() {
  const r = cp.spawnSync('git', ['status', '--porcelain', '--untracked-files=all', '--', '.', ':!.autofix'], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) return [];
  return r.stdout.split('\n').filter(Boolean).map((line) => ({ status: line.slice(0, 2).trim(), path: norm(line.slice(3)) }));
}

function beforeText(p) {
  const r = cp.spawnSync('git', ['show', 'HEAD:' + p], { cwd: ROOT, encoding: 'utf8' });
  return r.status === 0 ? r.stdout : null;
}
function afterText(p) {
  try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return null; }
}

/* Policy for one list of changes. Returns {ok, violations, changed, related}.
   `io` ({before, after} readers) is injectable for the tests. */
function checkPolicy(changes, related, io) {
  const readBefore = (io && io.before) || beforeText;
  const readAfter = (io && io.after) || afterText;
  const violations = [];
  const allowed = new Set(related);
  if (changes.length > MAX_FILES) violations.push({ path: '*', why: changes.length + ' files changed (limit ' + MAX_FILES + ')' });
  let added = 0;
  for (const c of changes) {
    const p = c.path;
    if (c.status.startsWith('D') || readAfter(p) === null) { violations.push({ path: p, why: 'deleting files is not allowed' }); continue; }
    for (const [re, why] of DENY) if (re.test(p)) violations.push({ path: p, why: 'forbidden path: ' + why });
    if (!allowed.has(p)) violations.push({ path: p, why: 'outside the scope of the alert/failure (related: ' + related.join(', ').slice(0, 160) + ')' });
    const before = readBefore(p);
    const after = readAfter(p) || '';
    const oldLines = new Set((before || '').split('\n'));
    const newLines = after.split('\n').filter((l) => !oldLines.has(l));
    added += newLines.length;
    for (const l of newLines) {
      for (const [re, why] of DISABLE) if (re.test(l)) violations.push({ path: p, why: why + ': ' + l.trim().slice(0, 80) });
    }
  }
  if (added > MAX_ADDED_LINES) violations.push({ path: '*', why: added + ' added lines (limit ' + MAX_ADDED_LINES + ')' });
  return { ok: violations.length === 0, violations, related: [...allowed] };
}

/* Relevant tests: a test file that mentions a changed file's basename or
   path. Office changes also run the curated office list (existing policy). */
function selectTests(changedPaths) {
  const testsDir = path.join(ROOT, 'tests');
  const all = (fs.existsSync(testsDir) ? fs.readdirSync(testsDir) : []).filter((n) => TEST_FILE.test('tests/' + n));
  const picked = new Set();
  for (const p of changedPaths) {
    const base = path.basename(p);
    const stem = base.replace(/\.[^.]+$/, '');
    const distinctive = stem.length >= 6;   // 'logo' must not match every test that mentions a logo
    for (const t of all) {
      const text = fs.readFileSync(path.join(testsDir, t), 'utf8');
      if (text.includes(norm(p)) || text.includes(base) || t.startsWith(stem + '.') || t.startsWith(stem + '_') || (distinctive && text.includes(stem))) picked.add(t);
    }
  }
  if (changedPaths.some((p) => p.startsWith('office/'))) {
    try {
      const yml = fs.readFileSync(path.join(ROOT, '.github/workflows/office-decision-policy-tests.yml'), 'utf8');
      for (const m of yml.matchAll(/tests\/[A-Za-z0-9._-]+\.test\.js/g)) if (fs.existsSync(path.join(ROOT, m[0]))) picked.add(path.basename(m[0]));
    } catch (e) { /* the curated list is optional */ }
  }
  return [...picked].sort();
}

/* Real results only: parse pass/fail/skipped from node:test or unittest. */
function parseResults(output) {
  const t = String(output || '');
  const num = (label) => { const m = t.match(new RegExp('(?:ℹ|#)\\s*' + label + '\\s+(\\d+)')); return m ? Number(m[1]) : null; };
  let pass = num('pass');
  let fail = num('fail');
  let skipped = num('skipped');
  const ran = t.match(/Ran (\d+) tests?/);
  if (ran) {
    pass = (t.match(/OK(?: \(skipped=(\d+)\))?/) ? Number(ran[1]) - (t.match(/skipped=(\d+)/) ? Number(t.match(/skipped=(\d+)/)[1]) : 0) : 0);
    fail = /FAILED/.test(t) ? Number((t.match(/failures=(\d+)/) || [])[1] || 1) : 0;
    skipped = (t.match(/skipped=(\d+)/) || [])[1] ? Number((t.match(/skipped=(\d+)/) || [])[1]) : 0;
  }
  return { pass: pass || 0, fail: fail || 0, skipped: skipped || 0, parsed: pass !== null || !!ran };
}

/* A run only counts when it really ran something: skipped is not success. */
function runVerdict(exitCode, parsed) {
  if (exitCode !== 0) return 'failed';
  if (!parsed || !parsed.parsed) return 'unparsed';
  if (parsed.fail > 0) return 'failed';
  if (parsed.pass <= 0) return 'no-tests-ran';
  return 'passed';
}

function setOutput(key, value) {
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, key + '=' + value + '\n');
}

function readUntrusted() {
  const alerts = fs.existsSync(path.join(AF, 'alerts.jsonl')) ? fs.readFileSync(path.join(AF, 'alerts.jsonl'), 'utf8') : '';
  const log = fs.existsSync(path.join(AF, 'failure.log')) ? fs.readFileSync(path.join(AF, 'failure.log'), 'utf8') : '';
  return { alerts, log };
}

function cmdGuard() {
  const { alerts, log } = readUntrusted();
  const related = relatedPaths(alerts, log);
  const changes = changedFiles();
  const result = checkPolicy(changes, related);
  const tests = selectTests(changes.map((c) => c.path));
  fs.mkdirSync(AF, { recursive: true });
  fs.writeFileSync(path.join(AF, 'guard.json'), JSON.stringify({ ...result, changed: changes.map((c) => c.path), tests }, null, 1));
  fs.writeFileSync(path.join(AF, 'verification.md'),
    '## فحص البوابة الأمنية\n\n' +
    '- الملفات المعدلة: ' + (changes.map((c) => '`' + c.path + '`').join(', ') || 'لا شيء') + '\n' +
    '- الملفات المرتبطة بالمشكلة: ' + (related.map((p) => '`' + p + '`').join(', ') || '—') + '\n' +
    '- النتيجة: ' + (result.ok ? '✅ مقبول' : '🚫 مرفوض') + '\n' +
    (result.violations.length ? result.violations.map((v) => '  - `' + v.path + '`: ' + v.why).join('\n') + '\n' : '') +
    '- الاختبارات المختارة: ' + (tests.join(', ') || 'لا اختبار مرتبط') + '\n');
  setOutput('ok', result.ok ? 'yes' : 'no');
  console.log('guard:', result.ok ? 'OK' : 'BLOCKED', result.violations.length ? JSON.stringify(result.violations).slice(0, 400) : '');
}

function cmdTest() {
  const g = fs.existsSync(path.join(AF, 'guard.json')) ? JSON.parse(fs.readFileSync(path.join(AF, 'guard.json'), 'utf8')) : { ok: false, tests: [] };
  let md = '\n## نتائج الاختبارات\n\n';
  let ok = true;
  const js = g.tests.filter((t) => t.endsWith('.js') || t.endsWith('.mjs'));
  const py = g.tests.filter((t) => t.endsWith('.py'));
  if (js.length) {
    const r = cp.spawnSync(process.execPath, ['--test'].concat(js.map((t) => 'tests/' + t)), { cwd: ROOT, encoding: 'utf8' });
    const parsed = parseResults(r.stdout + r.stderr);
    const verdict = runVerdict(r.status, parsed);
    ok = ok && verdict === 'passed';
    md += '- `node --test ' + js.map((t) => 'tests/' + t).join(' ') + '` → **' + verdict + '** (pass ' + parsed.pass + '، fail ' + parsed.fail + '، skipped ' + parsed.skipped + ')\n';
    if (verdict !== 'passed') md += '\n```\n' + (r.stdout + r.stderr).split('\n').slice(-40).join('\n') + '\n```\n';
  }
  if (py.length) {
    const mods = py.map((t) => 'tests.' + t.replace(/\.py$/, ''));
    const r = cp.spawnSync('python3', ['-X', 'utf8', '-m', 'unittest'].concat(mods), { cwd: ROOT, encoding: 'utf8' });
    const parsed = parseResults(r.stdout + r.stderr);
    const verdict = runVerdict(r.status, parsed);
    ok = ok && verdict === 'passed';
    md += '- `python3 -m unittest ' + mods.join(' ') + '` → **' + verdict + '** (pass ' + parsed.pass + '، fail ' + parsed.fail + '، skipped ' + parsed.skipped + ')\n';
    if (verdict !== 'passed') md += '\n```\n' + (r.stdout + r.stderr).split('\n').slice(-40).join('\n') + '\n```\n';
  }
  if (!js.length && !py.length) md += '- لا اختبارات مرتبطة بهذه الملفات؛ يبقى فحص الصياغة وبوابة الملفات هي التحقق المطبق.\n';
  fs.appendFileSync(path.join(AF, 'verification.md'), md + '\n');
  fs.writeFileSync(path.join(AF, 'test.json'), JSON.stringify({ ok, tests: g.tests }, null, 1));
  setOutput('ok', ok ? 'yes' : 'no');
  console.log(md);
}

module.exports = { DENY, DISABLE, norm, parseAlerts, relatedPaths, checkPolicy, selectTests, parseResults, runVerdict };

if (require.main === module) {
  const cmd = process.argv[2];
  if (cmd === 'guard') cmdGuard();
  else if (cmd === 'test') cmdTest();
  else { console.error('usage: guard.js guard|test'); process.exit(2); }
}
