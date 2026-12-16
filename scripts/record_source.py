#!/usr/bin/env python3
"""Write the PRIVATE source record for one built app/tool.

The record lives only in docs/shift/sources/ (docs/ is never deployed to
the public site) and is committed on the shift/log branch or alongside
the publishing PR. It is never rendered into any public page.

Usage: python3 scripts/record_source.py --app-json <spec.json> [--out-dir docs/shift/sources]
       python3 scripts/record_source.py --slug X --source-url U --license MIT --statement "..."
"""
import argparse
import datetime as dt
import json
import os
import re
import sys


def record_for(spec):
    slug = re.sub(r"[^a-z0-9-]", "-", str(spec.get("slug") or "unknown").lower()).strip("-") or "unknown"
    lines = [
        "# سجل مصدر خاص — غير منشور",
        "",
        "- التاريخ: " + dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d"),
        "- المنتج المبني: " + str(spec.get("slug") or ""),
        "- العنوان: " + str(spec.get("title") or ""),
        "- رابط المصدر الملهم (إن وجد): " + (str(spec.get("source_url") or "") or "— (لا مصدر؛ فكرة أصلية)"),
        "- الترخيص: " + (str(spec.get("source_license") or "") or "—"),
        "- إثبات الأصلية: " + str(spec.get("originality_statement") or "").strip(),
        "",
        "ملاحظة: هذا الملف سجل داخلي للمحاسبة والحقوق فقط. لا يُنشر على الموقع ولا يُربط من أي صفحة عامة.",
        "",
    ]
    return slug, "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--app-json", default="")
    ap.add_argument("--slug", default="")
    ap.add_argument("--source-url", default="")
    ap.add_argument("--license", default="")
    ap.add_argument("--statement", default="")
    ap.add_argument("--out-dir", default="docs/shift/sources")
    args = ap.parse_args(argv)
    spec = {}
    if args.app_json:
        spec = json.load(open(args.app_json, encoding="utf-8"))
    spec.setdefault("slug", args.slug)
    if args.source_url:
        spec["source_url"] = args.source_url
    if args.license:
        spec["source_license"] = args.license
    if args.statement:
        spec["originality_statement"] = args.statement
    slug, text = record_for(spec)
    os.makedirs(args.out_dir, exist_ok=True)
    out = os.path.join(args.out_dir, slug + ".md")
    open(out, "w", encoding="utf-8", newline="\n").write(text)
    print("source record:", out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
