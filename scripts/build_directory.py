#!/usr/bin/env python3
"""Builds /directory/ : one searchable index of every app and tool - short name, what it stands for, and a one-line description.
Source of truth: data/apps.json + data/tools.json. Re-run any time (idempotent); a workflow does it when those files change."""
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import trend_pages as T  # noqa: E402

E = html.escape
SITE = "https://mdm1.org"
STOP = {"to", "for", "of", "the", "in", "and", "with", "a", "an"}
CSS = """.dir-search{width:100%;padding:.9rem 1rem;font-size:1.05rem;border-radius:12px;border:1px solid var(--gold-dim);background:rgba(0,0,0,.35);color:var(--light);margin:.4rem 0 .8rem}
.dir-chips{display:flex;gap:.5rem;flex-wrap:wrap;margin-bottom:.8rem}.dir-chips button{background:transparent;border:1px solid var(--gold-dim);color:var(--light);padding:.35rem .9rem;border-radius:999px;cursor:pointer}
.dir-chips button.on{background:var(--gold-dim);color:#000}.dir-hub{border:1px solid var(--gold-dim);padding:.35rem .9rem;border-radius:999px;color:var(--light)}.dir-count{opacity:.8;margin:.2rem 0 .8rem}
.dir-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:.7rem}
.dir-item{border:1px solid var(--gold-dim);border-radius:12px;padding:.7rem .9rem;background:rgba(0,0,0,.25)}
.dir-item a{display:block;font-weight:700;font-size:1.15rem;letter-spacing:.04em}
.dir-item .dir-exp{opacity:.7;font-size:.82rem;direction:ltr;text-align:right}
.dir-item p{margin:.3rem 0 0;font-size:.92rem;opacity:.9;line-height:1.5}
.dir-item .dir-kind{float:left;font-size:.75rem;opacity:.75}"""
JS = """(function(){var q=document.getElementById('dq'),items=[].slice.call(document.querySelectorAll('.dir-item')),cnt=document.getElementById('dcount'),kind='all';
function norm(s){return String(s||'').toLowerCase().replace(/[\\u064b-\\u0652]/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه');}
function run(){var t=norm(q.value).split(/\\s+/).filter(Boolean),n=0;items.forEach(function(it){var ok=(kind==='all'||it.dataset.kind===kind)&&t.every(function(w){return it.dataset.q.indexOf(w)>-1});it.style.display=ok?'':'none';if(ok)n++;});cnt.textContent=n+' من '+items.length;}
items.forEach(function(it){it.dataset.q=norm(it.dataset.q)});
q.addEventListener('input',run);
[].forEach.call(document.querySelectorAll('.dir-chips button'),function(b){b.addEventListener('click',function(){kind=b.dataset.k;[].forEach.call(document.querySelectorAll('.dir-chips button'),function(x){x.classList.toggle('on',x===b)});run();});});
run();})();"""


def short(text, n=120):
    text = re.sub(r"\s+", " ", text or "").strip()
    return text if len(text) <= n else text[:n].rsplit(" ", 1)[0].rstrip("،,.: ") + "…"


def expansion(slug):
    return " ".join(w.capitalize() for w in slug.split("-") if w not in STOP)


def rows():
    apps = json.loads((ROOT / "data" / "apps.json").read_text(encoding="utf-8"))["apps"]
    tools = json.loads((ROOT / "data" / "tools.json").read_text(encoding="utf-8"))
    tools = tools["tools"] if isinstance(tools, dict) else tools
    out = [("apps", "تطبيق", r) for r in apps] + [("tools", "أداة", r) for r in tools]
    return sorted(out, key=lambda x: (x[2]["h1"], x[2]["slug"]))


def plans():
    try:
        reg = json.loads((ROOT / "pages-registry.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    # Quarantined pages (data/excluded-pages.json) stay out of the directory,
    # like every other index (pages index, catalog, sitemap).
    try:
        excluded = {Path(e["path"]).stem for e in json.loads((ROOT / "data" / "excluded-pages.json").read_text(encoding="utf-8"))["excluded"]}
    except (OSError, ValueError, KeyError):
        excluded = set()
    out = []
    for e in reg:
        if e.get("kind") == "tool":
            continue
        num = str(e.get("number", ""))
        if not num.isdigit():
            continue
        t = (e.get("title") or "").strip()
        name = t.split(" — ")[0].strip()
        if num in excluded:
            continue
        if name and (ROOT / "pages" / f"{num}.html").exists():
            out.append((num, name))
    return sorted(out, key=lambda x: (x[1].lower(), x[0]))


HUBS = [("../index.html", "🏠 الرئيسية"), ("../apps/", "📱 التطبيقات"), ("../tools/", "🛠️ الأدوات"), ("../pages/", "📝 خطط المشاريع"),
        ("../projects/", "🗂️ المشاريع"), ("../games.html", "🎮 الألعاب"), ("../discover/", "🌍 ديسكفري"), ("../pages/blog.html", "📰 المدونة"),
        ("../pages/faq.html", "❓ الأسئلة الشائعة"), ("../office/", "🏢 المكتب الافتراضي")]


def build():
    items = []
    for kind, label, r in rows():
        q = " ".join([r["h1"], r["slug"].replace("-", " "), r.get("title", ""), r.get("description", "")])
        items.append(f'<div class="dir-item" data-kind="{kind}" data-q="{E(q, quote=True)}"><span class="dir-kind">{label}</span>'
                     f'<a href="../{kind}/{r["slug"]}.html">{E(r["h1"])}</a><div class="dir-exp">{E(expansion(r["slug"]))}</div>'
                     f'<p>{E(short(r.get("description") or r.get("title", "")))}</p></div>')
    for num, name in plans():
        items.append(f'<div class="dir-item" data-kind="plans" data-q="{E(name + " خطة مشروع", quote=True)}"><span class="dir-kind">خطة</span>'
                     f'<a href="../pages/{num}.html">{E(name)}</a><p>خطة مشروع كاملة</p></div>')
    hubs = '<div class="dir-chips">' + "".join(f'<a class="dir-hub" href="{h}">{E(l)}</a>' for h, l in HUBS) + '</div>'
    main = (hubs + '<input id="dq" class="dir-search" type="search" placeholder="ابحث بالاسم أو بالوصف أو بالكلمات الإنجليزية..." autocomplete="off">'
            '<div class="dir-chips"><button class="on" data-k="all">الكل</button><button data-k="apps">تطبيقات</button><button data-k="tools">أدوات</button><button data-k="plans">خطط</button></div>'
            f'<div class="dir-count" id="dcount"></div><div class="dir-list">{"".join(items)}</div>')
    page = T.shell("فهرس التطبيقات والأدوات المجانية", "فهرس واحد قابل للبحث بكل تطبيقات وأدوات mdm1.org: الاسم المختصر، ما يرمز له، ووصف قصير لكل واحدة.",
                   f"{SITE}/directory/", "الفهرس", "MDM1 · فهرس", main, f"<script>\n{JS}\n</script>", None, f" · {len(items)} عنصر",
                   extra_css=CSS, back=(f"{SITE}/apps/", "كل التطبيقات"))
    out = ROOT / "directory" / "index.html"
    out.parent.mkdir(exist_ok=True)
    out.write_text(page, encoding="utf-8")
    link = '<p class="dir-link"><a href="../directory/" class="glow-gold">🔎 فهرس قابل للبحث بكل التطبيقات والأدوات</a></p>'
    for idx in ("apps", "tools"):
        f = ROOT / idx / "index.html"
        if f.exists():
            t = f.read_text(encoding="utf-8")
            if 'class="dir-link"' not in t and '<div class="card-grid">' in t:
                f.write_text(t.replace('<div class="card-grid">', link + '<div class="card-grid">', 1), encoding="utf-8")
    sm = ROOT / "sitemap.xml"
    if sm.exists() and f"{SITE}/directory/" not in sm.read_text(encoding="utf-8"):
        t = sm.read_text(encoding="utf-8")
        sm.write_text(t.replace("</urlset>", f"<url><loc>{SITE}/directory/</loc></url>\n</urlset>"), encoding="utf-8")
    return len(items)


if __name__ == "__main__":
    print("directory built:", build(), "items")
