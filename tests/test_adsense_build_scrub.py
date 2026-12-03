import unittest

from scripts import privacy_build_scrub as scrub


def clean(source):
    if hasattr(scrub, "scrub_html"):
        return scrub.scrub_html(source)[0]
    source = scrub.AD_PUSH.sub("", source)
    source = scrub.AD_SLOT.sub("", source)
    source = scrub.AD_META.sub("", source)
    return scrub.AD_SCRIPT.sub("", source)


class AdMarkupScrubberTests(unittest.TestCase):
    def test_removes_ad_script_with_whitespace_in_closing_tag(self):
        for closing in ("</script>", "</script >", "</SCRIPT   >"):
            source = '<html><head><script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"></script></head></html>'
            source = source.replace("</script>", closing)
            self.assertNotIn("googlesyndication", clean(source).lower())

    def test_removes_inline_ad_push_with_whitespace_closing_tag(self):
        source = '<html><head><script>(adsbygoogle = window.adsbygoogle || []).push({});</script ></head></html>'
        self.assertNotIn("adsbygoogle", clean(source).lower())

    def test_keeps_first_party_and_user_selected_translation(self):
        source = '<html><head><script src="/app.js"></script><script src="https://translate.google.com/translate_a/element.js"></script></head><body>ok</body></html>'
        cleaned = clean(source)
        self.assertIn('/app.js', cleaned)
        self.assertIn('translate.google.com', cleaned)

    def test_enforces_safe_referrer_policy(self):
        source = '<html><head><meta name="referrer" content="unsafe-url"></head><body>ok</body></html>'
        cleaned = clean(source)
        self.assertIn('content="strict-origin-when-cross-origin"', cleaned)
        self.assertNotIn('unsafe-url', cleaned)

    def test_detects_tracker_urls_in_assets(self):
        self.assertTrue(scrub.find_tracker_urls("const x = 'https://www.googletagmanager.com/gtag/js';"))
        self.assertEqual(scrub.find_tracker_urls("const x = 'https://translate.google.com/translate_a/element.js';"), [])

    def test_removes_known_tracker_iframes_and_external_resource_tags(self):
        source = (
            '<html><head><link rel="preconnect" href="https://www.googletagmanager.com">'
            '</head><body><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-X"></iframe>'
            '<img src="https://www.google-analytics.com/pixel"><p>keep</p></body></html>'
        )
        cleaned = clean(source)
        self.assertNotIn('googletagmanager.com', cleaned)
        self.assertNotIn('google-analytics.com', cleaned)
        self.assertIn('<p>keep</p>', cleaned)

    def test_removes_inline_script_with_known_tracker_endpoint(self):
        source = '<html><head><script>fetch("https://www.google-analytics.com/collect");</script></head></html>'
        self.assertNotIn('google-analytics.com', clean(source))

    def test_keeps_functional_non_tracker_iframe(self):
        source = '<html><body><iframe src="https://games.example.org/play"></iframe></body></html>'
        self.assertIn('games.example.org', clean(source))

    def test_removes_ad_meta_and_slots(self):
        source = '<html><head><meta name="google-adsense-account" content="x"><ins class="adsbygoogle">ad</ins ></head></html>'
        self.assertNotIn("google-adsense-account", clean(source))
        self.assertNotIn("class=\"adsbygoogle\"", clean(source))


if __name__ == "__main__":
    unittest.main()
