"""Regression tests for deploy-time shared-menu/resource injection."""
import unittest

from scripts.inject_menu_and_card import ROOT, extract_homepage_menu, transform


class InjectMenuAndCardTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.menu = extract_homepage_menu(ROOT)

    def test_explorer_keeps_site_menu_and_language_without_music_or_3d(self):
        source = (ROOT / "Explorer/index.html").read_text(encoding="utf-8")
        transformed = transform(source, self.menu, ("deadbeef", "cafef00d"))

        self.assertIn('id="mdm1m-btn"', transformed)
        self.assertIn("js/lang.js?v=20261203notranslate", transformed)
        self.assertIn('src="/js/global.js"', transformed)
        self.assertIn('content="https://mdm1.org/explorer/explorer-card.jpg"', transformed)
        self.assertNotIn('id="bg-music"', transformed)
        self.assertNotIn('id="music-btn"', transformed)
        self.assertNotIn("js/music-resume.js", transformed)
        self.assertNotIn("js/mdm1-3d.js", transformed)
        self.assertNotIn("css/mdm1-3d.css", transformed)

    def test_regular_pages_keep_existing_site_music_and_3d_injection(self):
        source = "<!doctype html><html><head><title>Regular page</title></head><body></body></html>"
        transformed = transform(source, self.menu, ("deadbeef", "cafef00d"))

        self.assertIn('id="mdm1m-btn"', transformed)
        self.assertIn('id="bg-music"', transformed)
        self.assertIn('src="/js/global.js"', transformed)
        self.assertIn("js/music-resume.js", transformed)
        self.assertIn("js/mdm1-3d.js?v=deadbeef", transformed)
        self.assertIn("css/mdm1-3d.css?v=cafef00d", transformed)


if __name__ == "__main__":
    unittest.main()
