import unittest
from scripts.privacy_build_scrub import scrub_html

class PrivacyBuildScrubTests(unittest.TestCase):
    def test_removes_adsense_and_known_trackers(self):
        source = '''<html><head>
<meta name="google-adsense-account" content="ca-pub-test">
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"></script>
<script src="https://www.googletagmanager.com/gtag/js?id=G-TEST"></script>
<script>gtag('config', 'G-TEST');</script>
<ins class="adsbygoogle">slot</ins>
</head><body><p>Keep this content</p></body></html>'''
        cleaned, removed, added = scrub_html(source)
        self.assertNotIn('google-adsense-account', cleaned)
        self.assertNotIn('googlesyndication', cleaned)
        self.assertNotIn('googletagmanager', cleaned)
        self.assertNotIn("gtag('config'", cleaned)
        self.assertNotIn('adsbygoogle', cleaned)
        self.assertIn('Keep this content', cleaned)
        self.assertGreaterEqual(removed, 5)
        self.assertTrue(added)

    def test_keeps_first_party_and_user_selected_translation(self):
        source = '''<html><head><script src="/app.js"></script>
<script src="https://translate.google.com/translate_a/element.js"></script></head><body>ok</body></html>'''
        cleaned, removed, added = scrub_html(source)
        self.assertIn('/app.js', cleaned)
        self.assertIn('translate.google.com', cleaned)
        self.assertEqual(removed, 0)
        self.assertTrue(added)

    def test_detects_tracker_urls_in_executable_assets(self):
        from scripts.privacy_build_scrub import find_tracker_urls
        self.assertTrue(find_tracker_urls("const endpoint = 'https://www.googletagmanager.com/gtag/js';"))
        self.assertEqual(find_tracker_urls("const translation = 'https://translate.google.com/translate_a/element.js';"), [])

    def test_does_not_duplicate_referrer_policy(self):
        source = '<html><head><meta name="referrer" content="no-referrer"></head></html>'
        cleaned, removed, added = scrub_html(source)
        self.assertEqual(cleaned, source)
        self.assertFalse(added)

if __name__ == '__main__':
    unittest.main()
