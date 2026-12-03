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

    def test_privacy_policy_discloses_external_services_and_session_identifier(self):
        source = self.read("privacy.html")
        self.assertIn("معرّف عشوائي مؤقت للجلسة فقط", source)
        self.assertIn("GameMonetize", source)
        self.assertIn("Supabase", source)
        self.assertIn("Google AdSense", source)


if __name__ == "__main__":
    unittest.main()
