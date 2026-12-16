import base64
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import forum_reply_executor as fx  # noqa: E402
import make_storage_state as mss  # noqa: E402


class ForumExecutorTest(unittest.TestCase):
    def test_storage_state_roundtrip(self):
        state = {"cookies": [{"name": "xf_session", "value": "abc", "domain": ".forobeta.com", "path": "/", "expires": -1, "httpOnly": True, "secure": True, "sameSite": "Lax"}], "origins": []}
        encoded = base64.b64encode(json.dumps(state).encode("utf-8")).decode("ascii")
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "state.json")
            self.assertEqual(fx.write_storage_state(encoded, path), 1)
            loaded = json.load(open(path, encoding="utf-8"))
            self.assertEqual(loaded["cookies"][0]["name"], "xf_session")

    def test_storage_state_rejects_garbage(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            bad = base64.b64encode(b'{"nope":1}').decode("ascii")
            with self.assertRaises(ValueError):
                fx.write_storage_state(bad, os.path.join(d, "x.json"))

    def test_cookie_header_parsing(self):
        cookies = mss.parse_cookies("xf_session=abc123; xf_user=42-xyz; theme=dark")
        self.assertEqual([c["name"] for c in cookies], ["xf_session", "xf_user", "theme"])
        self.assertTrue(all(c["domain"] == ".forobeta.com" for c in cookies))
        self.assertEqual(mss.parse_cookies(""), [])

    def test_one_time_session_export_per_platform(self):
        name, state, encoded = mss.state_for("tiktok", "sessionid=abc; uid=42")
        self.assertEqual(name, "tiktok-storage-state")
        self.assertTrue(all(c["domain"] == ".tiktok.com" for c in state["cookies"]))
        import base64, json
        self.assertEqual(json.loads(base64.b64decode(encoded))["cookies"][0]["name"], "sessionid")
        with self.assertRaises(ValueError):
            mss.state_for("myspace", "a=b")
        with self.assertRaises(ValueError):
            mss.state_for("snapchat", "")

    def test_missing_session_exits_clean_without_secrets(self):
        old = dict(os.environ)
        os.environ.pop("SHIFT_AGENT_SECRET", None)
        os.environ.pop("FOROBETA_STORAGE_STATE_B64", None)
        try:
            self.assertEqual(fx.main([]), 0)
        finally:
            os.environ.clear()
            os.environ.update(old)


if __name__ == "__main__":
    unittest.main()
