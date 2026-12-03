from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


class PrivacyPolicyRegressionTests(unittest.TestCase):
    def read(self, relative):
        return (ROOT / relative).read_text(encoding="utf-8")

    def test_report_identifier_is_session_only(self):
        source = self.read("js/ads.js")
        self.assertIn("sessionStorage.getItem('mdm1_report_sid')", source)
        self.assertIn("sessionStorage.setItem('mdm1_report_sid', v)", source)
        self.assertIn("localStorage.removeItem('mdm1_cid')", source)
        self.assertNotIn("localStorage.getItem('mdm1_cid')", source)
        self.assertNotIn("localStorage.setItem('mdm1_cid'", source)

    def test_security_worker_limits_device_access_to_same_origin(self):
        source = self.read("edge/security-headers-worker.js")
        self.assertIn("'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=()'", source)
        self.assertIn("'X-DNS-Prefetch-Control': 'off'", source)
        self.assertIn("'Referrer-Policy': 'strict-origin-when-cross-origin'", source)

    def test_game_content_requires_explicit_session_consent_and_no_referrer(self):
        source = self.read("games.html")
        self.assertIn("mdm1_external_game_consent", source)
        self.assertIn("window.confirm(", source)
        self.assertNotIn("gamemonetize.com/feed.php", source)
        self.assertNotIn("fetchFeedPages", source)
        self.assertIn('referrerpolicy="no-referrer"', source)

    def test_account_sync_is_not_started_at_page_load(self):
        source = self.read("js/mdm1-account.js")
        self.assertNotRegex(source, r"\n  hydrateRemote\(\);\n")

    def test_supabase_browser_library_is_first_party_hosted(self):
        paths = [
            "hub.html", "discover/index.html", "pages/ads.html",
            "pages/join.html", "pages/ideas.html", "pages/ATM.html",
            "js/mdm1-auth-button.js", "giza3d/js/contrib.js", "mecca3d/js/contrib.js",
        ]
        for path in paths:
            with self.subTest(path=path):
                source = self.read(path)
                self.assertNotIn("cdn.jsdelivr.net/npm/@supabase/supabase-js", source)
                self.assertNotIn("unpkg.com/@supabase/supabase-js", source)
        self.assertIn("/js/vendor/supabase.js", self.read("hub.html"))

    def test_private_office_csp_has_no_unused_google_or_cdn_origins(self):
        source = self.read("office/index.html")
        csp = source.split('Content-Security-Policy" content="', 1)[1].split('"', 1)[0]
        for origin in ("translate.google.com", "translate.googleapis.com", "cdn.jsdelivr.net", "www.gstatic.com"):
            self.assertNotIn(origin, csp)

    def test_privacy_policy_discloses_external_services_and_session_identifier(self):
        source = self.read("privacy.html")
        self.assertIn("معرّف عشوائي مؤقت للجلسة فقط", source)
        self.assertIn("GameMonetize", source)
        self.assertIn("Supabase", source)
        self.assertIn("Google AdSense", source)


if __name__ == "__main__":
    unittest.main()
