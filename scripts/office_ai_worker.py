#!/usr/bin/env python3
"""Owner-scoped, text-only worker for the Office AI queue.

The worker does not execute tools or external side effects. Every generated
result is written back as needs_review so the CEO can inspect it in Office.
Provider order is OpenCode Zen -> Groq -> OpenRouter.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

DEFAULT_RELAY = "https://fksjltytevcmpjxzamhp.supabase.co/functions/v1/office-relay"
ZEN_BASE = os.environ.get("OPENCODE_BASE_URL", "https://opencode.ai/zen/v1").rstrip("/")
GROQ_BASE = os.environ.get("GROQ_BASE_URL", "https://api.groq.com/openai/v1").rstrip("/")
OPENROUTER_BASE = os.environ.get("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1").rstrip("/")
MAX_RESPONSE_CHARS = 12000
MODEL_CATALOGUE_CACHE: dict[str, list[str]] = {}


def _redact(value: Any, limit: int = 360) -> str:
    text = str(value or "")
    text = re.sub(r"\bsk-[A-Za-z0-9_-]{12,}", "[REDACTED_KEY]", text)
    text = re.sub(r"\bgsk_[A-Za-z0-9_-]{12,}", "[REDACTED_KEY]", text)
    text = re.sub(r"\bgh[pousr]_[A-Za-z0-9]{20,}", "[REDACTED_KEY]", text)
    text = re.sub(r"Bearer\s+[A-Za-z0-9._~-]{16,}", "Bearer [REDACTED]", text, flags=re.I)
    return text[:limit]


def _request_json(url: str, body: dict[str, Any] | None = None,
                  headers: dict[str, str] | None = None, timeout: int = 45) -> Any:
    request_headers = {"User-Agent": "mdm1-office-ai-worker/1.0", "Accept": "application/json"}
    request_headers.update(headers or {})
    payload = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
    if payload is not None:
        request_headers.setdefault("Content-Type", "application/json")
    request = urllib.request.Request(url, data=payload, headers=request_headers,
                                     method="GET" if payload is None else "POST")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read(2_000_000).decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        detail = _redact(exc.read(1200).decode("utf-8", "replace"), 220)
        raise RuntimeError(f"HTTP {exc.code}: {detail or 'provider request failed'}") from None
    except Exception as exc:
        raise RuntimeError(f"{type(exc).__name__}: {_redact(exc, 180)}") from None
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        raise RuntimeError("provider returned invalid JSON") from None


def _items(payload: Any) -> list[dict[str, Any]]:
    if isinstance(payload, list):
        rows = payload
    elif isinstance(payload, dict):
        rows = payload.get("data", [])
    else:
        rows = []
    return [row for row in rows if isinstance(row, dict) and row.get("id")]


def _price_numbers(value: Any) -> list[float]:
    if isinstance(value, bool) or value is None:
        return []
    if isinstance(value, (int, float)):
        return [float(value)]
    if isinstance(value, str):
        try:
            return [float(value.strip().replace("$", ""))]
        except ValueError:
            return []
    if isinstance(value, dict):
        return [number for item in value.values() for number in _price_numbers(item)]
    if isinstance(value, list):
        return [number for item in value for number in _price_numbers(item)]
    return []


def _catalogue_is_free(model: dict[str, Any], provider: str) -> bool:
    if not isinstance(model, dict) or not model.get("id"):
        return False
    price = model.get("cost") if provider == "zen" else model.get("pricing")
    if price is None and provider == "zen":
        price = model.get("pricing")
    numbers = _price_numbers(price)
    if numbers:
        return all(number == 0 for number in numbers)
    # Zen occasionally omits price metadata for its explicitly free models.
    return provider == "zen" and str(model.get("id", "")).endswith("-free")


def _select_models(provider: str, payload: Any, limit: int = 2) -> list[str]:
    models = _items(payload)
    selected: list[dict[str, Any]] = []
    if provider == "zen":
        selected = [m for m in models
                    if (not m.get("type") or m.get("type") == "chat")
                    and _catalogue_is_free(m, "zen")]
    elif provider == "groq":
        # /models does not expose a free/paid flag. Intersect the live catalogue
        # with the exact model IDs currently listed in Groq's Free Plan table;
        # never try Developer/Enterprise models from the catalogue.
        free_plan_ids = {
            "openai/gpt-oss-120b",
            "openai/gpt-oss-20b",
            "qwen/qwen3.8-27b",
        }
        selected = [m for m in models if str(m.get("id", "")) in free_plan_ids]
    elif provider == "openrouter":
        def text_output(model: dict[str, Any]) -> bool:
            architecture = model.get("architecture") or {}
            modalities = architecture.get("output_modalities")
            return not modalities or modalities == ["text"]
        selected = [m for m in models
                    if _catalogue_is_free(m, "openrouter")
                    and text_output(m)
                    and not re.search(r"guard|embed|moderation|batch", str(m.get("id", "")), re.I)]
        selected.sort(key=lambda model: int(model.get("context_length") or 0), reverse=True)
    return [str(model["id"]) for model in selected[:max(1, limit)]]


def _provider_catalogue(provider: str, key: str) -> list[str]:
    if provider in MODEL_CATALOGUE_CACHE:
        return MODEL_CATALOGUE_CACHE[provider]
    if provider == "zen":
        base, headers = ZEN_BASE, {"Authorization": "Bearer " + key}
    elif provider == "groq":
        base, headers = GROQ_BASE, {"Authorization": "Bearer " + key}
    else:
        base = OPENROUTER_BASE
        headers = {"Authorization": "Bearer " + key,
                   "HTTP-Referer": "https://mdm1.org", "X-Title": "MDM1 Office"}
    payload = _request_json(base + "/models", headers=headers, timeout=35)
    models = _select_models(provider, payload, limit=2)
    MODEL_CATALOGUE_CACHE[provider] = models
    return models


def _extract_text(payload: Any) -> str:
    try:
        content = payload["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError):
        return ""
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, list):
        return "\n".join(str(part.get("text", "")) for part in content
                         if isinstance(part, dict) and part.get("type") in ("text", "output_text")).strip()
    return ""


def load_agent_profiles() -> dict[str, dict[str, str]]:
    path = Path(__file__).resolve().parents[1] / "office" / "data.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        agents = data.get("agents", []) if isinstance(data, dict) else []
    except Exception:
        agents = []
    out: dict[str, dict[str, str]] = {}
    for agent in agents:
        if isinstance(agent, dict) and agent.get("id"):
            out[str(agent["id"])] = {
                "name": str(agent.get("name") or agent["id"])[:100],
                "role": str(agent.get("roleMd") or "")[:7000],
                "skills": str(agent.get("skillsMd") or "")[:5000],
            }
    return out


def build_prompt(task: dict[str, Any], agent: dict[str, str] | None = None) -> tuple[str, str]:
    agent = agent or {}
    system = (
        "أنت موظف مساعد داخل Office لشركة صغيرة. أنجز مخرجاً نصياً واحداً قابلاً للمراجعة "
        "بناءً على وصف المهمة والدور الوظيفي أدناه فقط. لا تدّعِ امتلاك بيانات CRM أو الدفاتر "
        "أو الملفات أو الحسابات ما لم تكن موجودة حرفياً في وصف المهمة. لا تخترع أرقاماً أو "
        "مصادر أو أسعاراً أو نتائج. اذكر ما ينقصك بوضوح. لا تستخدم أدوات ولا تنفذ أو تدّعِ "
        "إرسال رسائل أو نشر محتوى أو دفع أموال أو حذف بيانات أو تغيير إعدادات أو التواصل مع "
        "أطراف خارجية. أنشئ مسودة/تحليلاً داخلياً فقط؛ النتيجة ستنتظر مراجعة المدير."
    )
    role = "\n\nالدور الوظيفي:\n" + (agent.get("role") or "مساعد عام") + \
        "\n\nالمهارات:\n" + (agent.get("skills") or "تنظيم وتحليل وكتابة")
    user = (
        "اسم الموظف: " + str(agent.get("name") or task.get("agent_id") or "موظف Office") +
        "\nعنوان المهمة: " + str(task.get("title") or "")[:180] +
        "\nتفاصيل المهمة:\n" + str(task.get("description") or "")[:6000] +
        "\n\nقدّم المخرج المطلوب، ثم قسم «ما تم التحقق منه» وقسم «ما يحتاج بيانات أو موافقة». "
        "عند غياب الأدلة، اذكر ذلك بدلاً من ملء الفراغ بالتخمين."
    )
    return system + role, user


def _chat(provider: str, model: str, key: str, system: str, user: str) -> str:
    if provider == "zen":
        base = ZEN_BASE
        headers = {"Authorization": "Bearer " + key}
    elif provider == "groq":
        base = GROQ_BASE
        headers = {"Authorization": "Bearer " + key}
    else:
        base = OPENROUTER_BASE
        headers = {"Authorization": "Bearer " + key,
                   "HTTP-Referer": "https://mdm1.org", "X-Title": "MDM1 Office"}
    payload = _request_json(
        base + "/chat/completions",
        {"model": model, "temperature": 0.25, "max_tokens": 1800,
         "messages": [{"role": "system", "content": system},
                      {"role": "user", "content": user}]},
        headers=headers, timeout=65
    )
    text = _extract_text(payload)
    if not text:
        raise RuntimeError("model returned an empty answer")
    return text[:MAX_RESPONSE_CHARS]


def generate_answer(task: dict[str, Any], agent: dict[str, str] | None = None) -> tuple[str, str, str]:
    system, user = build_prompt(task, agent)
    providers = [
        ("zen", os.environ.get("OPENCODE_API_KEY", "").strip()),
        ("groq", os.environ.get("GROQ_API_KEY", "").strip()),
        ("openrouter", os.environ.get("OPENROUTER_API_KEY", "").strip()),
    ]
    errors: list[str] = []
    for provider, key in providers:
        if not key:
            continue
        try:
            models = _provider_catalogue(provider, key)
        except Exception as exc:
            errors.append(provider + " catalogue: " + _redact(exc, 180))
            continue
        if not models:
            errors.append(provider + ": no eligible free/chat models")
            continue
        for model in models:
            try:
                answer = _chat(provider, model, key, system, user)
                return answer, provider, model
            except Exception as exc:
                errors.append(provider + "/" + model + ": " + _redact(exc, 180))
    raise RuntimeError("لم ينجح أي مزود متاح بالترتيب Zen ثم Groq ثم OpenRouter. " +
                       (" | ".join(errors[-6:]) or "لم تُضبط مفاتيح مزودات النماذج."))


def _relay(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    url = os.environ.get("OFFICE_RELAY_URL", DEFAULT_RELAY).strip()
    secret = os.environ.get("OFFICE_AI_WORKER_SECRET", "").strip()
    body = {"action": action, **payload}
    response = _request_json(url, body=body, headers={
        "x-office-ai-worker-secret": secret,
        "Content-Type": "application/json",
    }, timeout=45)
    if not isinstance(response, dict) or response.get("ok") is not True:
        message = response.get("error", "relay rejected request") if isinstance(response, dict) else "invalid relay response"
        raise RuntimeError(_redact(message, 240))
    return response


def _is_transient_failure(error: Any) -> bool:
    message = str(error or "")
    return bool(re.search(
        r"HTTP (?:429|5\d\d)|TimeoutError|timed out|URLError|Temporary failure|"
        r"ConnectionReset|RemoteDisconnected|connection refused|network is unreachable",
        message, re.I
    ))


MAX_TASKS_PER_RUN = 3


def run_worker(max_tasks: int = MAX_TASKS_PER_RUN) -> int:
    """Process a small batch of reviewable drafts per scheduled run.

    A transient failure is returned to pending and ends this run immediately,
    so the same task is not reclaimed repeatedly before its next scheduled retry.
    """
    owner_id = os.environ.get("OFFICE_AI_OWNER_USER_ID", "").strip()
    secret = os.environ.get("OFFICE_AI_WORKER_SECRET", "").strip()
    if not owner_id or not secret:
        print("::error::OFFICE_AI_OWNER_USER_ID and OFFICE_AI_WORKER_SECRET are required.")
        return 2
    if not any(os.environ.get(key, "").strip() for key in
               ("OPENCODE_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY")):
        print("::notice::No provider key is configured; no tasks were claimed.")
        return 0

    try:
        batch_limit = max(1, min(5, int(max_tasks)))
    except (TypeError, ValueError):
        batch_limit = MAX_TASKS_PER_RUN

    profiles = load_agent_profiles()
    claimed_count = 0
    completed_count = 0
    failed_count = 0

    while claimed_count < batch_limit:
        claim = _relay("queue_ai_claim", {"ownerId": owner_id, "limit": 1})
        tasks = claim.get("tasks") or []
        if not tasks:
            if claimed_count == 0:
                print("::notice::Office AI queue is empty.")
            break

        task = tasks[0]
        task_id = str(task.get("id") or "")
        task_ref = str(task.get("task_ref") or "")
        if not task_id or not task_ref:
            print("::error::Claimed task is missing its queue ID or task reference.")
            return 1
        claimed_count += 1

        try:
            answer, provider, model = generate_answer(
                task, profiles.get(str(task.get("agent_id") or ""), {})
            )
            finish_status = "done"
            result = {
                "taskStatus": "needs_review",
                "text": answer,
                "provider": provider,
                "model": model,
                "completedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                "note": "Text-only cloud draft; no external tool or side effect was executed.",
            }
        except Exception as exc:
            attempts = int(task.get("attempts") or 1)
            retry = attempts < 3 and _is_transient_failure(exc)
            finish_status = "pending" if retry else "failed"
            result = {
                "taskStatus": "failed",
                "error": _redact(exc, 850),
                "completedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                "note": ("Transient provider/network failure; task returned to pending for a bounded retry."
                         if retry else "No provider returned a usable answer; no success was recorded."),
            }

        _relay("queue_ai_finish", {
            "id": task_id,
            "ownerId": owner_id,
            "status": finish_status,
            "result": result,
        })

        if finish_status == "done":
            completed_count += 1
            print("::notice::Office task " + task_ref + " finished with queue status done via " +
                  result.get("provider", "") + "/" + result.get("model", ""))
        else:
            failed_count += 1
            print("::warning::Office task " + task_ref + " returned to " + finish_status +
                  ": " + str(result.get("error", "provider failure"))[:220])
            if finish_status == "pending":
                # Let the next scheduled workflow attempt perform the bounded retry.
                break

    print("::notice::Office AI batch summary: claimed=" + str(claimed_count) +
          ", drafts_ready_for_review=" + str(completed_count) +
          ", failed=" + str(failed_count) +
          ", per_run_limit=" + str(batch_limit))
    return 0

if __name__ == "__main__":
    sys.exit(run_worker())
