import unittest

from scripts.inject_menu_and_card import transform

MENU = {
    "style": "<style>#mdm1m-btn{display:block}</style>",
    "button": '<button id="mdm1m-btn" type="button">Menu</button>',
    "panel_inner": '<a href="index.html">Home</a>',
    "script": "<script>window.menuReady = true;</script>",
}
HTML = "<!doctype html><html><head><title>Test</title></head><body><main>Content</main></body></html>"


class LightweightPageInjectionTests(unittest.TestCase):
    def test_regular_content_page_does_not_load_global_auth_3d_or_music(self):
        result = transform(HTML, MENU, "pages/example.html")
        self.assertNotIn("mdm1-auth-button.js", result)
        self.assertNotIn("mdm1-3d.js", result)
        self.assertNotIn("global.js", result)
        self.assertNotIn("music-resume.js", result)
        self.assertIn("/js/lang.js", result)
        self.assertIn('id="mdm1m-btn"', result)

    def test_homepage_music_is_opt_in_and_still_has_no_global_auth_or_3d(self):
        result = transform(HTML, MENU, "index.html")
        self.assertIn('id="bg-music"', result)
        self.assertIn("/js/global.js", result)
        self.assertIn("/js/music-resume.js", result)
        self.assertNotIn("mdm1-auth-button.js", result)
        self.assertNotIn("mdm1-3d.js", result)

    def test_existing_music_page_gets_deferred_resume_script(self):
        source = HTML.replace("<main>Content</main>", '<audio id="bg-music"></audio><main>Content</main>')
        result = transform(source, MENU, "pages/music.html")
        self.assertIn('/js/music-resume.js" defer', result)
        self.assertNotIn("/js/global.js", result)


if __name__ == "__main__":
    unittest.main()
