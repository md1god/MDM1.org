"""Publishes the daily promo video to the platforms whose owner session is
configured. Runs inside GitHub Actions after promo_video.py rendered the MP4.

Sessions are Playwright storage_state files, base64 in Actions secrets:
  TIKTOK_STORAGE_STATE_B64, INSTAGRAM_STORAGE_STATE_B64, THREADS_STORAGE_STATE_B64,
  YOUTUBE_STORAGE_STATE_B64, SNAPCHAT_STORAGE_STATE_B64
(see scripts/make_storage_state.py for the export format). A missing session is
skipped with a note, never an error: the owner enables one platform at a time.

Safety: one video per day per platform (data/video-publish-state.json), the
caption is the plan's real text, nothing is deleted, and --dry-run only prints
what would happen (that mode is what the tests cover).
"""
import argparse
import base64
import datetime as dt
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATE = ROOT / "data" / "video-publish-state.json"


def load_state(path=STATE):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save_state(state, path=STATE):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(state, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def platform_key(platform, day):
    return "%s:%s" % (platform, day)


def targets(platforms, sessions, state, day):
    """What would happen per platform: post | already | no-session."""
    out = []
    for p in platforms:
        if state.get(platform_key(p, day)) == "posted":
            out.append({"platform": p, "action": "already"})
        elif not sessions.get(p):
            out.append({"platform": p, "action": "no-session"})
        else:
            out.append({"platform": p, "action": "post"})
    return out


def sessions_from_env(env=None):
    env = env or os.environ
    return {p: bool(env.get(p.upper() + "_STORAGE_STATE_B64", "").strip()) for p in
            ("tiktok", "instagram", "threads", "youtube", "snapchat")}


def write_session(encoded, out_path):
    data = json.loads(base64.b64decode(encoded).decode("utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("cookies"), list):
        raise ValueError("session must be a Playwright storage_state object")
    Path(out_path).write_text(json.dumps(data), encoding="utf-8")
    return len(data["cookies"])


# One adapter per platform: open the create page, choose the file, fill the
# caption, submit. Selectors are the fragile part of browser automation and
# may need a one-time update with the owner's live session.
ADAPTERS = {
    "tiktok": {
        "url": "https://www.tiktok.com/tiktokstudio/upload?from=upload",
        "file": 'input[type="file"]',
        "caption": 'div[contenteditable="true"], textarea',
        "submit": 'button[type="submit"], button:has-text("Post"), button:has-text("نشر")',
    },
    "instagram": {
        "url": "https://www.instagram.com/",
        "file": 'input[type="file"]',
        "caption": 'div[aria-label*="caption"], div[aria-label*="شرح"]',
        "submit": 'div[role="button"]:has-text("Share"), button:has-text("مشاركة")',
    },
    "threads": {
        "url": "https://www.threads.com/",
        "file": 'input[type="file"]',
        "caption": 'div[contenteditable="true"]',
        "submit": 'div[role="button"]:has-text("Post"), button:has-text("نشر")',
    },
    "youtube": {
        "url": "https://studio.youtube.com/",
        "file": 'input[type="file"]',
        "caption": '#textbox',
        "submit": '#next-button, ytcp-button:has-text("Next")',
    },
    "snapchat": {
        "url": "https://www.snapchat.com/web",
        "file": 'input[type="file"]',
        "caption": 'textarea, div[contenteditable="true"]',
        "submit": 'button[type="submit"], button:has-text("Send"), button:has-text("إرسال")',
    },
}


def publish(plan, video, sessions, state, dry_run=False, headless=True):
    """Returns (results, state). In dry-run nothing is opened."""
    day = plan.get("date") or dt.date.today().isoformat()
    results = []
    if dry_run:
        return targets(plan.get("platforms") or list(ADAPTERS), sessions, state, day), state
    from playwright.sync_api import sync_playwright  # imported only for a real run
    tmp = ROOT / ".video-sessions"
    tmp.mkdir(exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=headless)
        for t in targets(plan.get("platforms") or list(ADAPTERS), sessions, state, day):
            p = t["platform"]
            if t["action"] != "post":
                results.append(t)
                continue
            session = tmp / (p + ".json")
            try:
                write_session(os.environ[p.upper() + "_STORAGE_STATE_B64"], session)
                ctx = browser.new_context(storage_state=str(session), viewport={"width": 1280, "height": 900})
                page = ctx.new_page()
                a = ADAPTERS[p]
                page.goto(a["url"], wait_until="load", timeout=60000)
                page.wait_for_timeout(3000)
                page.set_input_files(a["file"], video)
                page.wait_for_timeout(4000)
                cap = plan["captions"].get(p)
                text = cap if isinstance(cap, str) else (cap or {}).get("description", "")
                if text:
                    page.fill(a["caption"], text[:2200])
                for sel in a["submit"].split(","):
                    sel = sel.strip()
                    if sel and page.locator(sel).count():
                        page.locator(sel).first.click()
                        break
                page.wait_for_timeout(6000)
                state[platform_key(p, day)] = "posted"
                results.append({"platform": p, "action": "posted", "url": page.url[:200]})
                ctx.close()
            except Exception as e:  # one platform must never stop the others
                results.append({"platform": p, "action": "failed", "error": str(e)[:200]})
            finally:
                try:
                    session.unlink()
                except OSError:
                    pass
        browser.close()
    return results, state


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--plan", required=True, help="the JSON written by video_daily.py")
    ap.add_argument("--video", required=True, help="the MP4 rendered by promo_video.py")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--headful", action="store_true")
    args = ap.parse_args(argv)
    plan = json.loads(Path(args.plan).read_text(encoding="utf-8"))
    if not args.dry_run and not Path(args.video).exists():
        print("::error::video file not found: " + args.video)
        return 1
    state = load_state()
    results, state = publish(plan, args.video, sessions_from_env(), state,
                             dry_run=args.dry_run, headless=not args.headful)
    for r in results:
        print(r["platform"], "->", r["action"], r.get("url") or r.get("error") or "")
    if not args.dry_run:
        save_state(state)
    if any(r["action"] == "posted" for r in results) or args.dry_run:
        return 0
    print("::warning::no platform posted (missing sessions or failures); see the lines above.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
