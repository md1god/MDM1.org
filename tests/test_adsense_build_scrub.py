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

    def test_removes_common_ad_network_script_and_pixel(self):
        source = '''<html><head>
<script async src="https://www.googletagservices.com/tag/js/gpt.js"></script>
<script src="https://static.taboola.com/libtrc/site.js"></script>
<img src="https://pixel.criteo.com/track.gif" alt="">
</head><body><p>Keep page content</p></body></html>'''
        cleaned = clean(source)
        self.assertNotIn('googletagservices.com', cleaned)
        self.assertNotIn('taboola.com', cleaned)
        self.assertNotIn('criteo.com', cleaned)
        self.assertIn('Keep page content', cleaned)

    def test_removes_inline_script_with_ad_network_endpoint(self):
        source = '''<html><head><script>
fetch("https://www.taboola.com/track/event");
</script></head><body><p>Keep page content</p></body></html>'''
        cleaned = clean(source)
        self.assertNotIn('taboola.com', cleaned)
        self.assertIn('Keep page content', cleaned)

    def test_removes_tracker_iframe_and_preconnect(self):
        source = '''<html><head>
<link rel="preconnect" href="https://www.criteo.com">
</head><body>
<iframe src="https://www.taboola.com/ad-frame"><p>ad frame</p></iframe>
<p>Keep page content</p></body></html>'''
        cleaned = clean(source)
        self.assertNotIn('criteo.com', cleaned)
        self.assertNotIn('taboola.com', cleaned)
        self.assertNotIn('ad frame', cleaned)
        self.assertIn('Keep page content', cleaned)

    def test_removes_inline_ad_push_with_whitespace_closing_tag(self):
        source = '<html><head><script>(adsbygoogle = window.adsbygoogle || []).push({});</script ></head></html>'
        self.assertNotIn("adsbygoogle", clean(source).lower())

    def test_removes_tracker_urls_from_lazy_loading_and_resource_attributes(self):
        source = '''<html><head>
<img data-src="https://pixel.criteo.com/lazy.gif" alt="tracking pixel">
<iframe data-lazy-src="https://www.taboola.com/lazy-frame"><p>tracker frame</p></iframe>
<link rel="preload" as="image" imagesrcset="https://www.googletagmanager.com/pixel.png 1x">
<div style="background-image:url(https://www.hotjar.com/track.gif)">Keep page content</div>
</head><body><p>Visible content remains</p></body></html>'''
        cleaned = clean(source)
        for host in ('criteo.com', 'taboola.com', 'googletagmanager.com', 'hotjar.com'):
            self.assertNotIn(host, cleaned)
        self.assertIn('Visible content remains', cleaned)
        self.assertIn('Keep page content', cleaned)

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

    def test_removes_ad_meta_and_slots(self):
        source = '<html><head><meta name="google-adsense-account" content="x"><ins class="adsbygoogle">ad</ins ></head></html>'
        self.assertNotIn("google-adsense-account", clean(source))
        self.assertNotIn("class=\"adsbygoogle\"", clean(source))


if __name__ == "__main__":
    unittest.main()
