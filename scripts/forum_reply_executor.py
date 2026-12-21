#!/usr/bin/env python3
"""Browser executor for queued forum replies (ForoBeta today).

Runs in GitHub Actions (see .github/workflows/forum-executor.yml) because
Hugging Face no longer allows NEW compute Spaces on the free plan, and
Cloudflare Browser Run requires the paid Workers plan. GitHub-hosted
runners for this public repository are free.

Safety contract (mirrors shift-agent policy):
  - Requires OWNER_APPROVED=1 (except a dry-run) before any network posting.
  - Pulls ONLY items shift-agent queued after the owner's explicit approval
    (<=5/day, never twice in one thread, server-side enforced again here).
  - Re-checks on the page that our username has not already replied.
  - Posts exactly the queued text, then reports reply_done with the URL.
  - Without FOROBETA_STORAGE_STATE_B64 it exits 0 with a clear warning
    (session not configured) instead of failing loudly every 4 hours.
Secrets come from GitHub Actions secrets only; nothing is printed except
thread URLs and outcomes.
"""
import argparse
import base64
import json
import os
import sys
import urllib.request

AGENT_URL = os.environ.get("SHIFT_AGENT_URL", "https://shift-agent.dido599999.workers.dev")
MAX_PER_RUN = 5


def agent_call(action, **kw):
    body = {"action": action, **kw}
    req = urllib.request.Request(
        AGENT_URL + "/agent/run",
        data=json.dumps(body).encode("utf-8"),
        headers={
            "content-type": "application/json; charset=utf-8",
            "x-shift-secret": os.environ.get("SHIFT_AGENT_SECRET", ""),
            "user-agent": "MDM1ForumExecutor/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


def write_storage_state(encoded, path):
    """GH secret (base64 storage_state.json) -> local file for Playwright."""
    raw = base64.b64decode(encoded)
    data = json.loads(raw.decode("utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("cookies"), list):
        raise ValueError("storage state must be a Playwright storage_state.json object")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f)
    return len(data["cookies"])


def already_replied(page, username):
    """True when the thread already shows a post by our own username."""
    if not username:
        return False
    try:
        return bool(page.evaluate(
            """(name) => {
              const posts = document.querySelectorAll('.message, .post, article');
              for (const p of posts) {
                const author = p.querySelector('.message-name, .username, .post-author, a[href*="/members/"]');
                if (author && author.textContent.trim() === name) return true;
              }
              return false;
            }""",
            username,
        ))
    except Exception:
        return False


def post_one(page, item, username):
    """Open the thread, guard against duplicates, fill Froala, click Responder."""
    page.goto(item["lead_url"], wait_until="load", timeout=60000)
    page.wait_for_timeout(2500)
    if already_replied(page, username):
        return {"status": "skipped", "detail": "username already present in thread"}
    editor = page.locator(".fr-element").first
    editor.click(timeout=15000)
    editor.press_sequentially(item["text"], timeout=30000)
    page.wait_for_timeout(800)
    btn = page.locator("button.button--primary", has_text="Responder").first
    btn.click(timeout=15000)
    page.wait_for_timeout(6000)
    url = page.url
    found = page.locator(".fr-element").count() == 0 or "post-" in url or "latest" in url
    return {"status": "posted" if found else "failed", "url": url, "detail": "final url after submit"}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=MAX_PER_RUN)
    ap.add_argument("--dry-run", action="store_true", help="pull the queue and print the plan, post nothing")
    args = ap.parse_args(argv)

    owner_approved = os.environ.get("OWNER_APPROVED", "") == "1"
    if not owner_approved and not args.dry_run:
        print("::notice::Owner approval is required. No forum replies were sent.")
        return 0

    secret = os.environ.get("SHIFT_AGENT_SECRET", "")
    if not secret:
        print("::warning::SHIFT_AGENT_SECRET not set; executor idle.")
        return 0
    encoded = os.environ.get("FOROBETA_STORAGE_STATE_B64", "").strip()
    if not encoded and not args.dry_run:
        print("::warning::FOROBETA_STORAGE_STATE_B64 not set; forum session not configured, nothing posted.")
        print("Export the MDM1 session once (see scripts/make_storage_state.py) and store it as that secret.")
        return 0

    queue = agent_call("queue", limit=args.limit)
    items = queue.get("items") or []
    print("queued replies:", len(items))
    if args.dry_run:
        for it in items:
            print("PLAN", it.get("id"), it.get("lead_url"))
        return 0
    if not items:
        return 0

    state_path = os.path.join(os.environ.get("RUNNER_TEMP", "."), "forobeta-storage.json")
    cookies = write_storage_state(encoded, state_path)
    print("session cookies loaded:", cookies)

    from playwright.sync_api import sync_playwright

    username = os.environ.get("FOROBETA_USERNAME", "MDM1")
    posted = failed = 0
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(storage_state=state_path)
        page = context.new_page()
        for item in items:
            try:
                res = post_one(page, item, username)
            except Exception as e:  # noqa: BLE001 - one bad thread must not stop the rest
                res = {"status": "failed", "detail": str(e)[:200]}
            if res["status"] == "posted":
                posted += 1
                agent_call("reply_done", id=item["id"], status="posted", url=res.get("url", ""), detail="")
                print("posted:", item["id"], res.get("url", "")[:90])
            elif res["status"] == "skipped":
                agent_call("reply_done", id=item["id"], status="failed", url="", detail=res.get("detail", "skipped"))
                print("skipped:", item["id"], res.get("detail", ""))
            else:
                failed += 1
                agent_call("reply_done", id=item["id"], status="failed", url="", detail=res.get("detail", "post failed")[:200])
                print("FAILED:", item["id"], str(res.get("detail", ""))[:120])
        context.close()
        browser.close()
    print("done. posted=%d failed=%d" % (posted, failed))
    return 0


if __name__ == "__main__":
    sys.exit(main())
