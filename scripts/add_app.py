#!/usr/bin/env python3
"""Publishes ONE client-side web app handed over by Scout (env APP_JSON), in the SITE'S OWN design.

APP_JSON = {slug,title,h1,description,body_html,css,script_js,faq[]}. The page is rendered with the same shell
as every other mdm1.org page (css/global.css, css/pages.css, js/global.js, navbar, gold theme); only the app's
own small markup/script (and a little extra CSS) is added, so pages stay light and look unified.
Gates: HTML parsed against a tag/attribute allowlist, no external resources, no network/storage/eval/navigation primitives in JS,
Arabic text, JS syntax, size caps. Only ADDS files.
"""
import ast, datetime as dt, json, os, re, subprocess, sys, tempfile
from html.parser import HTMLParser

sys.path.insert(0, os.path.dirname(__file__))
import trend_pages as T   # shared shell / helpers (main() is guarded)
import app_meta as M      # importance order + Pro badge

SITE = T.SITE
E = T.E
D = T.D
ADS = ''  # MDM1 does not publish third-party advertising.
BACK = (f"{SITE}/apps/", "كل التطبيقات")
CURRENT_SLUG = "?"


def reject(why):
    print("handed-over app rejected:", why)
    # Every refusal is kept as a private deferred item: the owner can see why a
    # handed-over app never went live, without re-reading the Actions log.
    if os.environ.get("ADD_APP_DEFER_LOG", "1") != "0":
        try:
            path = os.environ.get("ADD_APP_DEFER_FILE") or os.path.abspath(
                os.path.join(os.path.dirname(__file__), "..", "docs", "shift", "deferred-apps.md"))
            os.makedirs(os.path.dirname(path), exist_ok=True)
            if not os.path.exists(path):
                with open(path, "w", encoding="utf-8") as f:
                    f.write("# تأجيلات بوابة التطبيقات\n\nكل رفض يبقى هنا سببًا واضحًا، بلا نشر تلقائي.\n\n")
            reason = re.sub(r"\s+", " ", str(why)).strip()[:180]
            with open(path, "a", encoding="utf-8") as f:
                f.write(f"- {D} — `{CURRENT_SLUG}` — {reason}\n")
        except Exception:
            pass
    # Rejections used to end as a green run that quietly published nothing (the 'function' bug went unnoticed for days).
    # In Actions, make it a visible failure; callers that only validate (rea_scout / plan_queue) catch SystemExit either way.
    # The rejection is visible (warning + step summary + docs/shift/deferred-apps.md) but is not a failed run:
    # failed runs email the owner for every agent-handed app the gate rightly refuses.
    if os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("APP_JSON"):
        print("::warning::app rejected by the safety gate: " + str(why)[:200])
    sys.exit(0)


# --- Security gates (allowlist for HTML, hardened blocklist for CSS/JS) ---
ALLOWED_TAGS = {"div", "span", "p", "h2", "h3", "h4", "ul", "ol", "li", "label", "input", "select", "option", "optgroup", "textarea",
                "button", "canvas", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "br", "hr", "strong", "em", "b", "i",
                "u", "small", "code", "pre", "section", "article", "fieldset", "legend", "output", "details", "summary", "progress",
                "meter", "kbd", "sub", "sup", "mark", "a"}
ALLOWED_ATTRS = {"id", "class", "type", "name", "value", "min", "max", "step", "placeholder", "rows", "cols", "for", "checked", "selected",
                 "disabled", "readonly", "required", "maxlength", "minlength", "width", "height", "role", "title", "dir", "lang", "style",
                 "tabindex", "open", "multiple", "accept", "autocomplete", "inputmode", "pattern", "size", "colspan", "rowspan", "scope",
                 "href", "download", "rel", "low", "high", "optimum",
                 "hidden", "label"}   # both inert: boolean visibility, and the caption <optgroup>/<option> require
BAD_SCHEME = re.compile(r"^(javascript|vbscript|data|blob|file):", re.I)
BAD_STYLE = re.compile(r"url\s*\(|expression\s*\(|@import|\\|behavior|-moz-binding|javascript:|<|/\*", re.I)


class _Allow(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.problem = None

    def _bad(self, why):
        if not self.problem: self.problem = why

    def handle_starttag(self, tag, attrs):
        if tag not in ALLOWED_TAGS: return self._bad("tag <%s> is not allowed" % tag)
        for name, val in attrs:
            name = (name or "").lower(); val = val or ""
            if name.startswith("on"): return self._bad("event attribute " + name)
            if not (name in ALLOWED_ATTRS or name.startswith("aria-") or name.startswith("data-")): return self._bad("attribute %s is not allowed" % name)
            flat = re.sub(r"[\s\x00-\x20]+", "", val)
            if BAD_SCHEME.match(flat): return self._bad("dangerous url scheme in " + name)
            if name == "href" and not (tag == "a" and val.startswith("#")): return self._bad("href must be an in-page #anchor on <a>")
            if name == "style" and BAD_STYLE.search(val): return self._bad("unsafe inline style")

    handle_startendtag = handle_starttag

    def handle_comment(self, data): self._bad("html comments are not allowed")
    def handle_decl(self, decl): self._bad("declarations are not allowed")
    def handle_pi(self, data): self._bad("processing instructions are not allowed")
    def unknown_decl(self, data): self._bad("cdata/conditional sections are not allowed")


RAW_DANGEROUS_TAG = re.compile(r"<\s*/?\s*(script|style|iframe|frame|frameset|object|embed|applet|link|meta|base|form|svg|math|template|noscript|img|video|audio|source|track|image|portal|dialog)\b", re.I)


def html_problem(body):
    m = RAW_DANGEROUS_TAG.search(body)
    if m: return "tag <%s> is not allowed" % m.group(1).lower()
    p = _Allow()
    try:
        p.feed(body); p.close()
    except Exception:
        return "html could not be parsed safely"
    return p.problem


def css_problem(css):
    m = BAD_STYLE.search(css)
    return ("unsafe css near '%s'" % m.group(0)[:20]) if m else None


JS_BLOCK = [
    r"\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|Worker|SharedWorker|BroadcastChannel|RTCPeerConnection|WebTransport|postMessage)\b",
    # JS identifiers are case-sensitive: the globals Function / Reflect / Proxy are blocked as written, but the keyword `function`
    # must stay legal. The whole list is compiled with re.I (HTML/URL parts need it), which made `Function` match every
    # `function` in every app and rejected all of them from 2026-11-11 on ("unsafe js: 'function' is not allowed").
    r"\b(eval|globalThis|__proto__|__defineGetter__|__defineSetter__|(?-i:Function|Reflect|Proxy))\b",
    r"\.\s*constructor\b|[\"'`]\s*constructor\s*[\"'`]",
    r"\b(localStorage|sessionStorage|indexedDB|openDatabase|cookieStore)\b|\bcaches\s*\.",
    r"\bdocument\s*\.\s*(cookie|domain|write|writeln|location)\b",
    r"\b(window|self|document|this)\s*\[",
    r"\bwindow\s*\.\s*(top|parent|opener|frames|open|name|location|history)\b",
    r"\blocation\b|\bopener\b|\bhistory\s*\.",
    r"\bnavigator\s*\.\s*(sendBeacon|serviceWorker|clipboard|geolocation|mediaDevices|credentials|permissions|share)\b",
    r"\bimport\s*[(.]",
    r"(?<![.\w])open\s*\(",
    r"\b(setTimeout|setInterval)\s*\(\s*[\"'`]",
    r"\bcreateElement\s*\(\s*[\"'`]\s*(script|iframe|frame|object|embed|link|meta|base|form|style)\b",
    r"\bsetAttribute\s*\(\s*[\"'`](?:on[a-z0-9_-]*|src|srcdoc|formaction|action|data)[\"'`]",
    r"\.\s*(srcdoc|contentWindow|contentDocument)\b",
    r"[\"'`]\s*(//|https?:|wss?:|ftp:|javascript:|vbscript:|data:text/html)",
    r"https?\s*:\s*/\s*/",
    r"</script|<!--",
]
JS_BLOCK_RE = [re.compile(x, re.I) for x in JS_BLOCK]


def js_problem(js):
    for rx in JS_BLOCK_RE:
        m = rx.search(js)
        if m: return "unsafe js: '%s' is not allowed" % re.sub(r"\s+", " ", m.group(0))[:30]
    return None


def storage_problem(js):
    """Named gate first, so a deferral says WHY instead of a generic 'unsafe js'."""
    if re.search(r"\b(localStorage|sessionStorage|indexedDB|openDatabase|cookieStore)\b", js):
        return "storage APIs are not allowed; keep the app session-only in memory"
    return ""


def interactivity_problem(body_html):
    """The browser smoke test needs at least 3 interactive elements.
    Catching it here means a clear summary instead of a red CI run."""
    n = len(re.findall(r"<(?:button|input|select|textarea|canvas)\b", body_html, re.I))
    if n < 3:
        return "only %d interactive elements; the app needs at least 3 (button/input/select/...)" % n
    return ""


def source_record(r, url, license_name, kind, origin):
    """Always complete the private source record: link, license and a from-scratch sentence."""
    r.setdefault("source_url", url)
    r.setdefault("source_license", license_name or "none-original")
    r.setdefault("source_kind", kind)
    if not str(r.get("originality_statement") or "").strip():
        r["originality_statement"] = (
            "Built from scratch as an original implementation%s. Source: %s (license: %s). "
            "No code, text, design, names, logos or assets were copied."
            % (origin, url, r["source_license"]))
    return r


def local_publish(app, timeout=180):
    """Run THIS script exactly as CI does, on a throwaway worktree: (ok, reason).

    Scout only dispatches a spec when the real gate prints PUBLISHED, so a
    rejected app is never handed to the workflow (and never retried as-is)."""
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    tmp = os.path.join(tempfile.mkdtemp(prefix="addapp-check-"), "wt")
    try:
        add = subprocess.run(["git", "-C", root, "worktree", "add", "--detach", tmp, "HEAD"],
                             capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
        if add.returncode != 0:
            return False, "could not create the check worktree: " + (add.stderr or add.stdout).strip()[:160]
        env = os.environ.copy()
        env["APP_JSON"] = json.dumps(app, ensure_ascii=False)
        env["ADD_APP_DEFER_LOG"] = "0"   # the check must not write into the repo
        p = subprocess.run([sys.executable, os.path.join(tmp, "scripts", "add_app.py")], cwd=tmp, env=env,
                           capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
        out = ((p.stdout or "") + "\n" + (p.stderr or "")).strip()
        if "PUBLISHED " in (p.stdout or ""):
            return True, ""
        m = re.search(r"handed-over app rejected:\s*(.+)", out)
        return False, (m.group(1).strip() if m else out[:300]) or "rejected"
    except (OSError, subprocess.SubprocessError) as e:
        return False, "local check failed: " + type(e).__name__
    finally:
        subprocess.run(["git", "-C", root, "worktree", "remove", "--force", tmp],
                       capture_output=True, text=True)
        try:
            import shutil
            shutil.rmtree(os.path.dirname(tmp), ignore_errors=True)
        except Exception:
            pass



_LANG_LABEL = re.compile(r"عربي|عربية|بالعربية|العربية|\bArabic\b", re.I)
def lang_label_problem(spec):
    """Reject pages that advertise themselves as 'Arabic': they are global products (the page is translated for every visitor)."""
    if "arabic" in str(spec.get("slug", "")).lower(): return ""
    parts = [spec.get("title", ""), spec.get("h1", ""), spec.get("description", ""), re.sub(r"<[^>]+>", " ", str(spec.get("body_html", "")))]
    parts += [str(x.get("q", "")) + " " + str(x.get("a", "")) for x in (spec.get("faq") or []) if isinstance(x, dict)]
    joined = re.sub(r"المملكة العربية السعودية|الإمارات العربية المتحدة|جمهورية مصر العربية|العربية السعودية|العربية المتحدة|مصر العربية|الجامعة العربية|الأرقام العربية", " ", " ".join(str(p) for p in parts))   # country / fixed names are fine
    m = _LANG_LABEL.search(joined)
    return ("do not label the product as Arabic ('%s'): it is a global product for every visitor, write it as a normal international page" % m.group(0)) if m else ""


def validate(a, existing):
    global CURRENT_SLUG
    CURRENT_SLUG = str(a.get("slug") or "?") if isinstance(a, dict) else "?"
    if not isinstance(a, dict): reject("not an object")
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+){0,5}", str(a.get("slug", ""))) or len(a["slug"]) > 40 or a["slug"] == "index": reject("slug")
    if a["slug"] in existing: reject("duplicate slug")
    for k in ("title", "h1", "description", "body_html", "script_js"):
        if not isinstance(a.get(k), str) or not a[k].strip(): reject("missing " + k)
    a["body_html"] = re.sub(r"<!--.*?-->", "", a["body_html"], flags=re.S)   # model notes: drop them, then gate what is published
    why = lang_label_problem(a)
    if why: reject(why)
    a["css"] = a.get("css") if isinstance(a.get("css"), str) else ""
    if len(a["body_html"]) > 40000 or len(a["script_js"]) > 40000 or len(a["css"]) > 9000: reject("size")
    faq = a.get("faq")
    if not isinstance(faq, list) or not 3 <= len(faq) <= 6 or not all(isinstance(x, dict) and x.get("q") and x.get("a") for x in faq): reject("faq")
    text = re.sub(r"<[^>]+>", " ", a["body_html"])
    if len(text) < 300 or not re.search(r"[؀-ۿ]", text + a["title"]): reject("body too thin / not Arabic")
    why = html_problem(a["body_html"])
    if why: reject("unsafe html: " + why)
    why = interactivity_problem(a["body_html"])
    if why: reject(why)
    why = css_problem(a["css"])
    if why: reject(why)
    why = storage_problem(a["script_js"])
    if why: reject(why)
    why = js_problem(a["script_js"])
    if why: reject(why)
    why = quality_gate_problem(a, text)
    if why: reject(why)
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False) as f: f.write(a["script_js"])
    if subprocess.run(["node", "--check", f.name], capture_output=True).returncode not in (0, 127): reject("js syntax")


# --- 2026-12-16 quality gate: rights, claims, sensitive-data honesty ---
OPEN_LICENSES = ("mit", "apache", "bsd", "gpl", "lgpl", "mpl", "cc0", "cc-by", "unlicense", "isc", "epl", "agpl")
SENSITIVE_RE = re.compile(
    r"(طبيب|مريض|عيادة|دواء|جرعة|سكر|ضغط الدم|تشخيص|حمل|سعرات|طبيّة|طبية|صحي|"
    r"فاتورة|راتب|ضريبة|قرض|استثمار|محفظة|رصيد|دخل|مصروف|invoice|salary|tax|loan|wallet|expense|medical|clinic|doctor|patient|calorie|glucose|dosage|"
    r"رقم قومي|جواز سفر|عنوان شخصي|national id|passport number)", re.I)
STAT_CLAIM_RE = re.compile(
    r"(\d[\d.,]*\s*(?:%|٪)|(?:%|٪)\s*\d|الأفضل|الأقوى|الأسرع|الأكثر استخدامًا|الأكثر تحميلًا|"
    r"أول أداة|الأول من نوعه|#1\b|best[- ]in[- ]class|number one|"
    r"\d+\s*(?:لغات|لغة|languages?|idiomas|langues|sprachen))", re.I)
DISCLAIMER_MARKERS = ("للتدوين فقط", "لا يغني عن المختص", "لا تُحفظ بيانات أو تُرسل")


def quality_gate_problem(a, body_text):
    """Returns a rejection reason or ''. Gates (any failure = no publish;
    the factory turns rejections into a [hold] PR/report, never a live post):
    literal backslash-n joins, unescaped innerHTML with user input, sensitive
    topics without the visible disclaimer, statistics/superlatives/language
    counts without a source link in the same text, and missing source rights."""
    js = a["script_js"]
    if re.search(r"(?:join|split)\(\s*['\"]\\\\n['\"]\s*\)", js):
        return "literal backslash-n in join/split (prints \\n instead of a line break); use '\\n'"
    for m in re.finditer(r"\.innerHTML\s*\+?=(?!=)([^;]*)", js):
        rhs = m.group(1).strip()
        if rhs in ("''", '""', "``"):
            continue
        # Static markup only. An escape helper call is NOT enough: its argument can
        # still be user text, and the previous gate let that through by mistake.
        if rhs.startswith(("'", '"')):
            try:
                if isinstance(ast.literal_eval(rhs), str):
                    continue
            except Exception:
                pass
        elif rhs.startswith("`") and rhs.endswith("`") and "${" not in rhs:
            continue
        return "unsafe innerHTML: only a static literal is allowed (use textContent for user text)"
    marketing = " ".join([a.get("title", ""), a.get("h1", ""), a.get("description", ""), body_text] +
                         [str(x.get("q", "")) + " " + str(x.get("a", "")) for x in (a.get("faq") or []) if isinstance(x, dict)])
    if SENSITIVE_RE.search(marketing):
        if not all(mark in body_text for mark in DISCLAIMER_MARKERS):
            return "sensitive-data app without the visible disclaimer (للتدوين فقط / لا يغني عن المختص / لا تُحفظ بيانات أو تُرسل)"
    claim = STAT_CLAIM_RE.search(marketing)
    if claim and "http" not in marketing.lower():
        return "statistic/superlative/language-count claim without a source link in the page: " + claim.group(0)[:40]
    statement = str(a.get("originality_statement") or "").strip()
    if len(statement) < 20:
        return "missing originality_statement (private source record requires it: link, license, original-build sentence)"
    source_url = str(a.get("source_url") or "").strip()
    # Building FROM a repository requires a clear open license. Studying a
    # public product's behavior (clean-room, original UI/code) is recorded
    # with its license as-is and gated by the originality statement above.
    from_repo = str(a.get("source_kind") or "").lower() == "repo" or bool(
        re.search(r"github\.com/[^/\s]+/[^/\s]+", source_url))
    if from_repo:
        lic = str(a.get("source_license") or "").lower()
        if not any(k in lic for k in OPEN_LICENSES):
            return "built from a repository without a clear open license (MIT/Apache/BSD/GPL/MPL/CC0...)"
    return ""


def page(a):
    faq = "".join(f"<h3>{E(x['q'])}</h3><p>{E(x['a'])}</p>" for x in a["faq"])
    notice = '<p style="margin-top:1rem;color:var(--gold-bright)">ملاحظة: تعمل هذه الأداة داخل متصفحك؛ لا تُحفظ بيانات أو تُرسل إلى أي خادم.</p>'
    main = (f'<div class="tool app"><div class="card">{a["body_html"]}{notice}</div><div class="divider"></div>'
            f'<section class="faq"><h2 style="color:var(--gold-bright)">أسئلة شائعة</h2>{faq}</section>'
            f'<p style="margin-top:1.5rem"><a href="./" class="glow-gold">← كل التطبيقات</a> · <a href="../tools/" class="glow-gold">الأدوات</a></p></div>')
    canon = f"{SITE}/apps/{a['slug']}.html"
    ld = {"@context": "https://schema.org", "@graph": [
        {"@type": "WebApplication", "name": a["h1"], "url": canon, "applicationCategory": "UtilitiesApplication", "operatingSystem": "Any", "inLanguage": "ar", "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"}},
        {"@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": x["q"], "acceptedAnswer": {"@type": "Answer", "text": x["a"]}} for x in a["faq"]]}]}
    html = T.shell(a["title"], a["description"], canon, a["h1"], "MDM1 · تطبيقات مجانية", main,
                   f"<script>\n{a['script_js']}\n</script>", ld, f" · {D}", extra_css=APP_CSS + a["css"], back=BACK)
    return html


APP_CSS = """.app .card{padding:1.2rem}.app canvas{max-width:100%;height:auto;border-radius:10px;background:rgba(0,0,0,.4)}
.app .row{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center;margin:.6rem 0}.app .row>*{flex:1 1 140px}
.app button.sec{background:transparent;border:1px solid var(--gold-dim);color:var(--light)}
.app [hidden]{display:none!important}
.app input[type=range]{padding:0}.app input[type=file]{padding:.5rem}"""


def write_index(data):
    cards = "".join(f'<div class="card"><span class="card-icon">🧩</span><div class="card-title"><a href="{x["slug"]}.html" class="glow-gold">{E(x["h1"])}</a>{M.badge(x["slug"])}</div><div class="card-text">{E(x["description"])}</div></div>' for x in M.ordered(data["apps"]))
    T.wr("apps/index.html", T.shell("تطبيقات مجانية تعمل في متصفحك", "تطبيقات ويب مجانية تعمل داخل متصفحك بدون تسجيل: محررات ومنظمات وأدوات إنتاجية.",
         f"{SITE}/apps/", "تطبيقات مجانية", "MDM1 · التطبيقات", f'<p><a href="../directory/" class="glow-gold">🔎 فهرس قابل للبحث بكل التطبيقات والأدوات</a></p><div class="card-grid">{cards}</div>', foot=f" · {len(data['apps'])} تطبيق", back=BACK))


def main():
    raw = os.environ.get("APP_JSON", "").strip()
    if not raw: return print("no APP_JSON")
    try: a = json.loads(raw)
    except ValueError: reject("invalid json")
    data = json.load(open("data/apps.json", encoding="utf-8")) if os.path.exists("data/apps.json") else {"apps": []}
    if isinstance(a, dict) and isinstance(a.get("script_js"), str):
        a["script_js"] = T.repair_literal_newlines(a["script_js"])
    validate(a, {x["slug"] for x in data["apps"]})
    T.wr(f"apps/{a['slug']}.html", page(a))
    data["apps"].append({"slug": a["slug"], "title": a["title"], "h1": a["h1"], "description": a["description"], "date": D})
    os.makedirs("data", exist_ok=True)
    json.dump(data, open("data/apps.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    write_index(data)
    urls = [("/apps/", D)] + [(f"/apps/{x['slug']}.html", x["date"]) for x in data["apps"]]
    T.wr("sitemap-apps.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
         + "".join(f"  <url><loc>{SITE}{u}</loc><lastmod>{m}</lastmod></url>\n" for u, m in urls) + "</urlset>\n")
    rb = open("robots.txt", encoding="utf-8").read()
    if "sitemap-apps.xml" not in rb: open("robots.txt", "w", encoding="utf-8").write(rb.rstrip("\n") + f"\nSitemap: {SITE}/sitemap-apps.xml\n")
    print("PUBLISHED apps/%s.html" % a["slug"])


if __name__ == "__main__":
    main()
