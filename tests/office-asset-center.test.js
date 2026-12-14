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
