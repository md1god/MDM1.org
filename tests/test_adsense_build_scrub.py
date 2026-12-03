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
        for closing in ("</script>", "</script >", "</ script >", "</SCRIPT   >"):
            source = '<html><head><script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"></script></head></html>'
            source = source.replace("</script>", closing)
            self.assertNotIn("googlesyndication", clean(source).lower())

    def test_removes_inline_ad_push_with_whitespace_closing_tag(self):
        source = '<html><head><script>(adsbygoogle = window.adsbygoogle || []).push({});</script ></head></html>'
        self.assertNotIn("adsbygoogle", clean(source).lower())

    def test_removes_ad_meta_and_slots(self):
        source = '<html><head><meta name="google-adsense-account" content="x"><ins class="adsbygoogle">ad</ins ></head></html>'
        self.assertNotIn("google-adsense-account", clean(source))
        self.assertNotIn("class=\"adsbygoogle\"", clean(source))


if __name__ == "__main__":
    unittest.main()
