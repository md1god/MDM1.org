#!/usr/bin/env python3
"""Daily: trending idea -> ORIGINAL static tool page on mdm1.org (stdlib only).
Only ADDS files (tools/, data/tools.json, sitemap-tools.xml) + injects list entries; never edits old pages.
Kill switch: set "enabled": false in data/tools.json."""
import datetime as dt, html, json, os, re, subprocess, sys, tempfile, urllib.error, urllib.parse, urllib.request

SITE, KEY, DATA = "https://mdm1.org", "14aaa353c0894bc3f8a8e7855831190e", "data/tools.json"
MODELS = ["openai/gpt-4o", "openai/gpt-4o-mini"]
TODAY = dt.datetime.now(dt.timezone.utc)
D = TODAY.strftime("%Y-%m-%d")
E = html.escape

CSS = """.tool label{display:block;margin:.9rem 0 .25rem;color:var(--gold)}
.tool input,.tool select,.tool textarea{width:100%;padding:.7rem;border-radius:8px;border:1px solid var(--gold-dim);background:rgba(0,0,0,.55);color:var(--light);font:inherit}
.tool button{margin-top:1rem;width:100%;padding:.85rem;border:0;border-radius:50px;background:linear-gradient(135deg,#c9a84c,#8b6914);color:#000;font:inherit;font-weight:700;cursor:pointer}
.tool .out{margin-top:1rem;padding:1rem;border:1px solid var(--gold-dim);border-radius:10px;background:rgba(201,168,76,.05)}
.tool .big{font-size:1.8rem;color:var(--gold-bright);font-weight:700}
.tool .faq h3{color:var(--gold-bright);font-size:1.05rem;margin-top:1.2rem}.tool .src{margin-top:2rem;font-size:.85rem;opacity:.7}"""

def shell(title, desc, canon, h1, label, main, script="", ld=None, foot="", extra_css="", back=("https://mdm1.org/tools/", "كل الأدوات")):
    ldj = f'<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>' if ld else ""
    return f'''<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{E(title)} | MDM1</title>
<meta name="description" content="{E(desc)}">
<link rel="canonical" href="{canon}">
<meta property="og:title" content="{E(title)}">
<meta property="og:description" content="{E(desc)}">
<meta property="og:type" content="website">
<meta property="og:url" content="{canon}">
<link rel="stylesheet" href="../css/global.css">
<link rel="stylesheet" href="/css/contact-bar.css">
<link rel="stylesheet" href="../css/pages.css">
<style>{CSS}{extra_css}</style>
{ldj}
</head>
<body>
<div id="particles"></div>
<nav class="navbar">
  <a href="https://mdm1.org/index.html" class="nav-logo">👁️ MDM1</a>
  <a href="{back[0]}" class="nav-back">{back[1]}</a>
</nav>
<header class="page-hero reveal">
  <div class="page-label">{label}</div>
  <h1 class="page-title">{E(h1)}</h1>
  <p class="page-sub">{E(desc)}</p>
</header>
<main class="page-content">
{main}
</main>
<footer class="page-footer">✦ MDM1{foot} ✦</footer>
<nav class="mdm1-contact-bar" data-mdm1-contact-bar aria-label="تواصل معنا"><span class="mdm1-contact-title">تواصل معنا:</span> <a href="mailto:info@mdm1.org" target="_blank" rel="noopener noreferrer" aria-label="بريدنا على MDM1">✉️ info@mdm1.org</a> <a href="mailto:info@md1usd.com" target="_blank" rel="noopener noreferrer" aria-label="بريدنا على MD1USD">✉️ info@md1usd.com</a> <a href="https://x.com/MDm111000000" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على إكس">𝕏 إكس</a> <a href="https://www.facebook.com/profile.php?id=61591437517455" target="_blank" rel="noopener noreferrer" aria-label="صفحتنا على فيسبوك">📘 فيسبوك</a> <a href="https://www.instagram.com/dido5999999/" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على إنستجرام">📸 إنستجرام</a> <a href="https://www.threads.com/@dido5999999" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على ثريدز">🧵 ثريدز</a> <a href="https://t.me/Mdm111000000" target="_blank" rel="noopener noreferrer" aria-label="قناتنا على تيليجرام">✈️ تيليجرام</a> <a href="https://youtube.com/@md-m1" target="_blank" rel="noopener noreferrer" aria-label="قناتنا على يوتيوب">▶️ يوتيوب</a> <a href="https://www.tiktok.com/@md1usd" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على تيك توك">🎵 تيك توك</a> <a href="https://discord.gg/ZmGBApH48" target="_blank" rel="noopener noreferrer" aria-label="مجتمعنا على ديسكورد">💬 ديسكورد</a> <a href="https://www.pinterest.com/dido599999/" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على بنترست">📌 بنترست</a> <a href="https://www.reddit.com/user/mdm111000000/" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على ريديت">👽 ريديت</a> <a href="https://github.com/md1god/MDM1.org" target="_blank" rel="noopener noreferrer" aria-label="مستودعنا على جيت هب">🐙 جيت هب</a></nav>
<script src="../js/global.js"></script>
{script}
</body>
</html>
'''

def tool_page(t):
    faq = "".join(f"<h3>{E(x['q'])}</h3><p>{E(x['a'])}</p>" for x in t["faq"])
    src = (f'<p class="src">فكرة الأداة مستوحاة من اتجاه رائج: <a href="{E(t["source_url"])}" rel="nofollow noopener" target="_blank">{E(t["source"])}</a> — الكود والتصميم مكتوبان من الصفر.</p>'
           if t.get("source") else "")
    main = f'<div class="tool"><div class="card">{t["body_html"]}</div><div class="divider"></div><section class="faq"><h2 style="color:var(--gold-bright)">أسئلة شائعة</h2>{faq}</section>{src}<p style="margin-top:1.5rem"><a href="./" class="glow-gold">← كل الأدوات</a> · <a href="/pages/index.html" class="glow-gold">كل الصفحات</a></p></div>'
    canon = f"{SITE}/tools/{t['slug']}.html"
    ld = {"@context": "https://schema.org", "@graph": [
        {"@type": "WebApplication", "name": t["h1"], "url": canon, "applicationCategory": "UtilitiesApplication", "operatingSystem": "Any", "inLanguage": "ar", "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"}},
        {"@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": x["q"], "acceptedAnswer": {"@type": "Answer", "text": x["a"]}} for x in t["faq"]]}]}
    return shell(t["title"], t["description"], canon, t["h1"], "MDM1 · أدوات مجانية", main, f"<script>\n{t['script_js']}\n</script>", ld, f" · {t['date']}")

try:
    import descriptor_filter as _df   # keeps pages language-neutral (see scripts/descriptor_filter.py)
except Exception:
    _df = None
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import llm as LLM

def wr(path, s):
    if _df and isinstance(s, str) and path.endswith((".html", ".json", ".xml", ".md", ".txt")): s = _df.clean(s)
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    if os.path.exists(path) and open(path, encoding="utf-8").read() == s: return False
    open(path, "w", encoding="utf-8").write(s); return True

def load():
    d = json.load(open(DATA, encoding="utf-8")) if os.path.exists(DATA) else {}
    d.setdefault("enabled", True); d.setdefault("tools", []); d.setdefault("seen", [])
    return d

def write_tools_index(d):
    cards = "".join(f'<div class="card"><span class="card-icon">🧰</span><div class="card-title"><a href="{t["slug"]}.html" class="glow-gold">{E(t["h1"] if "h1" in t else t["title"])}</a></div><div class="card-text">{E(t["description"])}</div></div>' for t in __import__("app_meta").ordered(d["tools"], "tools"))
    wr("tools/index.html", shell("أدوات مجانية مفيدة", "أدوات مجانية تعمل في متصفحك بدون تسجيل.", f"{SITE}/tools/", "أدوات مجانية", "MDM1 · الأدوات", f'<div class="card-grid">{cards}</div>', foot=f" · {len(d['tools'])} أداة"))


def publish_files(d):
    write_tools_index(d)
    urls = [("/tools/", D)] + [(f"/tools/{t['slug']}.html", t["date"]) for t in d["tools"]]
    wr("sitemap-tools.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "".join(f"  <url><loc>{SITE}{u}</loc><lastmod>{m}</lastmod></url>\n" for u, m in urls) + "</urlset>\n")
    wr(f"{KEY}.txt", KEY)
    # list entries: pages/index.html (inject, idempotent) + pages-registry.json (so a future generator run keeps them)
    p = "pages/index.html"; s = open(p, encoding="utf-8").read()
    for t in d["tools"]:
        if f'data-tool="{t["slug"]}"' in s: continue
        li = f'      <li class="tl-item" data-tool="{t["slug"]}">\n        <div class="tl-date">أداة</div>\n        <div class="tl-title"><a href="../tools/{t["slug"]}.html" class="glow-gold">{E(t.get("h1") or t["title"])}</a></div>\n        <div class="tl-text">{t["date"]}</div>\n      </li>\n'
        s = s.replace('<ul class="timeline reveal">\n', '<ul class="timeline reveal">\n' + li, 1)
    wr(p, s)
    # Registry tool entries are list markers for pages/index.html, not numbered pages.
    # Keep their titles in sync with the real tool names and never store a page number.
    reg = json.load(open("pages-registry.json", encoding="utf-8"))
    by_slug = {t["slug"]: (t.get("h1") or t["title"]) for t in d["tools"]}
    for r in reg:
        if r.get("kind") != "tool":
            continue
        slug = str(r.get("slug", "")).replace("../tools/", "").replace(".html", "")
        if slug in by_slug:
            r["title"] = by_slug[slug]
        r.pop("number", None)
    for t in d["tools"]:
        if not any(r.get("slug") == f"../tools/{t['slug']}" for r in reg):
            reg.append({"slug": f"../tools/{t['slug']}", "title": t.get("h1") or t["title"], "date": t["date"] + "T07:00:00.000Z", "kind": "tool"})
    wr("pages-registry.json", json.dumps(reg, ensure_ascii=False, indent=2))

def get(url, token=None):
    r = urllib.request.Request(url, headers={"User-Agent": "mdm1-trend", **({"Authorization": f"Bearer {token}"} if token else {})})
    return json.load(urllib.request.urlopen(r, timeout=60))

def candidates(seen):
    tok, out = os.environ.get("GITHUB_TOKEN"), []
    try:
        q = f"stars:>150 pushed:>{(TODAY - dt.timedelta(days=45)):%Y-%m-%d} created:>{(TODAY - dt.timedelta(days=400)):%Y-%m-%d}"
        for r in get("https://api.github.com/search/repositories?" + urllib.parse.urlencode({"q": q, "sort": "stars", "per_page": 30}), tok)["items"]:
            if not r["archived"] and r["description"]: out.append({"id": "gh:" + r["full_name"], "name": r["full_name"], "desc": r["description"], "url": r["html_url"]})
    except Exception as e: print("::warning::github search failed:", e)
    try:
        ts = int((TODAY - dt.timedelta(days=30)).timestamp())
        for h in get(f"https://hn.algolia.com/api/v1/search?tags=show_hn&numericFilters=points>120,created_at_i>{ts}&hitsPerPage=20")["hits"]:
            out.append({"id": "hn:" + h["objectID"], "name": h["title"], "desc": h["title"], "url": "https://news.ycombinator.com/item?id=" + h["objectID"]})
    except Exception as e: print("::warning::hn fetch failed:", e)
    return [c for c in out if c["id"] not in seen][:14]

EVERGREEN = [
 ("hijri-gregorian-converter", "محول التاريخ الهجري والميلادي بدقة (يوم/شهر/سنة في الاتجاهين) باستخدام Intl.DateTimeFormat مع التقويم islamic-umalqura"),
 ("inheritance-calculator", "حاسبة المواريث الشرعية المبسطة: زوج/زوجة، أب، أم، أبناء، بنات، مع شرح كل نصيب وتنبيه بمراجعة جهة الفتوى"),
 ("bmi-calculator", "حاسبة مؤشر كتلة الجسم والوزن المثالي والسعرات اليومية التقريبية"),
 ("end-of-service-calculator", "حاسبة مكافأة نهاية الخدمة حسب سنوات العمل والراتب الأخير (نظام عمل عام مبسّط مع تنبيه)"),
 ("loan-installment-calculator", "حاسبة القسط الشهري للقرض والفائدة الإجمالية وجدول السداد"),
 ("age-calculator", "حاسبة العمر بالسنوات والشهور والأيام والتاريخ الهجري المقابل واليوم القادم لعيد الميلاد"),
 ("discount-calculator", "حاسبة الخصم والضريبة وسعر البيع بعد الخصم ونسبة التوفير"),
 ("percentage-calculator", "حاسبة النسبة المئوية بكل صورها: كم يساوي ٪ من رقم، نسبة التغيير، الرقم الأصلي"),
 ("pregnancy-due-date-calculator", "حاسبة موعد الولادة المتوقع وعمر الحمل بالأسابيع من أول يوم لآخر دورة"),
 ("prayer-fasting-days-planner", "حاسبة قضاء الصيام والصلوات الفائتة وخطة سداد يومية"),
 ("arabic-text-counter", "عداد كلمات وحروف النص ووقت القراءة وإزالة التشكيل والمسافات الزائدة"),
 ("currency-profit-margin-calculator", "حاسبة هامش الربح وسعر البيع والتكلفة للتجار والمتاجر الإلكترونية"),
 ("gold-price-calculator", "حاسبة قيمة الذهب حسب الوزن والعيار (24/22/21/18) وسعر الجرام يدخله المستخدم مع المصنعية"),
 ("date-difference-calculator", "حاسبة الفرق بين تاريخين بالأيام والأسابيع والشهور وأيام العمل"),
 ("random-name-and-password-generator", "مولّد كلمات مرور قوية وأرقام سرية عشوائية مع مقياس القوة، كله داخل المتصفح"),
 ("qr-text-plan-split-bill", "حاسبة تقسيم الفاتورة بين الأصدقاء مع البقشيش والضريبة"),
 ("fuel-cost-calculator", "حاسبة تكلفة الرحلة والبنزين حسب المسافة واستهلاك السيارة وسعر اللتر"),
 ("unit-converter-arabic", "محول وحدات: الطول والوزن والحرارة والمساحة والحجم بواجهة بسيطة"),
 ("salary-net-calculator", "حاسبة صافي الراتب بعد الخصومات والتأمينات والضريبة بنسب يدخلها المستخدم"),
 ("study-time-planner", "مخطط مذاكرة يوزّع المواد على الأيام المتبقية للامتحان حسب الصعوبة وساعات اليوم"),
]
LAST_REASON = ""

PROMPT = """You are building ONE original, genuinely useful, single-page Arabic web tool for mdm1.org, inspired by the IDEA behind one trending project below.
Pick the one candidate that can be built as a fully working CLIENT-SIDE tool (HTML form + vanilla JS, no server, no network, no external libs). If none fits, answer {"pick":null}.
Rules: the site serves a GLOBAL audience of every background: NEVER build religion-specific tools (zakat, inheritance, prayer, fasting, Hijri, Ramadan, Qibla and similar); prefer universally useful tools. NEVER label the tool, app or page as Arabic: the words Arabic / عربي / عربية / بالعربية / العربية must not appear in the title, h1, description, FAQ, body text or slug (unless the product is truly about the Arabic language itself). It is a global product for every visitor in the world, and the page is auto-translated, so write it like a normal international product page. Write everything from scratch; never copy code, names, branding or text of the source; do not put the source name in title/slug; Arabic UI text; never label the tool, page or site with the word "Arabic" (or its Arabic-script form) as a descriptor - no "Arabic tool/app" wording; the tool must really work.
SOURCE RIGHTS (mandatory): be inspired only by the FUNCTION of open products. Never copy code, text, design, names, logos or translations from any repository or site. Never build from a repository without a clear open license, and never simulate a closed commercial product's UI details or branding. In your JSON include: "source_url" (the studied page URL or ""), "source_license" (its open license such as MIT/Apache-2.0, or "none-original" when there is no source), and "originality_statement" (one sentence proving this build is original: what was reimplemented from scratch).
CLAIMS: no statistics, percentages, superlatives or language-count claims unless the same text carries a verifiable source URL. No "best/first/open-source" claims unless the page itself proves them.
SENSITIVE DATA: if the tool touches health, finance or personal data, the visible text must contain: للتدوين فقط، ولا يغني عن المختص، ولا تُحفظ بيانات أو تُرسل. Never use localStorage. Never assign user input to innerHTML without escaping (use textContent or an escapeHtml helper). Never write join('\\\\n') or split('\\\\n') with a double backslash; use '\\n'.
Return ONLY JSON: {"pick":"<candidate id>","slug":"ascii-kebab-3-40","title":"Arabic SEO title <=70 chars","h1":"Arabic heading","description":"Arabic meta description 110-160 chars",
"body_html":"intro paragraph (>=80 words, starts with a quick answer) + form/inputs/button/output. Elements need ids; wrap result in <div class=\\"out\\" id=\\"out\\">; use <label>,<input>,<select>,<textarea>,<button>; NO <script>, NO external src/href",
"script_js":"vanilla JS wiring the ids above","faq":[{"q":"..","a":".."}  (3-5 items)],"source_url":"","source_license":"none-original","originality_statement":"one sentence proving this build is original"}
Candidates:\\n"""

def ask(cands, must=False, feedback=""):
    if os.environ.get("TREND_MOCK_LLM"): return json.load(open(os.environ["TREND_MOCK_LLM"], encoding="utf-8"))
    msg = PROMPT + "\n".join(f"- {c['id']} | {c['name']} | {c['desc'][:260]}" for c in cands)
    if must: msg += "\nYou MUST pick the candidate above and build it (never return null)."
    if feedback: msg += "\nYour previous answer was rejected because: " + feedback + ". Fix exactly that and return the full JSON again."
    return LLM.chat_json(msg, max_tokens=6500, temperature=0.4)   # OpenCode Zen free models first, GitHub Models as fallback (scripts/llm.py)


_LANG_LABEL = re.compile(r"عربي|عربية|بالعربية|العربية|\bArabic\b", re.I)
def lang_label_problem(spec):
    """Reject pages that advertise themselves as 'Arabic': they are global products (the page is translated for every visitor)."""
    if "arabic" in str(spec.get("slug", "")).lower(): return ""
    parts = [spec.get("title", ""), spec.get("h1", ""), spec.get("description", ""), re.sub(r"<[^>]+>", " ", str(spec.get("body_html", "")))]
    parts += [str(x.get("q", "")) + " " + str(x.get("a", "")) for x in (spec.get("faq") or []) if isinstance(x, dict)]
    joined = re.sub(r"المملكة العربية السعودية|الإمارات العربية المتحدة|جمهورية مصر العربية|العربية السعودية|العربية المتحدة|مصر العربية|الجامعة العربية|الأرقام العربية", " ", " ".join(str(p) for p in parts))   # country / fixed names are fine
    m = _LANG_LABEL.search(joined)
    return ("do not label the product as Arabic ('%s'): it is a global product for every visitor, write it as a normal international page" % m.group(0)) if m else ""


def repair_literal_newlines(js):
    """Models often emit join('\\n') / split('\\n') (two backslashes), which prints a
    literal \\n. The quality gate rejects that; instead of failing the whole run we
    repair exactly that pattern to a real newline escape before validating."""
    return re.sub(r"((?:join|split)\(\s*['\"])\\\\n(['\"]\s*\))", lambda m: m.group(1) + "\\n" + m.group(2), js)


def validate(r, cands, d):
    if isinstance(r.get("script_js"), str):
        r["script_js"] = repair_literal_newlines(r["script_js"])
    c = next((x for x in cands if x["id"] == r.get("pick")), None)
    def bad(why):
        global LAST_REASON
        LAST_REASON = why; print("rejected:", why); return None
    if not c: return bad("pick not in candidates")
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+){0,5}", r.get("slug", "")) or len(r["slug"]) > 40 or any(t["slug"] == r["slug"] for t in d["tools"]) or r["slug"] in ("index",): return bad("slug")
    for k in ("title", "h1", "description", "body_html", "script_js"):
        if not isinstance(r.get(k), str) or not r[k].strip(): return bad("missing " + k)
    why = lang_label_problem(r)
    if why: return bad(why)
    if not 3 <= len(r.get("faq", [])) <= 6 or not all(x.get("q") and x.get("a") for x in r["faq"]): return bad("faq")
    if len(re.sub(r"<[^>]+>", " ", r["body_html"])) < 500 or 'id="out"' not in r["body_html"]: return bad("body too thin / no #out")
    if not re.search(r"[\u0600-\u06FF]", r["title"] + r["body_html"]): return bad("not Arabic")
    m = re.search(r"<script|<iframe|<link|<style|\son\w+\s*=|(src|href|action)\s*=\s*[\"']?(https?:)?//", r["body_html"], re.I)
    if m: return bad("unsafe html in body_html: found %r. Remove it: no <script>/<style>/<link>/<iframe>, no on*= attributes, no external src/href; wire events in script_js with addEventListener" % m.group(0).strip())
    m = re.search(r"fetch\s*\(|XMLHttpRequest|WebSocket|import\s*\(|\beval\s*\(|new\s+Function|document\.cookie|https?://|</script", r["script_js"], re.I)
    if m: return bad("unsafe js: found %r in script_js. No network, no eval, no http(s):// text anywhere" % m.group(0))
    # Quality gate (2026-12-16), mirroring scripts/add_app.py:
    if re.search(r"(?:join|split)\(\s*['\"]\\\\n['\"]\s*\)", r["script_js"]):
        return bad("literal backslash-n in join/split (prints \\n instead of a line break); use '\\n'")
    for mm in re.finditer(r"\.innerHTML\s*\+?=(?!=)([^;]*)", r["script_js"]):
        rhs = mm.group(1)
        if rhs.strip() in ("''", '""', "``") or re.search(r"escape|esc\s*\(", rhs, re.I):
            continue
        if "${" in rhs or ".value" in rhs or re.match(r"\s*[A-Za-z_$][\w$]*\s*$", rhs):
            return bad("unsafe innerHTML: user-built markup without escaping (use textContent or escapeHtml)")
    _plain = re.sub(r"<[^>]+>", " ", r["body_html"]) + " " + " ".join(
        str(x.get("q", "")) + " " + str(x.get("a", "")) for x in (r.get("faq") or []) if isinstance(x, dict))
    if re.search(r"(طبيب|مريض|عيادة|دواء|جرعة|سكر|تشخيص|سعرات|فاتورة|راتب|ضريبة|قرض|استثمار|محفظة|invoice|salary|tax|loan|wallet|medical|clinic|patient|calorie)", _plain, re.I):
        if "للتدوين فقط" not in _plain or "لا يغني عن المختص" not in _plain:
            return bad("sensitive-data tool without the visible disclaimer (للتدوين فقط / لا يغني عن المختص / لا تُحفظ بيانات أو تُرسل)")
    if re.search(r"(\d[\d.,]*\s*(?:%|٪)|(?:%|٪)\s*\d|الأفضل|الأقوى|الأسرع|أول أداة|best[- ]in[- ]class|#1\b|\d+\s*(?:لغات|languages?|idiomas))", _plain + r["title"] + r["description"], re.I) and "http" not in _plain.lower():
        return bad("statistic/superlative/language-count claim without a source link in the page")
    if len(str(r.get("originality_statement") or "").strip()) < 20:
        return bad("missing originality_statement (private source record requires it)")
    _src_url = str(r.get("source_url") or "").strip()
    _from_repo = str(r.get("source_kind") or "").lower() == "repo" or bool(re.search(r"github\.com/[^/\s]+/[^/\s]+", _src_url))
    if _from_repo and not any(k in str(r.get("source_license") or "").lower() for k in ("mit", "apache", "bsd", "gpl", "lgpl", "mpl", "cc0", "cc-by", "unlicense", "isc", "epl", "agpl")):
        return bad("built from a repository without a clear open license (MIT/Apache/BSD/GPL/MPL/CC0...)")
    names = set() if c["id"].startswith("evergreen:") else {c["name"].split("/")[-1].lower()} - {""}
    if any(n in (r["title"] + r["slug"]).lower() for n in names if len(n) > 3): return bad("contains source name")
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False) as f: f.write(r["script_js"])
    if subprocess.run(["node", "--check", f.name], capture_output=True).returncode not in (0, 127): return bad("js syntax")
    return c

def indexnow(d):
    urls = [f"{SITE}/tools/", f"{SITE}/pages/index.html"] + [f"{SITE}/tools/{t['slug']}.html" for t in d["tools"][-3:]]
    body = json.dumps({"host": "mdm1.org", "key": KEY, "keyLocation": f"{SITE}/{KEY}.txt", "urlList": urls}).encode()
    try:
        r = urllib.request.urlopen(urllib.request.Request("https://api.indexnow.org/indexnow", body, {"Content-Type": "application/json; charset=utf-8"}), timeout=30)
        print("IndexNow HTTP", r.status)
    except urllib.error.HTTPError as e: print("IndexNow HTTP", e.code)
    except (urllib.error.URLError, OSError) as e: print("IndexNow notify failed (non-fatal):", e)

def main():
    d = load()
    if "--indexnow" in sys.argv: return indexnow(d)
    if d["enabled"] and os.environ.get("TOOL_JSON", "").strip():
        # Tool generated elsewhere (Scout) and handed over as data: validate with the same gates, then publish.
        try: r = json.loads(os.environ["TOOL_JSON"])
        except ValueError: r = None
        c = None
        if isinstance(r, dict) and isinstance(r.get("slug"), str):
            pool = [{"id": "evergreen:" + r["slug"], "name": r["slug"], "desc": "", "url": None}]
            r["pick"] = pool[0]["id"]
            c = validate(r, pool, d)
        if c:
            t = {k: r[k] for k in ("slug", "title", "h1", "description", "body_html", "script_js", "faq")}
            t.update(date=D, source=None, source_url=None)
            wr(f"tools/{t['slug']}.html", tool_page(t))
            d["tools"].append({k: t[k] for k in ("slug", "title", "h1", "description", "date", "source", "source_url")})
            print("PUBLISHED tools/%s.html from handed-over spec" % t["slug"])
        else: print("handed-over tool rejected:", LAST_REASON or "invalid json")
    elif d["enabled"] and not os.environ.get("DRY"):
        cands = candidates(set(d["seen"]))
        d["seen"] = (d["seen"] + [c["id"] for c in cands])[-2000:]
        made = {t["slug"] for t in d["tools"]}
        ever = [{"id": "evergreen:" + sl, "name": sl, "desc": idea, "url": None, "slug": sl}
                for sl, idea in EVERGREEN if sl not in made and "evergreen:" + sl not in d["seen"]]
        plans = []
        if cands: plans.append((cands, False))
        if ever: plans.append((ever[:1], True))        # guaranteed daily attempt from the evergreen list
        c = r = None
        for pool, must in plans:
            feedback = ""
            for attempt in range(3):
                r = ask(pool, must, feedback)
                if must and r: r["pick"] = pool[0]["id"]; r["slug"] = r.get("slug") or pool[0]["slug"]
                c = validate(r, pool, d) if r and r.get("pick") else None
                if c or not r or not r.get("pick"): break
                feedback = LAST_REASON
            if c: break
        if ever and (c or r) and (c or {}).get("id", ever[0]["id"]) == ever[0]["id"]: d["seen"].append(ever[0]["id"])
        if c:
            t = {k: r[k] for k in ("slug", "title", "h1", "description", "body_html", "script_js", "faq")}
            t.update(date=D, source=None if c["id"].startswith("evergreen:") else c["name"],
                     source_url=None if c["id"].startswith("evergreen:") else c["url"])
            wr(f"tools/{t['slug']}.html", tool_page(t))
            d["tools"].append({k: t[k] for k in ("slug", "title", "h1", "description", "date", "source", "source_url")})
            print("PUBLISHED tools/%s.html from %s" % (t["slug"], c["id"]))
        else: print("no tool published today")
    publish_files(d)
    wr(DATA, json.dumps(d, ensure_ascii=False, indent=1))

if __name__ == "__main__":
    main()
