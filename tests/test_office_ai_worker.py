import unittest
from unittest import mock

from scripts import office_ai_worker as worker


class OfficeAiWorkerTests(unittest.TestCase):
    def test_zen_only_selects_explicitly_zero_cost_models(self):
        models = {
            "data": [
                {"id": "zen-free-a", "type": "chat", "cost": {"input": 0, "output": 0}},
                {"id": "zen-paid", "type": "chat", "cost": {"input": 0.1, "output": 0.2}},
                {"id": "zen-b-free", "type": "chat"},
                {"id": "zen-image", "type": "image", "cost": {"input": 0, "output": 0}},
            ]
        }
        self.assertEqual(worker._select_models("zen", models), ["zen-free-a", "zen-b-free"])

    def test_groq_selects_only_current_free_plan_chat_models(self):
        models = {"data": [
            {"id": "openai/gpt-oss-120b"},
            {"id": "openai/gpt-oss-20b"},
            {"id": "qwen/qwen3.8-27b"},
            {"id": "llama-3.3-70b-versatile"},
            {"id": "openai/gpt-oss-safeguard-20b"},
            {"id": "whisper-large-v3"},
        ]}
        self.assertEqual(worker._select_models("groq", models), [
            "openai/gpt-oss-120b", "openai/gpt-oss-20b"
        ])

    def test_openrouter_requires_zero_price_and_text_output(self):
        models = {"data": [
            {"id": "free-text", "pricing": {"prompt": "0", "completion": "0"},
             "architecture": {"output_modalities": ["text"]}, "context_length": 32000},
            {"id": "paid-text", "pricing": {"prompt": "0.0001", "completion": "0"},
             "architecture": {"output_modalities": ["text"]}, "context_length": 128000},
            {"id": "free-image", "pricing": {"prompt": "0", "completion": "0"},
             "architecture": {"output_modalities": ["image"]}, "context_length": 64000},
        ]}
        self.assertEqual(worker._select_models("openrouter", models), ["free-text"])

    def test_prompt_is_text_only_and_does_not_claim_external_access(self):
        system, user = worker.build_prompt(
            {"agent_id": "accountant", "title": "تقرير", "description": "استخدم البيانات المتاحة فقط"},
            {"name": "المحاسبة", "role": "دور محاسبي", "skills": "تحليل مالي"},
        )
        self.assertIn("لا تنفذ", system)
        self.assertIn("ستنتظر مراجعة المدير", system)
        self.assertIn("دور محاسبي", system)
        self.assertIn("استخدم البيانات المتاحة فقط", user)

    def test_transient_errors_are_retried_but_auth_errors_are_not(self):
        self.assertTrue(worker._is_transient_failure("HTTP 429: rate limit"))
        self.assertTrue(worker._is_transient_failure("HTTP 503: unavailable"))
        self.assertTrue(worker._is_transient_failure("TimeoutError: timed out"))
        self.assertFalse(worker._is_transient_failure("HTTP 401: invalid API key"))
        self.assertFalse(worker._is_transient_failure("no eligible free/chat models"))

    def test_extracts_text_from_openai_compatible_content(self):
        self.assertEqual(worker._extract_text({"choices": [{"message": {"content": "تم"}}]}), "تم")
        self.assertEqual(worker._extract_text({"choices": [{"message": {"content": [
            {"type": "text", "text": "أول"}, {"type": "text", "text": "ثان"}
        ]}}]}), "أول\nثان")
        self.assertEqual(worker._extract_text({}), "")

    def test_claim_retries_transient_timeouts_but_not_auth_errors(self):
        calls = {"n": 0}

        def flaky(action, payload):
            calls["n"] += 1
            if calls["n"] < 3:
                raise RuntimeError("TimeoutError: The read operation timed out")
            return {"ok": True, "tasks": []}

        with mock.patch.object(worker, "_relay", side_effect=flaky), mock.patch.object(worker.time, "sleep"):
            self.assertEqual(worker._claim_with_retry("owner"), {"ok": True, "tasks": []})
        self.assertEqual(calls["n"], 3)

        with mock.patch.object(worker, "_relay", side_effect=RuntimeError("invalid worker secret")) as r, \
                mock.patch.object(worker.time, "sleep"):
            with self.assertRaises(RuntimeError):
                worker._claim_with_retry("owner")
        self.assertEqual(r.call_count, 1)


if __name__ == "__main__":
    unittest.main()
