#!/usr/bin/env node
/*
 * Read-only asset monitor for the MDM1 properties and repositories.
 *
 * It never edits, deploys, publishes or posts anything. It checks:
 *   - HTTP reachability of the public sites;
 *   - GitHub repository metadata (default branch, open issues/PRs, last push);
 *   - the latest GitHub Actions run per repository.
 *
 * Output: a Markdown summary on stdout (also appended to
 * $GITHUB_STEP_SUMMARY when present) and asset-monitor-report.json.
 * Exit code 1 only when a site is unreachable or a repository cannot be read;
 * failing workflows are reported as warnings so the monitor itself stays green
 * unless something is actually down.
 */
import fs from 'node:fs';

const SITES = [
  { url: 'https://mdm1.org/', label: 'mdm1.org' },
  { url: 'https://md1usd.com/', label: 'md1usd.com' },
  { url: 'https://mdm1.org/office/', label: 'Office' }
];
const REPOS = [
  'md1god/MDM1.org',
  'md1god/MD-automation',
  'md1god/MD1usd.com'
];
const TOKEN = process.env.GITHUB_TOKEN || '';
const TIMEOUT_MS = 15000;

async function withTimeout(fn) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try { return await fn(controller.signal); } finally { clearTimeout(timer); }
}

async function checkSite(site) {
  try {
    const res = await withTimeout((signal) => fetch(site.url, { method: 'GET', redirect: 'follow', signal }));
    return { label: site.label, url: site.url, ok: res.ok, status: res.status };
  } catch (e) {
    return { label: site.label, url: site.url, ok: false, status: null, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) };
  }
}

function ghHeaders() {
  const h = { accept: 'application/vnd.github+json', 'user-agent': 'mdm1-asset-monitor' };
  if (TOKEN) h.authorization = 'Bearer ' + TOKEN;
  return h;
}

async function gh(path) {
  const res = await withTimeout((signal) => fetch('https://api.github.com' + path, { headers: ghHeaders(), signal }));
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

async function checkRepo(repo) {
  try {
    const [info, runs] = await Promise.all([gh('/repos/' + repo), gh('/repos/' + repo + '/actions/runs?per_page=3')]);
    const latest = (runs.workflow_runs || [])[0] || null;
    return {
      repo,
      ok: true,
      archived: Boolean(info.archived),
      defaultBranch: info.default_branch || '',
      openIssues: Number(info.open_issues_count || 0),
      pushedAt: info.pushed_at || '',
      latestRun: latest ? { name: latest.name, status: latest.status, conclusion: latest.conclusion, branch: latest.head_branch, createdAt: latest.created_at, url: latest.html_url } : null
    };
  } catch (e) {
    return { repo, ok: false, error: String(e.message || e) };
  }
}

const sites = await Promise.all(SITES.map(checkSite));
const repos = await Promise.all(REPOS.map(checkRepo));
const siteFailures = sites.filter((s) => !s.ok);
const repoFailures = repos.filter((r) => !r.ok);
const runFailures = repos.filter((r) => r.latestRun && ['failure', 'cancelled', 'timed_out', 'startup_failure'].includes(String(r.latestRun.conclusion || '')));

const report = { checkedAt: new Date().toISOString(), sites, repos, ok: siteFailures.length === 0 && repoFailures.length === 0 };
fs.writeFileSync('asset-monitor-report.json', JSON.stringify(report, null, 2) + '\n', 'utf8');

const lines = [];
lines.push('## MDM1 asset monitor (read-only)');
lines.push('');
lines.push('Checked at: ' + report.checkedAt);
lines.push('');
lines.push('### Sites');
for (const s of sites) lines.push('- ' + (s.ok ? 'OK' : 'DOWN') + ' ' + s.label + (s.status ? ' (HTTP ' + s.status + ')' : '') + (s.error ? ' — ' + s.error : ''));
lines.push('');
lines.push('### Repositories');
for (const r of repos) {
  if (!r.ok) { lines.push('- ERROR ' + r.repo + ' — ' + r.error); continue; }
  const run = r.latestRun;
  lines.push('- ' + r.repo + ' | ' + (r.archived ? 'archived' : 'active') + ' | branch ' + r.defaultBranch + ' | open issues/PRs ' + r.openIssues + ' | last push ' + r.pushedAt +
    (run ? ' | latest run: ' + (run.conclusion || run.status) + ' (' + run.name + ', ' + run.branch + ', ' + run.createdAt + ')' : ' | no runs'));
}
if (runFailures.length) {
  lines.push('');
  lines.push('### Failing latest runs (warning)');
  for (const r of runFailures) lines.push('- ' + r.repo + ': ' + r.latestRun.name + ' → ' + r.latestRun.conclusion + ' ' + r.latestRun.url);
}
lines.push('');
lines.push(report.ok ? 'Result: sites and repositories reachable.' : 'Result: FAIL — ' + (siteFailures.length + repoFailures.length) + ' asset(s) unreachable.');

const summary = lines.join('\n') + '\n';
process.stdout.write(summary);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary, 'utf8');
process.exit(report.ok ? 0 : 1);
