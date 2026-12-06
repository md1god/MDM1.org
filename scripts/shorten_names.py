#!/usr/bin/env python3
"""Give every app/tool a short visible name: the initials of its plain-English slug words ("pdf-page-organizer" -> "PPO").

Slugs (URLs) never change. For each page the visible <h1> becomes the initials, the previous descriptive heading is kept as
a subtitle right under it, and the name is updated in data/*.json, JSON-LD, listing cards and cross-links.
Idempotent: pages already converted (marker class "name-sub") are skipped. Uniqueness is deterministic (data order).
The same rules live in MD-automation/md1_global_agent/publish/naming.py for new pages.
"""
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STOP = {"to", "for", "of", "the", "in", "and", "with", "a", "an"}
GEN_STOP = {"to", "for", "and", "of", "the", "in", "with", "a", "an", "tool", "tools", "app", "apps", "maker", "page", "from", "into", "by"}
SUB_STYLE = 'class="name-sub" style="margin:-4px 0 14px;opacity:.85;font-size:1.05rem"'


def tokens(slug):
    return [t for t in slug.lower().split("-") if t]


def short_name(slug):
    words = [t for t in tokens(slug) if t not in STOP]
    if len(words) < 2:
        return (words[0][:3] if words else "APP").upper()
    return "".join(w[0] for w in words)[:5].upper()


def unique_short_name(slug, taken):
    base = short_name(slug)
    if base not in taken:
        return base
    last = [t for t in tokens(slug) if t not in GEN_STOP][-1:] or [""]
    for extra in range(2, 5):
        cand = (base[:-1] + last[0][:extra]).upper()
        if len(cand) <= 6 and cand not in taken:
            return cand
    i = 2
    while f"{base}{i}" in taken:
        i += 1
    return f"{base}{i}"


def read(p):
    return p.read_text(encoding="utf-8")


def write(p, s):
    p.write_text(s, encoding="utf-8")


def rename_page(path, old_h1, new):
    """Update one app/tool page (or its translated copy). Returns True if changed."""
    if not path.exists():
        return False
    s = read(path)
    if 'class="name-sub"' in s:
        return False
    m = re.search(r'(<h1 class="page-title">)(.*?)(</h1>)', s, re.S)
    if not m:
        return False
    old_text = m.group(2).strip()
    s = s[:m.start()] + f'{m.group(1)}{new}{m.group(3)}\n<p {SUB_STYLE}>{old_text}</p>' + s[m.end():]
    esc_old = json.dumps(old_h1, ensure_ascii=False)[1:-1]
    s = s.replace(f'"name": "{esc_old}"', f'"name": "{new}"')
    write(path, s)
    return True


def main():
    apps_f, tools_f = ROOT / "data" / "apps.json", ROOT / "data" / "tools.json"
    apps, tools = json.loads(read(apps_f)), json.loads(read(tools_f))
    rows = [("apps", r) for r in apps["apps"]] + [("tools", r) for r in (tools["tools"] if isinstance(tools, dict) else tools)]
    already = {r["h1"] for _, r in rows if re.fullmatch(r"[A-Z0-9]{2,6}", r.get("h1", ""))}
    taken, plan = set(already), []
    for kind, r in rows:
        if re.fullmatch(r"[A-Z0-9]{2,6}", r["h1"]):
            continue
        new = unique_short_name(r["slug"], taken)
        taken.add(new)
        plan.append((kind, r, new))
    changed = 0
    index_cache = {}
    for kind, r, new in plan:
        slug, old = r["slug"], r["h1"]
        files = [ROOT / kind / f"{slug}.html"] + sorted(ROOT.glob(f"intl/*/{kind}/{slug}.html"))
        for f in files:
            changed += rename_page(f, old, new)
        # translated source pieces keep the heading in sync for future regeneration
        for j in ROOT.glob(f"i18n-tools/{kind}/{slug}/*.json"):
            try:
                d = json.loads(read(j))
            except ValueError:
                continue
            if isinstance(d, dict) and "h1" in d:
                d["h1"] = new
                write(j, json.dumps(d, ensure_ascii=False, indent=2) + "\n")
        # listing cards / cross-links: <a href="slug.html" ...>old</a> (any index or related-links block)
        pat = re.compile(r'(<a href="(?:[^"]*/)?' + re.escape(slug) + r'\.html"[^>]*>)([^<]+)(</a>)')
        for idx in [ROOT / kind / "index.html", *ROOT.glob(f"intl/*/{kind}/index.html"), *ROOT.glob("intl/*/index.html")]:
            if not idx.exists():
                continue
            s = index_cache.get(idx) or read(idx)
            s2 = pat.sub(lambda m: m.group(1) + new + m.group(3), s)
            index_cache[idx] = s2
        r["h1"] = new
    for idx, s in index_cache.items():
        write(idx, s)
    write(apps_f, json.dumps(apps, ensure_ascii=False, indent=1) + "\n")
    write(tools_f, json.dumps(tools, ensure_ascii=False, indent=1) + "\n")
    print(f"renamed {len(plan)} items, {changed} page files updated")
    return 0


if __name__ == "__main__":
    sys.exit(main())
