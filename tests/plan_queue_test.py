import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import add_app  # noqa: E402
import plan_queue  # noqa: E402


class PlanQueueTest(unittest.TestCase):
    def test_commit_for_plan_reads_the_page_number_back(self):
        log = ("aaa111 App from Scout: 2026-12-19 plan #93\n"
               "aaa222 Other commit\n"
               "bbb333 App from Scout: 2026-12-19 plan #94")
        self.assertEqual(plan_queue.commit_for_plan(log, "93"), "aaa111")
        self.assertEqual(plan_queue.commit_for_plan(log, "94"), "bbb333")
        self.assertEqual(plan_queue.commit_for_plan(log, "95"), "")
        self.assertEqual(plan_queue.commit_for_plan("", "93"), "")

    def test_source_record_is_always_complete(self):
        r = add_app.source_record({}, "https://mdm1.org/pages/7.html", "none-original", "internal-plan", " from our plan #7")
        self.assertEqual(r["source_url"], "https://mdm1.org/pages/7.html")
        self.assertEqual(r["source_license"], "none-original")
        self.assertIn("mdm1.org/pages/7.html", r["originality_statement"])
        self.assertIn("none-original", r["originality_statement"])
        self.assertIn("from scratch", r["originality_statement"])
        kept = add_app.source_record({"originality_statement": "mine"}, "u", "l", "k", "")
        self.assertEqual(kept["originality_statement"], "mine")


if __name__ == "__main__":
    unittest.main()
