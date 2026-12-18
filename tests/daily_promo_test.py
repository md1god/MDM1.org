import json, os, sys, tempfile, types, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import daily_promo as dp  # noqa: E402

GOOD = {"x": "أداة مفيدة لإدارة العملاء والفواتير بسهولة", "linkedin": "منشور لينكدإن عن الأداة وفوائدها", "facebook": "منشور فيسبوك عن الأداة وفوائدها",
        "telegram": "منشور تليجرام عن الأداة وفوائدها", "instagram": "منشور إنستجرام عن الأداة وفوائدها",
        "github": "منشور جيت هب عن الأداة وفوائدها للـ pull requests",
        "reddit": "منشور ريدت للبروفايل الشخصي عن الأداة وفوائدها",
        "tiktok": {"caption": "وصف تيك توك", "hashtags": ["أدوات", "#mdm1"], "script": "سكربت قصير"},
        "offer": "إعداد مخصص مع تركيب وتدريب ودعم", "outreach": "مرحباً، هل يناسبك عرض سريع للأداة؟"}


class Promo(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp()) / "daily-promo.json"
        dp.OUT = self.tmp
        os.environ["DRY_RUN"] = "1"
        os.environ["PROMO_DATE"] = "2026-11-28"

    def stub(self, reply):
        m = types.ModuleType("llm"); m.chat_json = lambda *a, **k: reply
        sys.modules["llm"] = m

    def test_product_is_real_page(self):
        f = dp.pick_product([], "2026-11-28")
        self.assertTrue(f and f["url"].startswith("https://mdm1.org/") and f["title"] and f["description"])
        self.assertTrue(dp.local_file(f["url"]))
        # every pack carries a real product image (page og:image or the site card)
        self.assertTrue(f.get("image", "").startswith("https://mdm1.org/"), f.get("image"))

    def test_rotation_avoids_recent(self):
        a = dp.pick_product([], "d1")
        b = dp.pick_product([{"url": a["url"]}], "d2")
        self.assertNotEqual(a["url"], b["url"])

    def test_a_measured_winner_repeats_every_third_day(self):
        f = dp.pick_product([], "d1")
        tmp = Path(tempfile.mkdtemp()) / "winners.json"
        tmp.write_text(json.dumps({"winners": [{"url": f["url"], "views": 900, "platform": "tiktok"}]}), encoding="utf-8")
        old = dp.WINNERS
        dp.WINNERS = tmp
        try:
            self.assertEqual(dp.pick_product([], "2026-12-18")["url"], f["url"])   # day 18: winner
            self.assertNotEqual(dp.pick_product([{"url": f["url"]}], "2026-12-17")["url"], f["url"])  # normal rotation
        finally:
            dp.WINNERS = old

    def test_a_bad_winners_file_keeps_the_rotation(self):
        tmp = Path(tempfile.mkdtemp()) / "winners.json"
        tmp.write_text("not json", encoding="utf-8")
        old = dp.WINNERS
        dp.WINNERS = tmp
        try:
            self.assertEqual(dp.winners(), [])
            self.assertTrue(dp.pick_product([], "2026-12-18"))
        finally:
            dp.WINNERS = old

    def test_ai_reply_is_cleaned_and_bounded(self):
        f = dp.pick_product([], "d")
        self.stub(dict(GOOD, x="ا" * 400))
        posts, src = dp.generate(f)
        self.assertEqual(src, "ai")
        site = "https://mdm1.org/"
        site2 = "https://md1usd.com"
        # X counts every link as 23 characters, whatever its real length (3 links now).
        self.assertLessEqual(len(posts["x"].replace(f["url"], "").replace(site, "").replace(site2, "")) + 69, 280)
        self.assertIn(f["url"], posts["x"])
        self.assertTrue(posts["x"].endswith(site + " " + site2))
        for k in ("linkedin", "facebook", "telegram", "instagram", "github"):
            self.assertIn(f["url"], posts[k])
            self.assertIn(site, posts[k])
            self.assertIn(site2, posts[k])
        self.assertIn(site, posts["tiktok"]["caption"])
        self.assertIn(site2, posts["tiktok"]["caption"])
        self.assertTrue(all(t.startswith("#") and " " not in t for t in posts["tiktok"]["hashtags"]))

    def test_reddit_post_goes_to_the_profile_without_promo_links(self):
        f = dp.pick_product([], "d")
        self.stub(dict(GOOD))
        posts, _ = dp.generate(f)
        self.assertIn("reddit", posts)
        self.assertNotIn(f["url"], posts["reddit"], "office Reddit comments never carry promo links")
        self.assertNotIn("https://", posts["reddit"])
        self.assertNotIn("/r/", posts["reddit"], "profile post only: never a subreddit")

    def test_template_when_model_fails(self):
        f = dp.pick_product([], "d")
        for bad in (None, {"x": "قصير"}, "text"):
            self.stub(bad)
            posts, src = dp.generate(f)
            self.assertEqual(src, "template")
            self.assertLessEqual(len(posts["x"].replace(f["url"], "").replace("https://mdm1.org/", "")) + 46, 280)

    def test_main_is_idempotent_and_never_stores_secrets(self):
        self.stub(GOOD)
        os.environ["TELEGRAM_BOT_TOKEN"] = "SECRET-TOKEN-123"
        self.assertEqual(dp.main(), 0)
        first = self.tmp.read_text(encoding="utf-8")
        self.assertNotIn("SECRET-TOKEN-123", first)
        data = json.loads(first)
        self.assertEqual(len(data["items"]), 3)
        self.assertEqual([i.get("slot") for i in data["items"]], [1, 2, 3])
        self.assertEqual({i["date"] for i in data["items"]}, {"2026-11-28"})
        self.assertEqual(len({i["url"] for i in data["items"]}), 3)
        for i in data["items"]:
            self.assertTrue(str(i.get("image") or "").startswith("https://mdm1.org/"), i.get("image"))
        self.assertEqual(dp.main(), 0)
        self.assertEqual(self.tmp.read_text(encoding="utf-8"), first)
        os.environ["PROMO_DATE"] = "2026-11-29"
        dp.main()
        d2 = json.loads(self.tmp.read_text(encoding="utf-8"))
        self.assertEqual(len(d2["items"]), 6)
        self.assertNotEqual(d2["items"][0]["url"], d2["items"][1]["url"])


if __name__ == "__main__":
    unittest.main()
