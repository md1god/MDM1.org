import unittest

from scripts.privacy_build_scrub import AD_SCRIPT, AD_PUSH, AD_META, AD_SLOT


class PrivacyBuildScrubberTests(unittest.TestCase):
    def test_removes_ad_script_with_whitespace_in_closing_tag(self):
        for closing in ("</script>", "</script >", "</ script >", "</SCRIPT   >"):
            source = '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"></script>'
            source = source.replace("</script>", closing)
            self.assertEqual(AD_SCRIPT.sub("", source), "")

    def test_removes_inline_ad_push_with_whitespace_closing_tag(self):
        source = '<script>(adsbygoogle = window.adsbygoogle || []).push({});</script >'
        self.assertEqual(AD_PUSH.sub("", source), "")

    def test_removes_ad_meta_and_slots(self):
        self.assertEqual(AD_META.sub("", '<meta name="google-adsense-account" content="x">'), "")
        self.assertEqual(AD_SLOT.sub("", '<ins class="adsbygoogle">ad</ins >'), "")


if __name__ == "__main__":
    unittest.main()
