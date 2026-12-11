#!/usr/bin/env python3
"""Deterministic, idempotent fixes for what the daily site steward reports.

It only touches the safe categories, so it can run unattended:
  * duplicate-title     -> keeps the first <title> when a page has several
  * title-too-long      -> trims a <title> to <= 70 chars, keeping the "| MDM1" suffix
  * h1-count            -> keeps one <h1>; extra ones become <h2>, or the first <h2> is promoted
  * img-without-alt     -> adds alt="" (decorative) to bare <img> tags
  * no-canonical        -> adds <link rel="canonical"> for the page's own URL
  * no-lang             -> adds lang="ar" to <html> only when it has no lang
  * no-viewport         -> adds the standard responsive viewport meta

It never invents Arabic copy and never deletes links, so the semantic checks
(description length, broken links, failed workflows) stay for human review.

Run from the repo root:   python3 scripts/auto_fix_site.py            # dry run
                          python3 scripts/auto_fix_site.py --write    # apply
Output: data/auto-fix-report.json
"""
from __future__ import annotations

import argparse
import datetime as dt
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "auto-fix-report.json"
DIRS = ("apps", "tools", "pages")
TITLE_LIMIT = 70
BRAND = re.compile(r"(\s*(?:\||-|–|—)\s*MDM1(?:\.org)?)\s*$", re.I)
H1_PAIR = re.compile(r"<h1\b([^>]*)>([\s\S]*?)</h1>", re.I)
H2_PAIR = re.compile(r"<h2\b([^>]*)>([\s\S]*?)</h2>", re.I)
IMG_NO_ALT = re.compile(r"<img\b(?![^>]*\balt=)([^>]*)>", re.I)
CANONICAL = re.compile(r'rel=["\']canonical["\']', re.I)
HEAD_END = re.compile(r"</\s*head\s*>", re.I)
HTML_TAG = re.compile(r"<html\b([^>]*)>", re.I)
LANG_ATTR = re.compile(r"\blang\s*=", re.I)
VIEWPORT = re.compile(r'name=["\']viewport["\']', re.I)
TITLE_TAG = re.compile(r"<title\b[^>]*>[\s\S]*?</title>", re.I)


def short_title(raw: str) -> str:
    value = raw.strip()
    if len(value) <= TITLE_LIMIT:
        return raw
    brand = BRAND.search(value)
    suffix = brand.group(1) if brand else ""
    core = value[: len(value) - len(suffix)].rstrip() if suffix else value
    room = max(24, TITLE_LIMIT - len(suffix))
    if len(core) > room:
        cut = core[: room - 1].rstrip()
        space = cut.rfind(" ")
        if space > room * 0.55:
            cut = cut[:space]
        core = cut.rstrip(" ،,.:؛-") + "…"
    return core + suffix


def fix_title(text: str) -> tuple[str, int]:
    m = re.search(r"<title>([\s\S]*?)</title>", text, re.I)
    if not m:
        return text, 0
    new = short_title(m.group(1))
    if new == m.group(1):
        return text, 0
    return text[: m.start(1)] + new + text[m.end(1):], 1


def fix_h1(text: str) -> tuple[str, int]:
    pairs = list(H1_PAIR.finditer(text))
    if len(pairs) == 1:
        return text, 0
    if not pairs:
        first_h2 = H2_PAIR.search(text)
        if not first_h2:
            return text, 0
        promoted = f"<h1{first_h2.group(1)}>{first_h2.group(2)}</h1>"
        return text[: first_h2.start()] + promoted + text[first_h2.end():], 1
    seen = 0

    def demote(m: re.Match) -> str:
        nonlocal seen
        seen += 1
        if seen == 1:
            return m.group(0)
        return f"<h2{m.group(1)}>{m.group(2)}</h2>"

    out = H1_PAIR.sub(demote, text)
    return out, seen - 1


def fix_img_alt(text: str) -> tuple[str, int]:
    count = 0

    def add(m: re.Match) -> str:
        nonlocal count
        count += 1
        return '<img alt=""' + m.group(1) + ">"

    out = IMG_NO_ALT.sub(add, text)
    return out, count


def fix_canonical(text: str, rel: str) -> tuple[str, int]:
    if CANONICAL.search(text):
        return text, 0
    head = HEAD_END.search(text)
    if not head:
        return text, 0
    tag = '<link rel="canonical" href="' + html.escape("https://mdm1.org/" + rel, quote=True) + '">'
    return text[: head.start()] + tag + "\n" + text[head.start():], 1


def fix_duplicate_title(text: str) -> tuple[str, int]:
    # Only the document head. App scripts build their own HTML strings that
    # contain <title> (export previews), and those must never be touched.
    head = HEAD_END.search(text)
    if not head:
        return text, 0
    tags = list(TITLE_TAG.finditer(text[: head.start()]))
    if len(tags) <= 1:
        return text, 0
    out = text
    for m in reversed(tags[1:]):
        out = out[: m.start()] + out[m.end():]
    return out, len(tags) - 1


def fix_lang(text: str) -> tuple[str, int]:
    m = HTML_TAG.search(text)
    if not m or LANG_ATTR.search(m.group(1)):
        return text, 0
    return text[: m.start(1)] + ' lang="ar"' + m.group(1) + text[m.end(1):], 1


def fix_viewport(text: str) -> tuple[str, int]:
    if VIEWPORT.search(text):
        return text, 0
    head = HEAD_END.search(text)
    if not head:
        return text, 0
    return text[: head.start()] + '<meta name="viewport" content="width=device-width, initial-scale=1">\n' + text[head.start():], 1


def process(path: Path, rel: str, write: bool) -> dict | None:
    original = path.read_text(encoding="utf-8")
    text = original
    kinds: list[str] = []
    text, n = fix_duplicate_title(text)
    if n:
        kinds.append("duplicate-title")
    text, n = fix_title(text)
    if n:
        kinds.append("title")
    text, n = fix_h1(text)
    if n:
        kinds.append("h1")
    text, n = fix_img_alt(text)
    if n:
        kinds.append("img-alt")
    text, n = fix_canonical(text, rel)
    if n:
        kinds.append("canonical")
    text, n = fix_lang(text)
    if n:
        kinds.append("lang")
    text, n = fix_viewport(text)
    if n:
        kinds.append("viewport")
    if not kinds:
        return None
    if write and text != original:
        path.write_text(text, encoding="utf-8")
    return {"path": rel, "fixes": kinds}


def main() -> int:
    ap = argparse.ArgumentParser(description="Apply safe site fixes reported by site-steward")
    ap.add_argument("--write", action="store_true", help="write changes (default is a dry run)")
    args = ap.parse_args()

    scanned = 0
    changed: list[dict] = []
    for name in DIRS:
        folder = ROOT / name
        if not folder.is_dir():
            continue
        for path in sorted(folder.glob("*.html")):
            if path.name == "index.html":
                continue
            scanned += 1
            rel = f"{name}/{path.name}"
            try:
                result = process(path, rel, args.write)
            except UnicodeDecodeError:
                continue
            if result:
                changed.append(result)

    counts: dict[str, int] = {}
    for item in changed:
        for kind in item["fixes"]:
            counts[kind] = counts.get(kind, 0) + 1

    report = {
        "updated": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
        "mode": "write" if args.write else "dry-run",
        "files_scanned": scanned,
        "files_changed": len(changed),
        "fixes": counts,
        "files": changed[:200],
    }
    if args.write:
        OUT.write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(
        f"auto-fix ({report['mode']}): scanned={scanned} changed={len(changed)} "
        + " ".join(f"{k}={v}" for k, v in sorted(counts.items()))
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
