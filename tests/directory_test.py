import json, re, subprocess, sys, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_directory as B


class DirectoryTests(unittest.TestCase):
    def test_every_item_listed_once_with_description(self):
        B.build()
        t = (ROOT / "directory" / "index.html").read_text(encoding="utf-8")
        n = len(B.rows()) + len(B.plans())
        self.assertEqual(t.count('class="dir-item"'), n)
        for _, _, r in B.rows()[:50]:
            self.assertIn(f'/{r["slug"]}.html">', t)

    def test_short_trims(self):
        self.assertLessEqual(len(B.short("كلمة " * 100)), 125)
        self.assertEqual(B.expansion("age-calculator-for-the-web"), "Age Calculator Web")


if __name__ == "__main__":
    unittest.main()
