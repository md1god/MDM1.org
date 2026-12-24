#!/usr/bin/env python3
"""Office doctor: static health checks for the MDM1 Office repo.

The doctor inspects the repository without network access and reports one
PASS/FAIL line per check:

* every ``.github/workflows/*.yml`` is valid strict YAML with jobs
* the task queue runner is scheduled every 15 minutes
* the Office AI task worker is scheduled every 15 minutes
* the night shift is scheduled every 4 hours
* the Shift Agent worker keeps a 15-minute cadence plus an hourly sitecheck slot
* the office standalone build exposes the daily site doctor
* ``scripts/office_ai_worker.py`` redacts provider keys
* the office version token is consistent across VERSION, sw.js, index.html
  and manifest.webmanifest

Usage: python3 scripts/office_doctor.py
Exit status is 0 when every check passes and 1 otherwise.
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

try:
    import yaml  # noqa: F401
    _YAML_AVAILABLE = True
except ImportError:  # pragma: no cover - CI provides PyYAML
    _YAML_AVAILABLE = False

try:
    import check_workflow_yaml as _wf_check
except ImportError:  # pragma: no cover
    _wf_check = None


def _read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except OSError:
        return ""


def check_workflow_yaml() -> tuple[bool, str]:
    """Every workflow file must parse with the strict loader and have jobs."""
    import glob

    paths = sorted(glob.glob(str(ROOT / ".github" / "workflows" / "*.yml")))
    if not paths:
        return False, "no workflow files found"
    for path in paths:
        try:
            if _wf_check is None:
                raise ImportError("check_workflow_yaml unavailable")
            _wf_check.check(path)
        except Exception as exc:  # noqa: BLE001 - report any parse problem
            return False, "%s: %s" % (path, " ".join(str(exc).split())[:200])
    return True, "%d workflow file(s) checked" % len(paths)


def check_task_queue_schedule() -> tuple[bool, str]:
    """office-task-queue-scheduled.yml must run every 15 minutes."""
    path = ROOT / ".github" / "workflows" / "office-task-queue-scheduled.yml"
    text = _read(path)
    if "- cron: '*/15 * * * *'" not in text:
        return False, "task queue runner cron must be */15 * * * * (got: %r)" % (
            next((l.strip() for l in text.splitlines() if "cron:" in l), "missing"))
    return True, "task queue runner runs every 15 minutes"


def check_ai_task_worker_schedule() -> tuple[bool, str]:
    """office-ai-task-worker-scheduled.yml must run every 15 minutes."""
    path = ROOT / ".github" / "workflows" / "office-ai-task-worker-scheduled.yml"
    text = _read(path)
    if "- cron: '7/15 * * * *'" not in text:
        return False, "AI task worker cron must be 7/15 * * * * (got: %r)" % (
            next((l.strip() for l in text.splitlines() if "cron:" in l), "missing"))
    return True, "AI task worker runs every 15 minutes"


def check_night_shift_schedule() -> tuple[bool, str]:
    """office-night-shift.yml must run every 4 hours."""
    path = ROOT / ".github" / "workflows" / "office-night-shift.yml"
    text = _read(path)
    if "- cron: '41 */4 * * *'" not in text:
        return False, "night shift cron must be 41 */4 * * * (got: %r)" % (
            next((l.strip() for l in text.splitlines() if "cron:" in l), "missing"))
    return True, "night shift runs every 4 hours"


def check_shift_agent_crons() -> tuple[bool, str]:
    """Shift Agent wrangler crons: 15-minute cadence plus hourly sitecheck."""
    path = ROOT / "shift-agent" / "wrangler.toml"
    text = _read(path)
    if '"*/15 * * * *"' not in text or '"12 * * * *"' not in text:
        return False, "shift-agent crons must include */15 * * * * and 12 * * * *"
    return True, "shift-agent has 15-minute cadence and hourly sitecheck"


def check_site_doctor() -> tuple[bool, str]:
    """The office standalone build must expose the daily site doctor."""
    core = ROOT / "office" / "standalone-core.part.js"
    text = _read(core)
    if "daily-site-doctor" not in text:
        return False, "office standalone core must register daily-site-doctor"
    api = ROOT / "office" / "standalone-api.part.js"
    api_text = _read(api)
    if "'daily-site-doctor': function () { return runSiteDoctor(); }" not in api_text:
        return False, "daily-site-doctor handler must be wired in standalone-api.part.js"
    return True, "daily site doctor is registered in the office build"


def check_redaction() -> tuple[bool, str]:
    """scripts/office_ai_worker.py must redact provider keys."""
    text = _read(ROOT / "scripts" / "office_ai_worker.py")
    if "def _redact" not in text:
        return False, "office_ai_worker.py must define _redact"
    return True, "office AI worker redacts provider keys"


def check_version_consistency() -> tuple[bool, str]:
    """office/VERSION, sw.js, index.html and manifest must share one version."""
    version_file = ROOT / "office" / "VERSION"
    version = _read(version_file).strip()
    if not version:
        return False, "office/VERSION is empty"
    sw = _read(ROOT / "office" / "sw.js")
    if "var VERSION = '%s';" % version not in sw:
        return False, "office/sw.js VERSION does not match office/VERSION"
    index = _read(ROOT / "office" / "index.html")
    if "v=%s" % version not in index:
        return False, "office/index.html does not reference version %s" % version
    manifest = _read(ROOT / "office" / "manifest.webmanifest")
    if version not in manifest:
        return False, "office/manifest.webmanifest does not reference version %s" % version
    return True, "office version token %s is consistent" % version


CHECKS = (
    check_workflow_yaml,
    check_task_queue_schedule,
    check_ai_task_worker_schedule,
    check_night_shift_schedule,
    check_shift_agent_crons,
    check_site_doctor,
    check_redaction,
    check_version_consistency,
)


def run_all():
    """Run every check and return a list of (name, ok, detail) tuples."""
    results = []
    for func in CHECKS:
        try:
            ok, detail = func()
        except Exception as exc:  # noqa: BLE001 - a broken check must not crash the doctor
            ok, detail = False, "check raised: %s" % " ".join(str(exc).split())[:200]
        results.append((func.__name__, ok, detail))
    return results


def main(argv=None):
    results = run_all()
    failed = 0
    for name, ok, detail in results:
        if ok:
            print("PASS %s: %s" % (name, detail))
        else:
            failed += 1
            print("FAIL %s: %s" % (name, detail))
    print("%d/%d checks passed" % (len(results) - failed, len(results)))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
