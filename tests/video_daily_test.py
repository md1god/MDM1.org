import base64
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import video_daily as VD  # noqa: E402
import video_publish as VP  # noqa: E402

SLUG = "image-format-converter"
URL = "https://mdm1.org/apps/image-format-converter.html"


class VideoDailyTest(unittest.TestCase):
    def test_plan_comes_from_the_real_page(self):
        plan = VD.plan_for(SLUG)
        self.assertEqual(plan["slug"], SLUG)
        self.assertEqual(len(plan["scenes"]), 4)
        self.assertIn(URL, plan["captions"]["tiktok"])
        self.assertIn("https://md1usd.com", plan["captions"]["tiktok"])
        yt = plan["captions"]["youtube"]
        self.assertTrue(yt["title"] and yt["description"] and yt["tags"])
        self.assertIn(URL, yt["description"])
        self.assertTrue(plan["captions"]["snapchat"])
        self.assertEqual(plan["platforms"], ["tiktok", "instagram", "threads", "youtube", "snapchat"])

    def test_agent_prompt_is_grounded_in_the_page(self):
        plan = VD.plan_for(SLUG)
        prompt = VD.agent_prompt(plan)
        self.assertIn(plan["facts"]["title"], prompt)
        self.assertIn("بلا أرقام أو ادعاءات", prompt)
        self.assertIn('"hook"', prompt)
        self.assertIn(URL, prompt)

    def test_missing_app_is_a_clean_error(self):
        with self.assertRaises(ValueError):
            VD.plan_for("does-not-exist")


class VideoPublishTest(unittest.TestCase):
    def test_dry_run_targets_one_video_per_day(self):
        state = {"tiktok:2026-12-16": "posted"}
        out = VP.targets(["tiktok", "instagram", "threads"], {"instagram": True}, state, "2026-12-16")
        self.assertEqual([o["action"] for o in out], ["already", "post", "no-session"])

    def test_sessions_come_from_secret_names_only(self):
        got = VP.sessions_from_env({"TIKTOK_STORAGE_STATE_B64": "x"})
        self.assertEqual(got, {"tiktok": True, "instagram": False, "threads": False, "youtube": False, "snapchat": False})

    def test_session_file_is_validated(self):
        good = base64.b64encode(json.dumps({"cookies": [{"name": "a"}], "origins": []}).encode()).decode()
        bad = base64.b64encode(b'{"x":1}').decode()
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(VP.write_session(good, os.path.join(d, "s.json")), 1)
            with self.assertRaises(ValueError):
                VP.write_session(bad, os.path.join(d, "b.json"))

    def test_dry_run_publish_opens_nothing(self):
        plan = {"date": "2026-12-16", "platforms": ["tiktok"], "captions": {"tiktok": "t"}}
        res, state = VP.publish(plan, "x.mp4", {"tiktok": True}, {}, dry_run=True)
        self.assertEqual(res[0]["action"], "post")
        self.assertEqual(state, {})


if __name__ == "__main__":
    unittest.main()
