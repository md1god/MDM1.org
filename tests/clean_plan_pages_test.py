import importlib.util
import os
import sys
import unittest

spec = importlib.util.spec_from_file_location(
    "clean_plan_pages", os.path.join(os.path.dirname(__file__), "..", "scripts", "clean-plan-pages.py"))
clean = importlib.util.module_from_spec(spec)
spec.loader.exec_module(clean)


class CleanTextTest(unittest.TestCase):
    def test_percent_statistic_segment_is_dropped(self):
        text = "نص عادي أول. توفر هذه الطريقة 30% من الوقت. نص عادي ثانٍ مهم يبقى."
        out, n = clean.clean_text(text)
        self.assertEqual(n, 1)
        self.assertNotIn("30%", out)
        self.assertIn("نص عادي أول", out)
        self.assertIn("ثانٍ مهم يبقى", out)

    def test_turkish_prefix_percent_is_dropped(self):
        text = "Normal text here. %100 yerel gizlilik iddiasi. Another normal sentence."
        out, n = clean.clean_text(text)
        self.assertEqual(n, 1)
        self.assertNotIn("%100", out)

    def test_segment_with_source_link_is_kept(self):
        text = "تشير الدراسة إلى توفير 30% من الوقت. المصدر https://example.com/study يوضح النتيجة كاملة."
        out, n = clean.clean_text(text)
        self.assertIn("30%", out)

    def test_language_count_claim_is_dropped(self):
        text = "يعمل التطبيق بـ 10 لغات مختلفة. يعمل على الهاتف والحاسوب معًا."
        out, n = clean.clean_text(text)
        self.assertEqual(n, 1)
        self.assertNotIn("10 لغات", out)
        self.assertIn("الهاتف والحاسوب", out)

    def test_bullet_segments(self):
        text = "• ميزة أولى مفيدة جدًا للاستخدام اليومي. • يقلل الوقت بنسبة 50–70% حسب التقديرات. • ميزة ثالثة قوية."
        out, n = clean.clean_text(text)
        self.assertEqual(n, 1)
        self.assertIn("ميزة أولى", out)
        self.assertIn("ميزة ثالثة", out)

    def test_plain_text_unchanged(self):
        text = "جملة عادية بلا أرقام إطلاقًا. وجملة أخرىtype."
        out, n = clean.clean_text(text)
        self.assertEqual(out, text)
        self.assertEqual(n, 0)

    def test_noindex_insertion(self):
        html = "<html><head><title>x</title></head><body>hi</body></html>"
        out, added = clean.ensure_noindex(html)
        self.assertTrue(added)
        self.assertIn('content="noindex,follow"', out)
        out2, added2 = clean.ensure_noindex(out)
        self.assertFalse(added2)


if __name__ == "__main__":
    unittest.main()
