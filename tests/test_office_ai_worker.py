import unittest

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



    def test_worker_processes_up_to_three_tasks_in_one_run(self):
        import os
        from unittest.mock import patch

        claims = []
        finished = []

        def fake_relay(action, payload):
            if action == "queue_ai_claim":
                claims.append(payload)
                index = len(claims)
                if index <= 3:
                    return {"tasks": [{
                        "id": "queue-" + str(index),
                        "task_ref": "task-" + str(index),
                        "agent_id": "content-creator",
                        "title": "مسودة " + str(index),
                        "description": "اكتب مسودة داخلية",
                        "attempts": 1,
                    }]}
                return {"tasks": []}
            if action == "queue_ai_finish":
                finished.append(payload)
                return {"ok": True}
            raise AssertionError("unexpected relay action: " + action)

        env = {
            "OFFICE_AI_OWNER_USER_ID": "owner-test",
            "OFFICE_AI_WORKER_SECRET": "worker-test",
            "OPENCODE_API_KEY": "zen-test",
            "GROQ_API_KEY": "",
            "OPENROUTER_API_KEY": "",
        }
        with patch.dict(os.environ, env, clear=True):
            with patch.object(worker, "_relay", side_effect=fake_relay), \
                 patch.object(worker, "load_agent_profiles", return_value={}), \
                 patch.object(worker, "generate_answer", return_value=("مسودة قابلة للمراجعة", "zen", "demo-free")):
                result = worker.run_worker()

        self.assertEqual(result, 0)
        self.assertEqual(len(claims), 3)  # the worker stops exactly at its three-task cap
        self.assertEqual(len(finished), 3)
        self.assertTrue(all(row["status"] == "done" for row in finished))
        self.assertTrue(all(row["result"]["taskStatus"] == "needs_review" for row in finished))

    def test_worker_stops_batch_after_transient_failure(self):
        import os
        from unittest.mock import patch

        claims = []
        finished = []

        def fake_relay(action, payload):
            if action == "queue_ai_claim":
                claims.append(payload)
                return {"tasks": [{
                    "id": "queue-retry",
                    "task_ref": "task-retry",
                    "agent_id": "content-creator",
                    "title": "مسودة مؤجلة",
                    "description": "اكتب مسودة داخلية",
                    "attempts": 1,
                }]}
            if action == "queue_ai_finish":
                finished.append(payload)
                return {"ok": True}
            raise AssertionError("unexpected relay action: " + action)

        env = {
            "OFFICE_AI_OWNER_USER_ID": "owner-test",
            "OFFICE_AI_WORKER_SECRET": "worker-test",
            "OPENCODE_API_KEY": "zen-test",
            "GROQ_API_KEY": "",
            "OPENROUTER_API_KEY": "",
        }
        with patch.dict(os.environ, env, clear=True):
            with patch.object(worker, "_relay", side_effect=fake_relay), \
                 patch.object(worker, "load_agent_profiles", return_value={}), \
                 patch.object(worker, "generate_answer", side_effect=TimeoutError("timed out")):
                result = worker.run_worker()

        self.assertEqual(result, 0)
        self.assertEqual(len(claims), 1)
        self.assertEqual(len(finished), 1)
        self.assertEqual(finished[0]["status"], "pending")

    def test_extracts_text_from_openai_compatible_content(self):
        self.assertEqual(worker._extract_text({"choices": [{"message": {"content": "تم"}}]}), "تم")
        self.assertEqual(worker._extract_text({"choices": [{"message": {"content": [
            {"type": "text", "text": "أول"}, {"type": "text", "text": "ثان"}
        ]}}]}), "أول\nثان")
        self.assertEqual(worker._extract_text({}), "")


if __name__ == "__main__":
    unittest.main()
