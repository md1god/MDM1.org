#!/usr/bin/env python3
"""Writes data/asset-status.json: read-only status of the MDM1 repositories,
their latest GitHub Actions runs for the Office asset centre, and the recent
runs of the Office AI worker workflow for the cloud monitor.

The browser cannot call api.github.com reliably: unauthenticated requests from
the same address get HTTP 403. A workflow collects the data with a token and
commits this file; Office only reads it. Nothing on GitHub is modified.

Keep REPOS in sync with the report Office renders (a test checks it).
"""
import datetime as dt
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "asset-status.json"
API = "https://api.github.com"
TOKEN = os.environ.get("GH_TOKEN", "")
REPOS = [
    ("md1god/MDM1.org", "MDM1.org (الموقع + Office)"),
    ("md1god/MD-automation", "MD-automation"),
    ("md1god/MD1usd.com", "MD1usd.com"),
]


def api(path):
    req = urllib.request.Request(API + path, headers={
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "MDM1-Asset-Status",
    } | ({"Authorization": "Bearer " + TOKEN} if TOKEN else {}))
    with urllib.request.urlopen(req, timeout=30) as res:
        raw = res.read()
        return json.loads(raw) if raw else {}


def read_night_shift():
    """The night shift writes docs/shift/report.md on its own branch. Read the
    committed copy when the deployed branch has one; never make the browser ask
    GitHub for it. A missing report is reported as missing, not as a failure."""
    path = ROOT / "docs" / "shift" / "report.md"
    try:
        stat = path.stat()
        text = path.read_text(encoding="utf-8", errors="replace").strip()
    except OSError:
        return None
    if not text:
        return None
    updated = dt.datetime.fromtimestamp(stat.st_mtime, dt.timezone.utc)
    return {
        "path": "docs/shift/report.md",
        "updated_at": updated.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "summary": text[:4000],
    }


def main():
    now = dt.datetime.now(dt.timezone.utc)
    repos = []
    for repo_id, label in REPOS:
        entry = {"id": repo_id, "label": label}
        try:
            info = api("/repos/" + repo_id)
            runs = api("/repos/" + repo_id + "/actions/runs?per_page=10").get("workflow_runs", [])
            # The asset centre shows runs[0] as the latest result, but this is a
            # 6-hourly snapshot: a run that was in_progress at collection time
            # is long finished by the time anyone reads it. Present the most
            # recent COMPLETED runs (newest first); fall back to the raw latest
            # runs only when none of the last ten has completed yet.
            completed = [r for r in runs if r.get("status") == "completed"]
            runs = (completed or runs)[:3]
            entry.update({
                "archived": bool(info.get("archived")),
                "default_branch": info.get("default_branch"),
                "open_issues_count": info.get("open_issues_count"),
                "pushed_at": info.get("pushed_at"),
                "runs": [
                    {"name": r.get("name"), "status": r.get("status"), "conclusion": r.get("conclusion"), "created_at": r.get("created_at")}
                    for r in runs
                ],
            })
        except urllib.error.HTTPError as e:
            entry["error"] = "HTTP %d" % e.code
        except Exception as e:  # noqa: BLE001 - a report must survive one bad repo
            entry["error"] = str(e)[:160]
        repos.append(entry)
    # Recent runs of the Office AI worker workflow, for the cloud monitor in
    # Office (which must not call the GitHub API from the browser either).
    # API order (newest first) is preserved: the monitor reads the first run
    # and the first scheduled run from this list.
    worker_runs = []
    worker_runs_error = ""
    try:
        raw_runs = api("/repos/md1god/MDM1.org/actions/workflows/office-ai-task-worker-scheduled.yml/runs?per_page=100").get("workflow_runs", [])
        worker_runs = [{
            "id": r.get("id"), "name": r.get("name"), "status": r.get("status"),
            "conclusion": r.get("conclusion"), "event": r.get("event"),
            "created_at": r.get("created_at"), "updated_at": r.get("updated_at"),
            "html_url": r.get("html_url"),
        } for r in raw_runs]
    except urllib.error.HTTPError as e:
        worker_runs_error = "HTTP %d" % e.code
    except Exception as e:  # noqa: BLE001 - the rest of the report must survive
        worker_runs_error = str(e)[:160]
    # The automated doctor is a separate scheduled workflow. Its runs expose
    # only status metadata here; patch contents stay in private workflow artifacts.
    doctor_runs = []
    doctor_runs_error = ""
    try:
        raw_doctor = api("/repos/md1god/MDM1.org/actions/workflows/auto-fix-alerts.yml/runs?per_page=20").get("workflow_runs", [])
        doctor_runs = [{
            "id": r.get("id"), "name": r.get("name"), "status": r.get("status"),
            "conclusion": r.get("conclusion"), "event": r.get("event"),
            "created_at": r.get("created_at"), "updated_at": r.get("updated_at"),
            "html_url": r.get("html_url"),
        } for r in raw_doctor]
    except urllib.error.HTTPError as e:
        doctor_runs_error = "HTTP %d" % e.code
    except Exception as e:  # noqa: BLE001 - the rest of the report must survive
        doctor_runs_error = str(e)[:160]
    data = {
        "generated_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "note": "قراءة فقط: لا تعديل ولا نشر. يجمعها workflow بصلاحية قراءة ويقرأها المكتب من هذا الملف.",
        "repos": repos,
        "worker_runs": worker_runs,
        "worker_runs_error": worker_runs_error,
        "doctor_runs": doctor_runs,
        "doctor_runs_error": doctor_runs_error,
        "night_shift": read_night_shift(),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    ok = sum(1 for r in repos if not r.get("error"))
    print("asset-status %s: %d/%d repos collected -> %s" % (data["generated_at"], ok, len(repos), OUT))
    return 0


if __name__ == "__main__":
    sys.exit(main())
