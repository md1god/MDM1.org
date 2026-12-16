#!/usr/bin/env python3
"""Daily video plan for one mdm1.org app - the "proactive" half of the video line.

The Office agents (content-creator, marketing-lead) do not wait for ideas: this
planner picks the newest real app, reads its real page, and writes

  data/video-plan-<date>.json : scenes, narration, per-platform captions
  (optionally) the Arabic prompt an Office agent uses to refine the script

and .github/workflows/video-publisher.yml renders the MP4 (promo_video.py, free
tools) and hands it to scripts/video_publish.py for the platforms whose owner
session is configured. Nothing is invented: every caption comes from the page.

Usage:
  python3 scripts/video_daily.py --plan            # write today's plan file
  python3 scripts/video_daily.py --slug X --prompt # print the agent prompt
"""
import argparse
import datetime as dt
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import promo_video as PV  # noqa: E402

DATA = ROOT / "data"
PLATFORMS = ["tiktok", "instagram", "threads", "youtube", "snapchat"]


def plan_for(slug, apps_json=None):
    path = PV.app_file(slug)
    facts = PV.page_facts(path.read_text(encoding="utf-8", errors="replace"))
    scenes = PV.plan(facts, slug)
    caps = PV.captions(facts, slug)
    return {
        "date": dt.date.today().isoformat(),
        "slug": slug,
        "url": f"{PV.SITE}/apps/{slug}.html",
        "facts": facts,
        "scenes": scenes,
        "captions": caps,
        "platforms": PLATFORMS,
        "note": "المنصات تُنشر فقط إذا كانت جلسة المالك محفوظة كسر في GitHub Actions؛ غير ذلك تُتخطى بصمت معلن.",
    }


def agent_prompt(plan):
    """The prompt an Office agent (content-creator) uses to improve the script.
    It may only use what the page really says - no invented numbers or claims."""
    return (
        "أنت كاتب سكربت فيديو قصير (30 ثانية) لتطبيق حقيقي على mdm1.org.\n"
        "المنتج: " + plan["facts"].get("title", plan["slug"]) + "\n"
        "وصفه الحقيقي: " + (plan["facts"].get("description") or "-") + "\n"
        "الرابط: " + plan["url"] + "\n"
        "المشاهد الحالية:\n" + "\n".join("- %s: %s" % (s["kind"], s["narration"]) for s in plan["scenes"]) + "\n"
        "القواعد: مصرية بسيطة، جملة افتتاحية، 3 نقاط من الوصف فقط، دعوة للفعل، بلا أرقام أو ادعاءات "
        "غير موجودة في الوصف، وبلا إيموجي أكثر من اثنين. أعد JSON فقط: "
        '{"hook":"","scenes":[{"narration":""}],"cta":"","on_screen":[""]}'
    )


def main(argv=None):
    ap = argparse.ArgumentParser(description="daily video plan for one app")
    ap.add_argument("--slug", default="")
    ap.add_argument("--apps-json", default=str(DATA / "apps.json"))
    ap.add_argument("--plan", action="store_true", help="write data/video-plan-<date>.json")
    ap.add_argument("--prompt", action="store_true", help="print the agent prompt instead")
    args = ap.parse_args(argv)
    slug = args.slug or PV.pick_latest(args.apps_json)
    try:
        plan = plan_for(slug)
    except ValueError as e:
        print(str(e), file=sys.stderr)
        return 2
    if args.prompt:
        print(agent_prompt(plan))
        return 0
    if args.plan:
        out = DATA / ("video-plan-%s.json" % plan["date"])
        out.write_text(json.dumps(plan, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print("wrote", out)
        return 0
    print(json.dumps(plan, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
