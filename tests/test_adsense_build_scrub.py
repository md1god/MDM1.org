import unittest

from scripts.privacy_build_scrub import scrub_html, find_tracker_urls


class AdMarkupScrubberTests(unittest.TestCase):
    def test_removes_ad_script_with_whitespace_closing_tag(self):
        for closing in ("</script>", "</script >", "</SCRIPT   >"):
            source = '<html><head><script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"></script></head></html>'
            source = source.replace("</script>", closing)
            cleaned, removed, _ = scrub_html(source)
            self.assertNotIn("googlesyndication", cleaned.lower())
            self.assertGreaterEqual(removed, 1)

    def test_keeps_first_party_and_translation(self):
        source = '<html><head><script src="/app.js"></script><script src="https://translate.google.com/translate_a/element.js"></script></head></html>'
        cleaned, removed, _ = scrub_html(source)
        self.assertIn('/app.js', cleaned)
        self.assertIn('translate.google.com', cleaned)
        self.assertEqual(removed, 0)

    def test_detects_tracker_urls_in_assets(self):
        self.assertTrue(find_tracker_urls("const x = 'https://www.googletagmanager.com/gtag/js';"))
        self.assertEqual(find_tracker_urls("const x = 'https://translate.google.com/translate_a/element.js';"), [])


if __name__ == "__main__":
    unittest.main()
