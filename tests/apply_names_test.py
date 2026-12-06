import json, sys, tempfile, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import apply_names as A


class ApplyNamesTests(unittest.TestCase):
    def test_plan_rename_in_file_index_and_registry(self):
        tmp = Path(tempfile.mkdtemp())
        (tmp / "pages").mkdir()
        (tmp / "pages" / "5.html").write_text("<title>Old — خطة مشروع كاملة</title><h1>Old — خطة مشروع كاملة</h1>", encoding="utf-8")
        (tmp / "pages" / "index.html").write_text('<a href="5.html" class="g">Old — خطة مشروع كاملة</a><a href="6.html">Old</a>', encoding="utf-8")
        A.ROOT = tmp
        cache = {}
        self.assertEqual(A.rename_plan(5, "Old", "GaugeGrid", cache), 1)
        self.assertIn("GaugeGrid — خطة", (tmp / "pages" / "5.html").read_text(encoding="utf-8"))
        idx = cache[tmp / "pages" / "index.html"]
        self.assertIn(">GaugeGrid — خطة مشروع كاملة</a>", idx)
        self.assertIn('<a href="6.html">Old</a>', idx)     # other pages with the same old name untouched
        self.assertEqual(A.current_plan_name({"title": "X — خطة مشروع كاملة"}), "X")


if __name__ == "__main__":
    unittest.main()
