#!/usr/bin/env python3
"""One-off (idempotent) cleanup of the generated plan pages (pages/<number>.html).

Why: ~830 thin "new project plan" pages advertise products that do not
exist (no app/tool page), carry unsourced statistics, and claim language
counts with neither hreflang nor per-language URLs behind them.

What this script does, per numeric plan page:
  1. Removes product-less plan pages from every index: adds them to
     data/excluded-pages.json (pages index, catalog and i18n builders
     all respect it) and ensures <meta name="robots" content="noindex,follow">.
  2. Regenerates sitemap-pages.xml from the same rules as build-pages.js
     (existing file, not noindex, not excluded).
  3. Drops marketing segments (sentence/bullet) that carry a %-statistic,
     a language-count claim, or a superlative -- unless the segment itself
     contains an http(s) source link. Applies to the visible HTML text
     nodes and to every language body/description inside i18n-data.

Pages are never deleted. Run: py -3 scripts/clean-plan-pages.py [--dry-run]
"""
import argparse
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLAN_MARK = "خطة مشروع كاملة"

STAT_RE = re.compile(r"(?:\d[\d.,]*(?:\s*[-–—]\s*\d[\d.,]*)?\s*(?:%|٪)|(?:%|٪)\s*\d[\d.,]*(?:\s*[-–—/]\s*\d[\d.,]*)*)")
LANGCLAIM_RE = re.compile(
    r"\d+\s*(?:لغات|لغة|لغه|languages?|idiomas|langues|sprachen|языков|dilleri|bahasa(?:\s+[A-Za-z]+)?|भाषाओं)", re.I)
SUPER_RE = re.compile(
    r"(الأفضل|الأقوى|الأسرع|الأكثر استخدامًا|الأكثر تحميلًا|أول أداة|الأول من نوعه|"
    r"#1\b|best[- ]in[- ]class|number one|world'?s (?:best|first))", re.I)

SEGMENT_SPLIT = re.compile(r"(•|(?<=[.!؟?])\s+)")


def segment_is_claim(seg):
    if "http" in seg:
        return False  # carries its own source link
    return bool(STAT_RE.search(seg) or LANGCLAIM_RE.search(seg) or SUPER_RE.search(seg))


def clean_text(text, has_source=False):
    """Drop claim segments from plain text, preserving delimiters/newlines.
    A segment carrying its own http(s) link -- or a whole text that carries
    one anywhere (source on the same page) -- is kept."""
    if not text:
        return text, 0
    page_has_source = has_source or ("http" in text)
    parts = SEGMENT_SPLIT.split(text)
    # parts alternates: seg, delim, seg, delim, ... (delim may be '•' or '. ')
    out = []
    dropped = 0
    pending_delim = ""
    for i, part in enumerate(parts):
        if i % 2 == 1:
            pending_delim = part
            continue
        if part.strip() and not page_has_source and segment_is_claim(part):
            dropped += 1
            pending_delim = ""
            continue
        out.append(pending_delim + part)
        pending_delim = ""
    cleaned = "".join(out)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned, dropped


def clean_html_text_nodes(html):
    """Apply clean_text to text nodes in <title> and <body> (stats hide in
    subtitles and hero lines too, not only in <main>)."""
    dropped = 0

    def clean_region(region):
        nonlocal dropped
        has_source = "http" in region
        pieces = re.split(r"(<[^>]+>)", region)
        for i, piece in enumerate(pieces):
            if i % 2 == 0 and piece.strip():
                cleaned, n = clean_text(piece, has_source)
                pieces[i] = cleaned
                dropped += n
        return "".join(pieces)

    m = re.search(r"<title>(.*?)</title>", html, re.S | re.I)
    if m:
        html = html[:m.start(1)] + clean_region(m.group(1)) + html[m.end(1):]
    m = re.search(r"<body[^>]*>.*</body>", html, re.S | re.I)
    if m:
        html = html[:m.start()] + clean_region(m.group(0)) + html[m.end():]
    return html, dropped


def clean_meta_description(html):
    m = re.search(r'<meta (?:name|property)="description" content="([^"]*)"', html)
    if not m:
        m = re.search(r'<meta (?:name|property)="og:description" content="([^"]*)"', html)
    if not m:
        return html, 0
    import html as _h
    val = _h.unescape(m.group(1))
    cleaned, n = clean_text(val)
    if n:
        esc = cleaned.replace("&", "&amp;").replace('"', "&quot;")
        html = html[:m.start(1)] + esc + html[m.end(1):]
    return html, n


def clean_i18n(html):
    m = re.search(r'<script type="application/json" id="i18n-data">(.*?)</script>', html, re.S)
    if not m:
        return html, 0
    try:
        data = json.loads(m.group(1))
    except ValueError:
        return html, 0
    dropped = 0
    for lang, entry in (data.get("langs") or {}).items():
        if not isinstance(entry, dict):
            continue
        for field in ("title", "description", "body"):
            if isinstance(entry.get(field), str):
                cleaned, n = clean_text(entry[field])
                entry[field] = cleaned
                dropped += n
    if not dropped:
        return html, 0
    dumped = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    return html[:m.start(1)] + dumped + html[m.end(1):], dropped


def ensure_noindex(html):
    if re.search(r'<meta name="robots"[^>]*noindex', html, re.I):
        return html, False
    m = re.search(r'<meta name="robots"[^>]*>', html, re.I)
    if m:
        return html[:m.start()] + '<meta name="robots" content="noindex,follow">' + html[m.end():], True
    m = re.search(r"</head>", html, re.I)
    if m:
        return html[:m.start()] + '<meta name="robots" content="noindex,follow">\n' + html[m.start():], True
    return html, False


def product_slugs():
    slugs = set()
    for rel, key in (("data/apps.json", "apps"), ("data/tools.json", "tools")):
        try:
            d = json.load(open(os.path.join(ROOT, rel), encoding="utf-8"))
            slugs |= {a["slug"] for a in d.get(key, [])}
        except Exception:
            pass
    for sub in ("apps", "tools"):
        d = os.path.join(ROOT, sub)
        if os.path.isdir(d):
            slugs |= {os.path.basename(p)[:-5].lower() for p in os.listdir(d) if p.endswith(".html")}
    return slugs


def slugify(name):
    return re.sub(r"[^a-z0-9]+", "-", str(name).lower()).strip("-")


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)
    dry = args.dry_run

    registry = json.load(open(os.path.join(ROOT, "pages-registry.json"), encoding="utf-8"))
    slugs = product_slugs()
    excluded_path = os.path.join(ROOT, "data/excluded-pages.json")
    excluded_doc = json.load(open(excluded_path, encoding="utf-8"))
    excluded_paths = {e.get("path", "") for e in excluded_doc.get("excluded", [])}

    stats = {"pages": 0, "segments_dropped": 0, "noindex_added": 0, "excluded_added": 0, "files_changed": 0}
    indexable = []

    for entry in registry:
        slug = str(entry.get("slug", ""))
        if not slug.isdigit():
            continue
        rel = "pages/%s.html" % slug
        fpath = os.path.join(ROOT, rel)
        if not os.path.exists(fpath):
            continue
        stats["pages"] += 1
        title = str(entry.get("title", ""))
        is_plan = PLAN_MARK in title
        name = title.split("—")[0].strip()
        has_product = slugify(name) in slugs and slugify(name) not in ("", "ai")
        html = open(fpath, encoding="utf-8").read()
        original = html

        html, n1 = clean_html_text_nodes(html)
        html, n2 = clean_meta_description(html)
        html, n3 = clean_i18n(html)
        stats["segments_dropped"] += n1 + n2 + n3

        if is_plan and not has_product:
            html, added = ensure_noindex(html)
            if added:
                stats["noindex_added"] += 1
            if rel not in excluded_paths:
                excluded_doc["excluded"].append({
                    "path": rel,
                    "reason": "خطة مشروع بلا منتج منشور (لا تطبيق ولا أداة بهذا الاسم) — سُحبت من الفهارس وبقيت noindex (بوابة الجودة 2026-12-16)",
                    "archive": "",
                })
                excluded_paths.add(rel)
                stats["excluded_added"] += 1

        if html != original:
            stats["files_changed"] += 1
            if not dry:
                open(fpath, "w", encoding="utf-8", newline="\n").write(html)

        # sitemap eligibility mirrors build-pages.js after this cleanup
        excluded_now = rel in excluded_paths
        if (not excluded_now) and not re.search(r'name="robots"[^>]*noindex', html):
            indexable.append(entry)

    if not dry:
        excluded_doc["excluded"] = sorted(excluded_doc["excluded"], key=lambda e: int(re.sub(r"\D", "", e.get("path", "0")) or 0))
        open(excluded_path, "w", encoding="utf-8", newline="\n").write(
            json.dumps(excluded_doc, ensure_ascii=False, indent=1) + "\n")
        rows = []
        for e in sorted(indexable, key=lambda x: int(x["slug"])):
            last = str(e.get("date") or "")[:10]
            rows.append("  <url>\n    <loc>https://mdm1.org/pages/%s.html</loc>%s\n    <changefreq>monthly</changefreq>\n    <priority>0.5</priority>\n  </url>"
                        % (e["slug"], ("\n    <lastmod>%s</lastmod>" % last) if last else ""))
        xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "\n".join(rows) + "\n</urlset>\n"
        open(os.path.join(ROOT, "sitemap-pages.xml"), "w", encoding="utf-8", newline="\n").write(xml)

    print(json.dumps({**stats, "dry_run": dry, "sitemap_entries": len(indexable)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
