#!/usr/bin/env python3
"""Privacy shield for the deployed copy of mdm1.org (default: _site). Source files are never modified.

On every HTML page it:
1. removes ad / analytics tags (AdSense loader, slots and account meta, Google Analytics, Clarity, ...);
2. adds a Content-Security-Policy so the browser refuses to run any script from a host not listed here;
3. adds a referrer policy so outside sites do not learn which page the visitor came from.
It then re-reads every page and exits non-zero (blocking the deploy) if anything slipped through.

Must be the LAST step that edits HTML:  python3 scripts/privacy_guard.py --root _site --write
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

BLOCKED = (r"(?:googlesyndication\.com|doubleclick\.net|googleadservices\.com|adservice\.google\.|googletagmanager\.com|"
           r"google-analytics\.com|cloudflareinsights\.com|clarity\.ms|hotjar\.com|connect\.facebook\.net|plausible\.io|"
           r"mc\.yandex\.ru|fonts\.googleapis\.com|fonts\.gstatic\.com)")
# A tag that would make the browser contact a blocked host (ordinary <a> links are left alone).
BAD_TAG = re.compile(r"<(?:script|link|img|iframe)\b[^>]*?\b(?:src|href)\s*=\s*[\"'](?:https?:)?//[^\"'/]*" + BLOCKED + r"[^>]*>", re.I)
STRIP = [
    re.compile(r"[ \t]*<script\b[^>]*?\bsrc\s*=\s*[\"'](?:https?:)?//[^\"'/]*" + BLOCKED + r"[^>]*>\s*</script\s*>[ \t]*\n?", re.I),
    re.compile(r"[ \t]*<(?:link|img)\b[^>]*?\b(?:src|href)\s*=\s*[\"'](?:https?:)?//[^\"'/]*" + BLOCKED + r"[^>]*>[ \t]*\n?", re.I),
    re.compile(r"<ins\b[^>]*\bclass=\"[^\"]*adsbygoogle[^\"]*\"[^>]*>.*?</ins>", re.S | re.I),
    re.compile(r"<script\b[^>]*>\s*\(adsbygoogle\s*=\s*window\.adsbygoogle\s*\|\|\s*\[\]\)\.push\(\{[^}]*\}\);?\s*</script\s*>", re.I),
    re.compile(r"[ \t]*<meta\s+name=[\"']google-adsense-account[\"'][^>]*>[ \t]*\n?", re.I),
]
CSP_META = re.compile(r"<meta\b[^>]*http-equiv=[\"']Content-Security-Policy[\"'][^>]*>", re.I)
REFERRER_META = re.compile(r"<meta\b[^>]*name=[\"']referrer[\"']", re.I)

# Script hosts. Google Translate is only requested after the visitor agrees (js/lang.js).
BASE_SCRIPTS = ["'self'", "https://mdm1.org", "'unsafe-inline'", "'unsafe-eval'", "'wasm-unsafe-eval'", "blob:",
                "https://translate.google.com", "https://translate.googleapis.com",
                "https://translate-pa.googleapis.com", "https://www.gstatic.com"]
LIB_HOSTS = ["https://cdn.jsdelivr.net", "https://esm.run"]           # only on pages that load a library from them
EXTRA = {"pages/ATM.html": ["https://cdnjs.cloudflare.com", "https://unpkg.com", "https://cdn.jsdelivr.net"]}
# Game publishers and map services require to know the requesting site (origin only, never the page path).
ORIGIN_REFERRER = ("games.html", "games/", "world/", "mecca/", "mecca3d/", "giza3d/", "office/")


def policy(rel: str, html: str) -> str:
    hosts = list(BASE_SCRIPTS)
    if rel.startswith("assistant/") or any(m in html for m in ("cdn.jsdelivr.net", "esm.run", "js/assistant.js")):
        hosts += LIB_HOSTS
    hosts += [h for h in EXTRA.get(rel, []) if h not in hosts]
    return f"script-src {' '.join(hosts)}; object-src 'none'; base-uri 'self'"


def harden(rel: str, html: str) -> str:
    for rx in STRIP:
        html = rx.sub("", html)
    tags = ""
    existing = CSP_META.search(html)
    if existing:  # hand-written, stricter policy (office): keep it, drop the analytics host it allowed
        cleaned = re.sub(r"\s+https://[^\s;\"']*cloudflareinsights\.com", "", existing.group(0))
        html = html.replace(existing.group(0), cleaned)
    else:
        tags += f'<meta http-equiv="Content-Security-Policy" content="{policy(rel, html)}">'
    if not REFERRER_META.search(html):
        value = "strict-origin-when-cross-origin" if rel.startswith(ORIGIN_REFERRER) else "same-origin"
        tags += f'<meta name="referrer" content="{value}">'
    if tags:  # as early as possible, but after the charset declaration
        anchor = re.search(r"<meta\s+charset=[^>]*>", html, re.I) or re.search(r"<head\b[^>]*>", html, re.I)
        if anchor:
            html = html[:anchor.end()] + tags + html[anchor.end():]
    return html


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default="_site")
    ap.add_argument("--write", action="store_true", help="apply changes (default: dry run)")
    args = ap.parse_args()
    root = Path(args.root).resolve()
    if not root.is_dir():
        print(f"root not found: {root}", file=sys.stderr)
        return 1
    pages = changed = 0
    failures: list[str] = []
    for path in sorted(root.rglob("*.html")):
        rel = path.relative_to(root).as_posix()
        if rel.startswith((".git/", "node_modules/", "archive/")):
            continue
        html = path.read_text(encoding="utf-8", errors="surrogateescape")
        if not re.search(r"<head\b", html, re.I):
            if BAD_TAG.search(html):
                failures.append(f"{rel}: blocked resource in a page without <head>")
            continue
        new = harden(rel, html)
        pages += 1
        if new != html:
            changed += 1
            if args.write:
                path.write_text(new, encoding="utf-8", errors="surrogateescape")
        if BAD_TAG.search(new) or "google-adsense-account" in new:
            failures.append(f"{rel}: ad/tracker tag still present")
        if not CSP_META.search(new):
            failures.append(f"{rel}: no Content-Security-Policy")
    print(f"privacy_guard ({'WRITE' if args.write else 'dry run'}): {pages} pages, {changed} hardened, {len(failures)} problems")
    for line in failures[:30]:
        print("  " + line)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
