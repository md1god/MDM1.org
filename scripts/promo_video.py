#!/usr/bin/env python3
"""Generate ONE vertical promo video (1080x1920) for an app, fully free.

Pipeline (runs in GitHub Actions, see .github/workflows/promo-video.yml):
  1. screenshots of the real app page (Playwright, headless Chromium)
  2. Egyptian-Arabic narration (edge-tts, Microsoft's free endpoint)
  3. caption cards drawn with Pillow (the real title, no invented claims)
  4. ffmpeg joins image + voice per scene into one mp4

`--plan-only` prints the scene plan and captions as JSON using only the standard
library, so it works (and is tested) on a machine without ffmpeg, edge-tts or a browser.

DISABLED by owner decision 2026-12-17: no scheduled workflow, and media rendering
now requires the explicit env `ALLOW_PROMO_VIDEO=1`. `--plan-only` remains available
for text review. Uploading was never automated: the mp4 and captions are artifacts
the owner would post manually to TikTok / Instagram / Threads.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APPS = ROOT / "apps"
SITE = "https://mdm1.org"
W, H, FPS = 1080, 1920, 30
VOICE = "ar-EG-SalmaNeural"   # Egyptian Arabic; free edge-tts voice
SLUG = re.compile(r"^[a-z0-9]+(-[a-z0-9]+){0,5}$")


# ---------------------------------------------------------------- pure helpers
def app_file(slug, apps_dir=APPS):
    if not SLUG.fullmatch(str(slug or "")) or slug == "index":
        raise ValueError("bad slug: " + str(slug)[:40])
    p = Path(apps_dir) / (slug + ".html")
    if not p.exists():
        raise ValueError("no app page: " + str(p))
    return p


def strip_tags(s):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s or "")).strip()


def page_facts(html):
    """Title and description read from the real page, nothing invented."""
    t = re.search(r"<title>(.*?)</title>", html or "", re.S | re.I)
    d = re.search(r'<meta\s+name="description"\s+content="(.*?)"', html or "", re.S | re.I)
    title = strip_tags(t.group(1)) if t else ""
    title = re.sub(r"\s*[|·-]\s*MDM1\s*$", "", title).strip()
    return {"title": title, "description": strip_tags(d.group(1)) if d else ""}


def pick_latest(apps_json):
    """Newest app from data/apps.json (the factory appends at the end)."""
    try:
        data = json.loads(Path(apps_json).read_text(encoding="utf-8"))
        apps = data.get("apps") or []
        return apps[-1]["slug"] if apps else ""
    except Exception:  # noqa: BLE001
        return ""


def plan(facts, slug):
    """The four scenes: hook, what it does, privacy, call to action."""
    title = facts.get("title") or slug
    desc = (facts.get("description") or "").strip()
    short = desc[:90] if desc else "أداة مجانية تعمل في متصفحك"
    return [
        {"kind": "title", "caption": title,
         "narration": f"{title}. أداة مجانية من موقع mdm1"},
        {"kind": "shot", "caption": short,
         "narration": "واجهة بسيطة، والنتيجة تظهر أمامك مباشرة"},
        {"kind": "shot", "caption": "بدون تسجيل — وملفاتك لا تُرفع إلى أي خادم",
         "narration": "بدون تسجيل، وملفاتك تبقى على جهازك ولا ترفع إلى أي خادم"},
        {"kind": "cta", "caption": "mdm1.org/apps",
         "narration": "افتح mdm1 نقطة أورج، قسم التطبيقات، وابدأ الآن"},
    ]


def captions(facts, slug):
    """Ready-to-post captions; only facts from the page, the link added once."""
    title = facts.get("title") or slug
    desc = (facts.get("description") or "").strip()
    url = f"{SITE}/apps/{slug}.html"
    base = f"{title}\n\n{desc}\n\n{url}" if desc else f"{title}\n\n{url}"
    tags = "\n\n#MDM1 #أدوات #تطبيقات_ويب"
    return {
        "tiktok": (base + tags)[:2200],
        "instagram": (base + tags)[:2200],
        "threads": (base + "\n\n#MDM1")[:500],
    }


# ------------------------------------------------------------------ real media
def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode != 0:
        raise RuntimeError("command failed: %s\n%s" % (" ".join(map(str, cmd[:4])), (r.stderr or r.stdout)[-400:]))
    return r.stdout


def ffprobe_seconds(path):
    out = run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", str(path)])
    return float(json.loads(out)["format"]["duration"])


def screenshots(url, outdir, count=3):
    from playwright.sync_api import sync_playwright
    shots = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        pg = browser.new_page(viewport={"width": 720, "height": 1280}, device_scale_factor=1.5)
        pg.goto(url, wait_until="load", timeout=45000)
        pg.wait_for_timeout(1200)
        height = pg.evaluate("document.body.scrollHeight") or 1280
        for i in range(count):
            y = int(i * max(0, height - 1280) / max(1, count - 1))
            pg.evaluate("window.scrollTo(0, %d)" % y)
            pg.wait_for_timeout(600)
            f = Path(outdir) / ("shot%d.png" % i)
            pg.screenshot(path=str(f))
            shots.append(f)
        browser.close()
    return shots


def tts(text, path):
    import asyncio
    import edge_tts
    asyncio.run(edge_tts.Communicate(text, VOICE, rate="+8%").save(str(path)))


def font(size):
    candidates = [
        "/usr/share/fonts/truetype/noto/NotoNaskhArabic-Regular.ttf",
        "/usr/share/fonts/truetype/noto/NotoNaskhArabicUI-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "C:/Windows/Fonts/segoeui.ttf",
        "C:/Windows/Fonts/tahoma.ttf",
        "/System/Library/Fonts/Supplemental/Arial.ttf",
    ]
    from PIL import ImageFont
    for c in candidates:
        if Path(c).exists():
            return ImageFont.truetype(c, size)
    return ImageFont.load_default()


def shaped(text):
    """Arabic needs reshaping + bidi before Pillow draws it."""
    try:
        import arabic_reshaper
        from bidi.algorithm import get_display
        return get_display(arabic_reshaper.reshape(text))
    except Exception:  # noqa: BLE001 - no shaper installed: draw as is
        return text


def card(kind, caption, shot, out):
    from PIL import Image, ImageDraw
    BG, GOLD, LIGHT, MUTED = (7, 9, 15), (201, 168, 76), (232, 238, 252), (147, 160, 187)
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    for y in range(H):   # subtle vertical gradient
        d.line([(0, y), (W, y)], fill=(7 + y * 8 // H, 9 + y * 6 // H, 15 + y * 18 // H))
    d.rectangle([48, 48, W - 48, H - 48], outline=(37, 48, 74), width=2)
    d.text((W // 2, 130), shaped("MDM1"), font=font(70), fill=GOLD, anchor="mm")
    if kind == "title":
        d.text((W // 2, H // 2 - 160), shaped("تطبيق جديد"), font=font(54), fill=MUTED, anchor="mm")
        words, line, lines = shaped(caption).split(" "), "", []
        f = font(84)
        for w in words:
            trial = (line + " " + w).strip()
            if d.textlength(trial, font=f) > W - 220 and line:
                lines.append(line); line = w
            else:
                line = trial
        if line: lines.append(line)
        y = H // 2 - 40
        for l in lines[:4]:
            d.text((W // 2, y), l, font=f, fill=LIGHT, anchor="mm"); y += 110
        d.text((W // 2, H // 2 + 380), shaped("مجانًا · بدون تسجيل"), font=font(48), fill=GOLD, anchor="mm")
    elif kind == "shot" and shot:
        from PIL import Image as I
        im = I.open(shot).convert("RGB")
        maxw, maxh = W - 200, 980
        im.thumbnail((maxw, maxh))
        x, y = (W - im.width) // 2, 420
        d.rectangle([x - 6, y - 6, x + im.width + 6, y + im.height + 6], outline=GOLD, width=3)
        img.paste(im, (x, y))
        words, line, lines = shaped(caption).split(" "), "", []
        f = font(60)
        for w in words:
            trial = (line + " " + w).strip()
            if d.textlength(trial, font=f) > W - 200 and line:
                lines.append(line); line = w
            else:
                line = trial
        if line: lines.append(line)
        yy = y + im.height + 110
        for l in lines[:3]:
            d.text((W // 2, yy), l, font=f, fill=LIGHT, anchor="mm"); yy += 84
    else:
        d.text((W // 2, H // 2 - 140), shaped("جرّبه الآن"), font=font(96), fill=LIGHT, anchor="mm")
        d.text((W // 2, H // 2), shaped("mdm1.org/apps"), font=font(72), fill=GOLD, anchor="mm")
        d.text((W // 2, H // 2 + 140), shaped("مجانًا · بدون تسجيل"), font=font(52), fill=MUTED, anchor="mm")
    img.save(out)


def render(plan_scenes, shots, audio, outdir):
    clips = []
    for i, sc in enumerate(plan_scenes):
        img = Path(outdir) / ("scene%d.png" % i)
        card(sc["kind"], sc["caption"], shots[i] if sc["kind"] == "shot" and i < len(shots) else None, img)
        dur = ffprobe_seconds(audio[i]) if audio[i] else 3.0
        clip = Path(outdir) / ("clip%d.mp4" % i)
        run(["ffmpeg", "-y", "-loop", "1", "-i", str(img), "-i", str(audio[i]),
             "-t", "%.2f" % (dur + 0.45), "-r", str(FPS), "-c:v", "libx264", "-pix_fmt", "yuv420p",
             "-c:a", "aac", "-shortest", str(clip)])
        clips.append(clip)
    listing = Path(outdir) / "clips.txt"
    listing.write_text("".join("file '%s'\n" % c.as_posix() for c in clips), encoding="utf-8")
    final = Path(outdir) / "promo.mp4"
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(listing), "-c", "copy", str(final)])
    return final


def main(argv=None):
    ap = argparse.ArgumentParser(description="vertical promo video for one mdm1.org app")
    ap.add_argument("--slug", default="", help="app slug; empty picks the newest app")
    ap.add_argument("--apps-json", default=str(ROOT / "data" / "apps.json"))
    ap.add_argument("--outdir", default="")
    ap.add_argument("--plan-only", action="store_true", help="print the plan and captions as JSON (no media tools needed)")
    args = ap.parse_args(argv)

    slug = args.slug or pick_latest(args.apps_json)
    try:
        path = app_file(slug)
    except ValueError as e:
        print(str(e), file=sys.stderr)
        return 2
    facts = page_facts(path.read_text(encoding="utf-8", errors="replace"))
    scenes = plan(facts, slug)
    caps = captions(facts, slug)
    if args.plan_only:
        print(json.dumps({"slug": slug, "facts": facts, "scenes": scenes, "captions": caps}, ensure_ascii=False, indent=1))
        return 0

    # Owner decision 2026-12-17: the auto videos were poor quality. There is no
    # scheduled publishing and media generation needs an explicit human opt-in.
    if os.environ.get("ALLOW_PROMO_VIDEO") != "1":
        print("::error::promo video generation is disabled; owner approval required (ALLOW_PROMO_VIDEO=1)", file=sys.stderr)
        return 3

    out = Path(args.outdir or tempfile.mkdtemp(prefix="promo-"))
    out.mkdir(parents=True, exist_ok=True)
    url = f"{SITE}/apps/{slug}.html"
    try:
        shots = screenshots(url, out)
        audio = []
        for i, sc in enumerate(scenes):
            a = out / ("voice%d.mp3" % i)
            tts(sc["narration"], a)
            audio.append(a)
        final = render(scenes, shots, audio, out)
    except Exception as e:  # noqa: BLE001 - one clear failure line for Actions
        print("::error::promo video failed: " + str(e)[-300:])
        return 1
    (out / "captions.txt").write_text(
        "TikTok:\n" + caps["tiktok"] + "\n\nInstagram:\n" + caps["instagram"] + "\n\nThreads:\n" + caps["threads"] + "\n",
        encoding="utf-8")
    print("made", final)
    print("upload is manual: vidIQ has no public upload API")
    return 0


if __name__ == "__main__":
    sys.exit(main())
