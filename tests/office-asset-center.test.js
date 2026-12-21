'use strict';
/* The Office asset centre must never call the GitHub API from the browser
   (HTTP 403 without a token). It reads a committed read-only report instead,
   and the report's repository list must match the collector. */
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

const app = fs.readFileSync('office/app.js', 'utf8');
const report = JSON.parse(fs.readFileSync('data/asset-status.json', 'utf8'));
const collector = fs.readFileSync('scripts/asset_status_report.py', 'utf8');

test('the Office asset centre never calls the GitHub API from the browser', () => {
  assert.doesNotMatch(app, /['"`]https:\/\/api\.github\.com/, 'a browser call cannot authenticate and returns 403');
  assert.match(app, /\/data\/asset-status\.json/, 'it must read the committed report');
  assert.doesNotMatch(app, /ASSET_REPOS/, 'the repository list lives in the report, not in the UI');
});

test('no Office source file calls the GitHub API from the browser (asset centre and cloud monitor)', () => {
  const files = fs.readdirSync('office')
    .filter((f) => /^.*\.js$/.test(f) && f !== 'standalone-bundle.js')
    .map((f) => 'office/' + f);
  assert.ok(files.length > 5, 'office sources scanned');
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(src, /https:\/\/api\.github\.com/, file + ' must not call the GitHub API from the browser');
  }
  const ui = fs.readFileSync('office/standalone-ui.part.js', 'utf8');
  assert.match(ui, /\/data\/asset-status\.json/, 'the cloud monitor reads the committed report');
  assert.match(collector, /office-ai-task-worker-scheduled\.yml\/runs/, 'the collector fetches the scheduled AI worker runs server-side');
  assert.match(collector, /auto-fix-alerts\.yml\/runs/, 'the collector fetches doctor runs server-side');
  assert.ok(app.includes('lastDoctorRun') && app.includes('طبيب الأخطاء'), 'the monitor displays the doctor run status');
});

test('completed runs come first and worker runs are present in the committed report', () => {
  for (const repo of report.repos) {
    if (repo.error || !Array.isArray(repo.runs) || !repo.runs.length) continue;
    if (repo.runs.some((r) => r.status === 'completed')) {
      assert.equal(repo.runs[0].status, 'completed', repo.id + ' must present a finished run first, not in_progress');
    }
  }
  assert.ok(Array.isArray(report.worker_runs), 'worker_runs must be collected');
  assert.ok(Array.isArray(report.doctor_runs), 'doctor_runs must be collected');
  assert.equal(typeof report.doctor_runs_error, 'string');
  assert.ok(report.worker_runs.length > 0, 'worker_runs must not be empty');
  for (const run of report.worker_runs.slice(0, 10)) {
    assert.ok(run.id && run.status && run.created_at, 'each worker run needs id, status and created_at');
  }
  const times = report.worker_runs.map((r) => r.created_at).filter(Boolean);
  for (let i = 1; i < times.length; i++) assert.ok(times[i - 1] >= times[i], 'worker runs stay newest-first');
  const doctorTimes = report.doctor_runs.map((r) => r.created_at).filter(Boolean);
  for (let i = 1; i < doctorTimes.length; i++) assert.ok(doctorTimes[i - 1] >= doctorTimes[i], 'doctor runs stay newest-first');
});

test('deploy-time currency scrubbing exempts the functional asset files', () => {
  const strip = fs.readFileSync('scripts/strip_currency_terms.py', 'utf8');
  assert.match(strip, /office\/app\.js/, 'the health-check URL must survive deploy');
  assert.match(strip, /data\/asset-status\.json/, 'repository ids must survive deploy');
  assert.match(strip, /office\/index\.html/, 'the CSP connect-src origin must survive deploy');
  assert.match(strip, /security-headers-worker\.js/, 'the edge CSP copy must survive deploy');
});

test('the committed report is read-only and complete for every repository', () => {
  assert.match(report.generated_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.match(report.note, /قراءة فقط/);
  assert.ok(Array.isArray(report.repos) && report.repos.length >= 3);
  for (const repo of report.repos) {
    assert.match(repo.id, /^md1god\/[A-Za-z0-9._-]+$/);
    assert.ok(repo.label, repo.id + ' needs a label');
    if (repo.error) {
      assert.match(repo.error, /^HTTP \d{3}|[A-Za-z]/);
    } else {
      assert.ok('default_branch' in repo, repo.id + ' needs a default branch');
      assert.ok(Array.isArray(repo.runs), repo.id + ' needs its latest runs');
      for (const run of repo.runs) assert.ok(run.name && run.status, 'each run needs a name and status');
    }
  }
});

test('the collector and the published report cover the same repositories', () => {
  const fromPy = [...collector.matchAll(/\("(md1god\/[^"]+)",/g)].map((m) => m[1]).sort();
  const fromJson = report.repos.map((r) => r.id).sort();
  assert.deepEqual(fromJson, fromPy, 'run scripts/asset_status_report.py after changing the list');
});

test('a scheduled workflow refreshes the report without any write to GitHub', () => {
  const wf = fs.readFileSync('.github/workflows/asset-status.yml', 'utf8');
  assert.match(wf, /scripts\/asset_status_report\.py/);
  assert.match(wf, /cron:/);
  assert.match(wf, /data\/asset-status\.json/);
});
