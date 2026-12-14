#!/usr/bin/env python3
"""Weekly repository health snapshot for the Office app.

Read-only against GitHub: collects open code-scanning alerts, branches ahead of
main, open pull requests, workflows whose latest run failed in the last 7 days
and open monitor issues, then writes data/repo-health.json.

The Office PWA reads that file on its weekly schedule and turns it into exactly
one approval-gated draft task for the owner. This script never merges, deletes,
dismisses or edits anything on GitHub.
"""
import datetime as dt
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(os.environ.get("REPO_HEALTH_OUT") or ROOT / "data" / "repo-health.json")
API = "https://api.github.com"
REPO = os.environ.get("REPOSITORY", "")
TOKEN = os.environ.get("GH_TOKEN", "")
WINDOW = dt.timedelta(days=7)
FAILED = ("failure", "timed_out", "startup_failure", "action_required")
KEEP = 25


def api(path):
    req = urllib.request.Request(API + path, headers={
        "Accept": "application/vnd.github+json",
        "Authorization": "Bearer " + TOKEN,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "MDM1-Office-Repo-Health",
    })
    with urllib.request.urlopen(req, timeout=30) as res:
        raw = res.read()
        return json.loads(raw) if raw else {}


def optional(path, default):
    """A missing permission must not lose the rest of the report."""
    try:
        return api(path)
    except urllib.error.HTTPError as e:
        if e.code in (403, 404):
            return default
        raise


def parse(value):
    try:
        return dt.datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None


def main():
    if not REPO or not TOKEN:
        print("REPOSITORY and GH_TOKEN are required", file=sys.stderr)
        return 2
    now = dt.datetime.now(dt.timezone.utc)

    alerts = [{
        "number": a.get("number"),
        "rule": (a.get("rule") or {}).get("id"),
        "severity": (a.get("rule") or {}).get("security_severity_level") or (a.get("rule") or {}).get("severity"),
        "path": ((a.get("most_recent_instance") or {}).get("location") or {}).get("path"),
        "line": ((a.get("most_recent_instance") or {}).get("location") or {}).get("start_line"),
        "created_at": a.get("created_at"),
    } for a in optional("/repos/%s/code-scanning/alerts?state=open&per_page=100" % REPO, [])]

    branches = []
    for b in optional("/repos/%s/branches?per_page=100" % REPO, []):
        name = b.get("name")
        if not name or name == "main":
            continue
        try:
            cmp = api("/repos/%s/compare/main...%s" % (REPO, name))
            branches.append({"name": name, "ahead_by": cmp.get("ahead_by", 0), "behind_by": cmp.get("behind_by", 0)})
        except (urllib.error.HTTPError, urllib.error.URLError) as e:
            branches.append({"name": name, "error": str(e)[:120]})
    branches.sort(key=lambda b: (-(b.get("ahead_by") or 0), b["name"]))

    prs = [{
        "number": p.get("number"),
        "title": p.get("title"),
        "draft": bool(p.get("draft")),
        "created_at": p.get("created_at"),
    } for p in optional("/repos/%s/pulls?state=open&per_page=100" % REPO, [])]

    latest = {}
    try:
        runs = api("/repos/%s/actions/runs?per_page=100" % REPO).get("workflow_runs", [])
    except (urllib.error.HTTPError, urllib.error.URLError):
        runs = []
    for run in runs:  # newest first: keep the latest run per workflow and branch
        key = (str(run.get("workflow_id") or run.get("name")), str(run.get("head_branch") or ""))
        latest.setdefault(key, run)
    failed = []
    for run in latest.values():
        if run.get("status") != "completed" or run.get("conclusion") not in FAILED:
            continue
        stamp = parse(run.get("updated_at") or run.get("created_at"))
        if stamp and now - stamp > WINDOW:
            continue
        failed.append({
            "name": run.get("name"),
            "branch": run.get("head_branch"),
            "conclusion": run.get("conclusion"),
            "url": run.get("html_url"),
            "updated_at": run.get("updated_at"),
        })
    failed.sort(key=lambda r: r.get("updated_at") or "", reverse=True)

    issues = []
    for i in optional("/repos/%s/issues?state=open&per_page=100" % REPO, []):
        if "pull_request" in i:
            continue
        if "Monitor" in str(i.get("title") or ""):
            issues.append({"number": i.get("number"), "title": i.get("title"), "updated_at": i.get("updated_at"),
                           "body": str(i.get("body") or "")[:2000]})

    data = {
        "generated_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "repo": REPO,
        "summary": {
            "code_scanning_open": len(alerts),
            "branches_ahead": sum(1 for b in branches if (b.get("ahead_by") or 0) > 0),
            "open_prs": len(prs),
            "failed_workflows": len(failed),
            "monitor_issues": len(issues),
        },
        "code_scanning_open": alerts,
        "branches_ahead": [b for b in branches if (b.get("ahead_by") or 0) > 0][:KEEP],
        "open_prs": prs[:KEEP],
        "failed_workflows": failed[:KEEP],
        "monitor_issues": issues[:KEEP],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    s = data["summary"]
    print("repo-health %s: alerts=%d branches_ahead=%d prs=%d failed=%d monitor_issues=%d -> %s" % (
        data["generated_at"], s["code_scanning_open"], s["branches_ahead"], s["open_prs"],
        s["failed_workflows"], s["monitor_issues"], OUT))
    return 0


if __name__ == "__main__":
    sys.exit(main())
