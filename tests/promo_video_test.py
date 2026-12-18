import json
import os
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import promo_video as pv  # noqa: E402


class PromoVideo(unittest.TestCase):
    def test_bad_slugs_are_refused(self):
        for bad in ("", "../secret", "a b", "x" * 60, "index"):
            with self.assertRaises(ValueError, msg=bad):
                pv.app_file(bad)

    def test_facts_come_from_the_real_page(self):
        facts = pv.page_facts('<html><head><title>Invoice Ledger | MDM1</title>'
                              '<meta name="description" content="Manage invoices offline."></head></html>')
        self.assertEqual(facts["title"], "Invoice Ledger")
        self.assertEqual(facts["description"], "Manage invoices offline.")

    def test_plan_has_four_honest_scenes(self):
        scenes = pv.plan({"title": "Invoice Ledger", "description": "Manage invoices offline."}, "invoice-ledger")
        self.assertEqual([s["kind"] for s in scenes], ["title", "shot", "shot", "cta"])
        joined = " ".join(s["caption"] + " " + s["narration"] for s in scenes)
        self.assertIn("Invoice Ledger", joined)
        self.assertIn("mdm1", joined)
        for fake in ("اشترك", "اشتر", "احصل على", "الأفضل", "100%"):
            self.assertNotIn(fake, joined, "no invented claim: " + fake)

    def test_captions_link_the_real_app_once(self):
        caps = pv.captions({"title": "Invoice Ledger", "description": "Manage invoices offline."}, "invoice-ledger")
        for name in ("tiktok", "instagram", "threads"):
            self.assertEqual(caps[name].count("https://mdm1.org/apps/invoice-ledger.html"), 1, name)
            self.assertIn("Invoice Ledger", caps[name])

    def test_plan_only_runs_without_media_tools(self):
        r = subprocess.run([sys.executable, "-X", "utf8", str(ROOT / "scripts" / "promo_video.py"),
                            "--slug", "image-format-converter", "--plan-only"],
                           capture_output=True, text=True, encoding="utf-8")
        self.assertEqual(r.returncode, 0, r.stderr)
        data = json.loads(r.stdout)
        self.assertEqual(data["slug"], "image-format-converter")
        self.assertEqual(len(data["scenes"]), 4)
        self.assertIn("mdm1.org/apps", data["captions"]["tiktok"])

    def test_plan_only_reports_a_missing_app(self):
        r = subprocess.run([sys.executable, "-X", "utf8", str(ROOT / "scripts" / "promo_video.py"),
                            "--slug", "does-not-exist", "--plan-only"],
                           capture_output=True, text=True, encoding="utf-8")
        self.assertEqual(r.returncode, 2)
        self.assertIn("no app page", r.stderr)

    def test_media_rendering_requires_explicit_owner_opt_in(self):
        old = os.environ.pop("ALLOW_PROMO_VIDEO", None)
        try:
            r = subprocess.run([sys.executable, "-X", "utf8", str(ROOT / "scripts" / "promo_video.py"),
                                "--slug", "image-format-converter"],
                               capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(r.returncode, 3)
            self.assertIn("owner approval required", r.stderr)
        finally:
            if old is not None:
                os.environ["ALLOW_PROMO_VIDEO"] = old


if __name__ == "__main__":
    unittest.main()
