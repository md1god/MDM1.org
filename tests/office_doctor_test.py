"""Tests for scripts/office_doctor.py (the Office doctor)."""
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))

import office_doctor  # noqa: E402


class OfficeDoctorTest(unittest.TestCase):
    def test_all_checks_pass(self):
        results = office_doctor.run_all()
        self.assertTrue(results, "the doctor must run at least one check")
        for name, ok, detail in results:
            self.assertTrue(ok, "%s failed: %s" % (name, detail))

    def test_task_queue_schedule_is_every_15_minutes(self):
        ok, detail = office_doctor.check_task_queue_schedule()
        self.assertTrue(ok, detail)

    def test_ai_task_worker_schedule_is_every_15_minutes(self):
        ok, detail = office_doctor.check_ai_task_worker_schedule()
        self.assertTrue(ok, detail)

    def test_night_shift_is_every_4_hours(self):
        ok, detail = office_doctor.check_night_shift_schedule()
        self.assertTrue(ok, detail)

    def test_shift_agent_crons(self):
        ok, detail = office_doctor.check_shift_agent_crons()
        self.assertTrue(ok, detail)

    def test_site_doctor_wiring(self):
        ok, detail = office_doctor.check_site_doctor()
        self.assertTrue(ok, detail)

    def test_redaction(self):
        ok, detail = office_doctor.check_redaction()
        self.assertTrue(ok, detail)

    def test_version_consistency(self):
        ok, detail = office_doctor.check_version_consistency()
        self.assertTrue(ok, detail)

    def test_workflow_yaml_check_passes_for_repo(self):
        ok, detail = office_doctor.check_workflow_yaml()
        self.assertTrue(ok, detail)

    def test_task_queue_schedule_detects_wrong_cron(self):
        with tempfile.TemporaryDirectory() as tmp:
            wf = Path(tmp) / ".github" / "workflows"
            wf.mkdir(parents=True)
            (wf / "office-task-queue-scheduled.yml").write_text(
                "name: x\non:\n  schedule:\n    - cron: '*/5 * * * *'\n",
                encoding="utf-8")
            old_root = office_doctor.ROOT
            office_doctor.ROOT = Path(tmp)
            try:
                ok, detail = office_doctor.check_task_queue_schedule()
                self.assertFalse(ok, "a 5-minute cron must fail the doctor")
            finally:
                office_doctor.ROOT = old_root


if __name__ == "__main__":
    unittest.main()
