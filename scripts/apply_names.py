#!/usr/bin/env python3
"""Apply data/names.json (the brand-name map) to the whole site. Idempotent; slugs and URLs never change.

data/names.json  {"apps/<slug>": "GaugeGrid", "tools/<slug>": "FaxCleaner", "pages/<n>": "LitGuard"}

apps/tools : data/*.json h1, the page <h1>, JSON-LD "name", listing cards / cross-links, translated copies.
pages/<n>  : project-plan page and its translated copies (old name -> new name everywhere in the file),
             the anchor in pages/index.html, and the title in pages-registry.json.
Then the catalog data and /projects/index.html are rebuilt (build_catalog.py + build_catalog_pages.py), and /directory/.
Usage: python3 scripts/apply_names.py [--no-rebuild]
"""
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SUFFIX = " — خطة مشروع كاملة"


def read(p):
    return p.read_text(encoding="utf-8")


def write(p, s):
    p.write_text(s, encoding="utf-8")


def load(p, default):
    try:
        return json.loads(read(p))
    except (OSError, ValueError):
        return default


def rename_item(kind, slug, old, new, cache):
    """apps/tools page + translated copies + index cards. Returns number of files touched."""
    touched = 0
    esc_old = json.dumps(old, ensure_ascii=False)[1:-1]
    esc_new = json.dumps(new, ensure_ascii=False)[1:-1]
    for f in [ROOT / kind / f"{slug}.html", *sorted(ROOT.glob(f"intl/*/{kind}/{slug}.html"))]:
        if not f.exists():
            continue
        s = read(f)
        s2 = re.sub(r'(<h1 class="page-title"[^>]*>)\s*' + re.escape(old) + r'\s*(</h1>)', lambda m: m.group(1) + new + m.group(2), s)
        s2 = s2.replace(f'"name": "{esc_old}"', f'"name": "{esc_new}"')
        if s2 != s:
            write(f, s2)
            touched += 1
    for j in ROOT.glob(f"i18n-tools/{kind}/{slug}/*.json"):
        d = load(j, None)
        if isinstance(d, dict) and d.get("h1") == old:
            d["h1"] = new
            write(j, json.dumps(d, ensure_ascii=False, indent=2) + "\n")
    pat = re.compile(r'(<a href="(?:[^"]*/)?' + re.escape(slug) + r'\.html"[^>]*>)' + re.escape(old) + r'(</a>)')
    for idx in [ROOT / kind / "index.html", *ROOT.glob(f"intl/*/{kind}/index.html"), *ROOT.glob("intl/*/index.html")]:
        if idx.exists():
            s = cache.get(idx) or read(idx)
            cache[idx] = pat.sub(lambda m: m.group(1) + new + m.group(2), s)
    return touched


def rename_plan(num, old, new, cache):
    touched = 0
    for f in [ROOT / "pages" / f"{num}.html", *sorted(ROOT.glob(f"languages/*/pages/{num}.html"))]:
        if f.exists():
            s = read(f)
            if old in s:
                write(f, s.replace(old, new))
                touched += 1
    idx = ROOT / "pages" / "index.html"
    if idx.exists():
        s = cache.get(idx) or read(idx)
        pat = re.compile(r'(<a href="' + re.escape(f"{num}.html") + r'"[^>]*>)' + re.escape(old) + r'((?:' + re.escape(SUFFIX) + r')?</a>)')
        cache[idx] = pat.sub(lambda m: m.group(1) + new + m.group(2), s)
    return touched


def current_plan_name(entry):
    t = (entry.get("title") or "").strip()
    return t[: -len(SUFFIX)].strip() if t.endswith(SUFFIX) else t


def main(argv):
    names = load(ROOT / "data" / "names.json", {})
    if not names:
        print("no names.json - nothing to do")
        return 0
    apps_f, tools_f, reg_f = ROOT / "data/apps.json", ROOT / "data/tools.json", ROOT / "pages-registry.json"
    apps, tools, reg = load(apps_f, {"apps": []}), load(tools_f, []), load(reg_f, [])
    tool_rows = tools["tools"] if isinstance(tools, dict) else tools
    cache, files, renamed = {}, 0, 0
    for kind, rows in (("apps", apps["apps"]), ("tools", tool_rows)):
        for r in rows:
            new = names.get(f"{kind}/{r['slug']}")
            if new and new != r.get("h1"):
                files += rename_item(kind, r["slug"], r["h1"], new, cache)
                r["h1"] = new
                renamed += 1
    for e in reg:
        new = names.get(f"pages/{e.get('number')}")
        old = current_plan_name(e)
        if new and old and new != old:
            files += rename_plan(e["number"], old, new, cache)
            e["title"] = new + SUFFIX if e["title"].endswith(SUFFIX) else new
            renamed += 1
    for idx, s in cache.items():
        write(idx, s)
    write(apps_f, json.dumps(apps, ensure_ascii=False, indent=1) + "\n")
    write(tools_f, json.dumps(tools, ensure_ascii=False, indent=1) + "\n")
    write(reg_f, json.dumps(reg, ensure_ascii=False, indent=2) + "\n")
    print(f"renamed {renamed} items, {files} files updated")
    if "--no-rebuild" not in argv:
        for script in ("build_catalog.py", "build_catalog_pages.py", "build_directory.py"):
            if (ROOT / "scripts" / script).exists():
                subprocess.run([sys.executable, str(ROOT / "scripts" / script)], check=False, cwd=ROOT)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
