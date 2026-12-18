#!/usr/bin/env python3
"""Daily promotion pack for mdm1.org products (runs in GitHub Actions, so it works while the phone is off).

1. Picks PROMO_COUNT (default 3) products per day from sitemap-apps.xml / sitemap-tools.xml
   (stable shuffled order, no repeat inside HISTORY_DAYS). Each item has slot 1..3.
2. Reads the product's real title/description/headings from the local HTML file (nothing is invented).
3. Asks the shared LLM client (scripts/llm.py: OpenCode CLI/Zen free models -> OpenRouter -> GitHub Models, with failover)
   for ready-to-post texts per platform + a custom-setup service offer + a short outreach message.
   If every model fails, a plain template built from the page itself is used, so a post still goes out.
4. Writes data/daily-promo.json (read by the Office app: one tap "publish" buttons) and sends the pack to Telegram:
   - TELEGRAM_CHAT_ID: the owner's chat (full pack, for X / TikTok / LinkedIn / Facebook / Instagram);
   - PROMO_TELEGRAM_CHANNEL (optional repository variable): the Telegram channel, gets the public Telegram post.
No secret is ever printed or written to the data file.
"""
import datetime as dt
import hashlib
import html
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "daily-promo.json"
SITE = "https://mdm1.org"
# The second official site: every promo post names both (owner request).
SITE2 = "https://md1usd.com"
HISTORY_DAYS = 120
KEEP = 90
PROMO_COUNT = max(1, int(os.environ.get("PROMO_COUNT") or 3))
SITEMAPS = ["sitemap-apps.xml", "sitemap-tools.xml"]


def today():
    return os.environ.get("PROMO_DATE") or dt.datetime.now(dt.timezone.utc).date().isoformat()


def sitemap_urls():
    out = []
    for name in SITEMAPS:
        f = ROOT / name
        if not f.exists():
            continue
        for u in re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", f.read_text(encoding="utf-8")):
            if u.startswith(SITE + "/") and u.endswith(".html") and u not in out:
                out.append(u)
    return out


def local_file(url):
    p = ROOT / url[len(SITE) + 1:]
    return p if p.is_file() else None


def page_facts(url):
    f = local_file(url)
    if not f:
        return None
    raw = f.read_text(encoding="utf-8", errors="replace")
    def first(rx):
        m = re.search(rx, raw, re.S | re.I)
        return html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", m.group(1))).strip()) if m else ""
    title = first(r"<title>(.*?)</title>").split("|")[0].strip()
    desc = ""
    m = re.search(r'<meta[^>]+name=["\']description["\'][^>]+content=["\']([^"\']*)', raw, re.I)
    if m:
        desc = html.unescape(m.group(1)).strip()
    heads = [html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", h)).strip()) for h in re.findall(r"<h[12][^>]*>(.*?)</h[12]>", raw, re.S | re.I)][:6]
    if not title or not desc:
        return None
    # Real product imagery for image-first platforms (Instagram/Pinterest):
    # the page's own og:image, falling back to the shared site card.
    image = ""
    m = re.search(r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']*)', raw, re.I)
    if m:
        image = html.unescape(m.group(1)).strip()
    if image.startswith("/"):
        image = SITE + image
    if not image.startswith("http"):
        image = SITE + "/images/og-card.jpg"
    return {"url": url, "title": title[:120], "description": desc[:400], "headings": [h for h in heads if h][:6], "image": image}


def order_key(url):
    return hashlib.sha256(("mdm1-promo|" + url).encode()).hexdigest()


WINNERS = ROOT / "data" / "promo-winners.json"


def winners():
    """Best measured posts, highest views first. Empty when nothing is recorded yet.
    Format: {"winners": [{"url": "...", "views": 1200, "platform": "tiktok", "date": "..."}]}
    Views are read from each platform's own analytics and written by hand or by a browsing shift."""
    try:
        data = json.loads(WINNERS.read_text(encoding="utf-8"))
        rows = [w for w in data.get("winners", []) if isinstance(w, dict) and str(w.get("url", "")).startswith(SITE)]
        return sorted(rows, key=lambda w: -int(w.get("views") or 0))
    except Exception:  # noqa: BLE001 - no file or bad file keeps the plain rotation
        return []


def winner_day(day):
    """Every third day of the month repeats the best winner (roughly every 3 days)."""
    m = re.search(r"(\d{1,2})$", str(day))
    return bool(m) and int(m.group(1)) % 3 == 0


def pick_product(history, day):
    # Repeat what worked: the top measured winner comes back before the rotation.
    best = winners()
    if best and winner_day(day):
        facts = page_facts(best[0]["url"])
        if facts:
            return facts
    used = {h.get("url") for h in history[-HISTORY_DAYS:]}
    for url in sorted(sitemap_urls(), key=order_key):
        if url in used:
            continue
        facts = page_facts(url)
        if facts:
            return facts
    # everything used recently: restart the rotation from the stable order
    for url in sorted(sitemap_urls(), key=order_key):
        facts = page_facts(url)
        if facts:
            return facts
    return None


PROMPT = """أنت مسوّق محترف لموقع mdm1.org. اكتب حزمة نشر يومية لمنتج حقيقي موجود في الموقع بالمعلومات الواردة أدناه فقط.

المنتج: {title}
الوصف: {description}
عناوين الصفحة: {headings}
الرابط: {url}

القواعد الصارمة:
- لا تخترع ميزات أو أرقاماً أو أسعاراً أو عملاء أو تقييمات أو مبيعات. استخدم ما في الوصف فقط.
- ممنوع الادعاءات غير المؤكدة: لا «الأفضل» ولا «الأول» ولا «مفتوح المصدر» ولا أي إحصائية أو نسبة، إلا إذا وردت حرفيًا في الوصف أعلاه. صِف ما يفعله المنتج فعلًا كما في الوصف.
- لا تضع الرابط داخل النصوص (يضاف تلقائياً).
- اللغة عربية بسيطة وجذابة، وبدون مبالغة أو وعود أرباح.
- منشور ريدت للبروفايل الشخصي فقط (u/mdm111000000): بلا استهداف لمجتمعات الآخرين وبلا إلحاح.
- نص X لا يزيد عن 230 حرفاً.
- أعد JSON فقط بهذا الشكل:
{{"x":"","linkedin":"","facebook":"","telegram":"","instagram":"","github":"","reddit":"","tiktok":{{"caption":"","hashtags":["",""],"script":"سكربت فيديو 20-30 ثانية: جملة افتتاحية، 3 نقاط، دعوة للفعل"}},"offer":"عرض خدمة: إعداد مخصص للمنتج باسم نشاط العميل + تركيب + تدريب + دعم، بدون ادعاء اشتراك SaaS","outreach":"رسالة تواصل قصيرة لصاحب نشاط محتمل"}}
"""

REQUIRED = ["x", "linkedin", "facebook", "telegram", "instagram", "github", "offer", "outreach"]
# Reddit is deliberately NOT in REQUIRED and never gets a promo link appended:
# the office posts on the personal profile u/mdm111000000 without a promo link.


def template_posts(facts):
    t, d = facts["title"], facts["description"]
    short = d[:200]
    return {
        "x": ("%s — %s" % (t, short))[:230],
        "linkedin": "%s\n\n%s\n\nجرّبه مجاناً على mdm1.org." % (t, d),
        "facebook": "%s\n\n%s" % (t, d),
        "telegram": "%s\n\n%s" % (t, d),
        "instagram": "%s\n\n%s\n\n#mdm1" % (t, short),
        "github": "%s\n\n%s\n\nجرّبه مجاناً على mdm1.org." % (t, d),
        "reddit": "%s\n\n%s" % (t, short),
        "tiktok": {"caption": "%s — %s" % (t, short[:120]), "hashtags": ["#mdm1", "#أدوات"], "script": "افتتاحية: هل تحتاج %s؟ ثم اعرض 3 مزايا من الصفحة ثم ادعُ المشاهد لزيارة الرابط." % t},
        "offer": "إعداد مخصص لـ«%s» باسم نشاطك وشعارك مع التركيب والتدريب والدعم." % t,
        "outreach": "مرحباً، لدينا أداة «%s» تعمل مباشرة في المتصفح. يمكنني إعدادها لنشاطك وتدريبك عليها. هل يناسبك عرض سريع؟" % t,
    }


def valid(p):
    if not isinstance(p, dict):
        return False
    for k in REQUIRED:
        if not isinstance(p.get(k), str) or len(p[k].strip()) < 10:
            return False
    tt = p.get("tiktok")
    return isinstance(tt, dict) and isinstance(tt.get("caption"), str) and len(tt["caption"].strip()) >= 5


CLAIM_RE = re.compile(r"(الأفضل|الأقوى|الأسرع|أول أداة|الأول من نوعه|مفتوح المصدر|open[- ]source|best[- ]in[- ]class|#1\b)|\d[\d.,]*\s*(?:%|٪)|(?:%|٪)\s*\d")


def scrub_claims(text):
    """Remove unconfirmed superlative/statistic phrases from generated copy.
    The prompt already forbids them; this is the deterministic backstop so a
    model slip can never reach a published post."""
    t = str(text or "")
    t = re.sub(r"\s*(?:الأفضل|الأقوى|الأسرع|أول أداة|الأول من نوعه) على الإطلاق", "", t)
    t = re.sub(r"\b(?:الأفضل|الأقوى|الأسرع|أول أداة|الأول من نوعه|مفتوح المصدر)\b", "", t)
    t = re.sub(r"\b(?:open[- ]source|best[- ]in[- ]class)\b", "", t, flags=re.I)
    t = re.sub(r"#1\b", "", t)
    t = re.sub(r"\d[\d.,]*\s*(?:%|٪)|(?:%|٪)\s*\d[\d.,]*", "", t)
    return re.sub(r"\s+", " ", t).strip()


def clean(p, facts):
    link = facts["url"]
    site = SITE + "/"
    out = {k: re.sub(r"\s+", " ", scrub_claims(p[k])).strip() if k in ("x",) else scrub_claims(p[k].strip()) for k in REQUIRED}
    tail = " " + link + " " + site + " " + SITE2
    out["x"] = (out["x"][:max(0, 240 - len(tail))].rstrip() + tail).strip()
    for k in ("linkedin", "facebook", "telegram", "instagram", "github"):
        out[k] = out[k].rstrip() + "\n\n" + link + "\n" + site + "\n" + SITE2
    # Profile-only Reddit text: no product link, no md1usd cross-post.
    out["reddit"] = scrub_claims(str(p.get("reddit") or template_posts(facts)["reddit"]).strip())
    tt = p["tiktok"]
    tags = [("#" + str(h).lstrip("#")).replace(" ", "") for h in (tt.get("hashtags") or []) if str(h).strip()][:8]
    out["tiktok"] = {"caption": scrub_claims(tt["caption"].strip()) + "\n" + site + "\n" + SITE2, "hashtags": tags, "script": scrub_claims(str(tt.get("script") or "").strip()), "link": link}
    return out


def generate(facts):
    try:
        sys.path.insert(0, str(ROOT / "scripts"))
        import llm  # noqa: E402
        prompt = PROMPT.format(title=facts["title"], description=facts["description"], headings=" | ".join(facts["headings"]) or "—", url=facts["url"])
        obj = llm.chat_json(prompt, max_tokens=2500, temperature=0.8)
        if valid(obj):
            return clean(obj, facts), "ai"
        print("::warning::model reply unusable, using the template")
    except Exception as e:  # noqa: BLE001 - never fail the day because of a model
        print("::warning::llm failed: %s" % type(e).__name__)
    return clean(template_posts(facts), facts), "template"


def telegram(chat, text):
    tok = os.environ.get("TELEGRAM_BOT_TOKEN")
    if not (tok and chat):
        return "skipped"
    try:
        body = json.dumps({"chat_id": chat, "text": text[:3900], "disable_web_page_preview": False}, ensure_ascii=False).encode("utf-8")
        urllib.request.urlopen(urllib.request.Request("https://api.telegram.org/bot%s/sendMessage" % tok, body, {"Content-Type": "application/json; charset=utf-8"}), timeout=30).read()
        return "sent"
    except Exception as e:  # noqa: BLE001
        print("telegram failed:", type(e).__name__)
        return "failed"


def pack_text(item):
    p = item["posts"]
    return ("📣 حزمة نشر اليوم — %s\n%s\n\n"
            "𝕏:\n%s\n\nلينكدإن:\n%s\n\nفيسبوك:\n%s\n\nإنستجرام:\n%s\n\nتيك توك (وصف):\n%s %s\n\nسكربت الفيديو:\n%s\n\nعرض خدمة:\n%s\n\nرسالة تواصل:\n%s\n\n🖼 صورة المنشور:\n%s") % (
        item["title"], item["url"], p["x"], p["linkedin"], p["facebook"], p["instagram"],
        p["tiktok"]["caption"], " ".join(p["tiktok"]["hashtags"]), p["tiktok"]["script"], item["offer"], item["outreach"],
        item.get("image") or (SITE + "/images/og-card.jpg"))


def slot_of(item):
    try:
        return max(1, int(item.get("slot") or 1))
    except (TypeError, ValueError):
        return 1


def main():
    day = today()
    data = {"updated": None, "items": []}
    if OUT.exists():
        try:
            data = json.loads(OUT.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            pass
    items = data.get("items") or []
    force = os.environ.get("FORCE") == "1"
    have = {slot_of(i) for i in items if i.get("date") == day}
    wanted = [s for s in range(1, PROMO_COUNT + 1) if force or s not in have]
    if not wanted:
        print("already generated for", day)
        return 0
    items = [i for i in items if not (i.get("date") == day and slot_of(i) in wanted)]
    history = list(items)
    for slot in wanted:
        facts = pick_product(history, day)
        if not facts:
            print("::error::no product page found")
            return 1
        posts, source = generate(facts)
        offer, outreach = posts.pop("offer"), posts.pop("outreach")
        item = {"date": day, "slot": slot, "url": facts["url"], "title": facts["title"], "description": facts["description"],
                "image": facts.get("image") or (SITE + "/images/og-card.jpg"),
                "posts": posts, "offer": offer, "outreach": outreach, "source": source, "telegram": {}}
        if os.environ.get("DRY_RUN") != "1":
            item["telegram"]["owner"] = telegram(os.environ.get("TELEGRAM_CHAT_ID"), pack_text(item))
            ch = os.environ.get("PROMO_TELEGRAM_CHANNEL", "").strip()
            item["telegram"]["channel"] = telegram(ch, posts["telegram"]) if ch else "not-configured"
        items.append(item)
        history.append(item)
        print("generated slot %d:" % slot, facts["title"], "| source:", source, "| telegram:", item["telegram"])
    items.sort(key=lambda i: (str(i.get("date") or ""), slot_of(i)))
    data = {"updated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "items": items[-KEEP:]}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
