#!/usr/bin/env python3
"""Site steward ("مدير الموقع"): a daily, evidence-based health check of mdm1.org run by Actions.

Deterministic checks on the real files (no model needed): SEO basics and broken internal links on every app/tool page,
plus workflow failures on main in the last 24h. If a model is available it ranks the findings into a short fix plan;
otherwise the plain findings are still written. Output: data/site-steward.json (the Office app turns it into an approval).
It never edits the site: fixes go through normal reviewed changes.
"""
import datetime as dt
import html
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "site-steward.json"
SITE = "https://mdm1.org"
KEEP = 20


def pages():
    out = []
    for name in ("sitemap-apps.xml", "sitemap-tools.xml"):
        f = ROOT / name
        if f.exists():
            for u in re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", f.read_text(encoding="utf-8")):
                if u.startswith(SITE + "/") and u.endswith(".html"):
                    p = ROOT / u[len(SITE) + 1:]
                    if p.is_file():
                        out.append((u, p))
    return out


def check_page(url, path):
    raw = path.read_text(encoding="utf-8", errors="replace")
    issues = []
    m = re.search(r"<title>(.*?)</title>", raw, re.S | re.I)
    t = html.unescape(m.group(1)).strip() if m else ""
    if not t:
        issues.append("no-title")
    elif len(t) > 70:
        issues.append("title-too-long")
    d = re.search(r'<meta[^>]+name=["\']description["\'][^>]+content=["\']([^"\']*)', raw, re.I)
    if not d or len(d.group(1).strip()) < 70:
        issues.append("description-missing-or-short")
    if len(re.findall(r"<h1[\s>]", raw, re.I)) != 1:
        issues.append("h1-count")
    if not re.search(r'rel=["\']canonical["\']', raw, re.I):
        issues.append("no-canonical")
    if re.search(r"<img\b(?![^>]*\balt=)[^>]*>", raw, re.I):
        issues.append("img-without-alt")
    for href in set(re.findall(r'href=["\'](/[^"\'#?]*)["\']', raw)):
        target = ROOT / href.lstrip("/")
        if href.endswith("/"):
            target = target / "index.html"
        if href != "/" and not target.exists() and not (target.parent / (target.name + ".html")).exists():
            issues.append("broken-link:" + href[:80])
    return issues


def failed_runs():
    tok, repo = os.environ.get("GITHUB_TOKEN"), os.environ.get("GITHUB_REPOSITORY", "md1god/MDM1.org")
    if not tok:
        return []
    since = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%SZ")
    try:
        req = urllib.request.Request(f"https://api.github.com/repos/{repo}/actions/runs?branch=main&status=failure&created=>{since}&per_page=30",
                                     headers={"Authorization": "Bearer " + tok, "Accept": "application/vnd.github+json"})
        data = json.load(urllib.request.urlopen(req, timeout=30))
        return sorted({r["name"] for r in data.get("workflow_runs", [])})
    except Exception:  # noqa: BLE001
        return []


def summarize(per_page, runs):
    kinds = {}
    for url, issues in per_page.items():
        for i in issues:
            k = i.split(":")[0]
            kinds.setdefault(k, []).append(url if ":" not in i else url + " → " + i.split(":", 1)[1])
    findings = [{"kind": k, "count": len(v), "examples": v[:3]} for k, v in sorted(kinds.items(), key=lambda kv: -len(kv[1]))]
    if runs:
        findings.insert(0, {"kind": "failed-workflows-24h", "count": len(runs), "examples": runs[:3]})
    return findings


def plan_with_model(findings, total):
    if os.environ.get('STEWARD_NO_MODEL') == '1':
        return []
    try:
        sys.path.insert(0, str(ROOT / "scripts"))
        import llm  # noqa: E402
        prompt = ("أنت مدير موقع. هذه نتائج فحص حقيقي لـ %d صفحة في mdm1.org (لا تخترع غيرها):\n%s\n\n"
                  "اكتب خطة إصلاح من 3 إلى 5 بنود مرتبة بالأولوية، كل بند: ماذا يُصلح، لماذا يهم الزوار/محركات البحث، وكيف (سطر واحد). "
                  "أعد JSON فقط: {\"plan\":[{\"title\":\"\",\"why\":\"\",\"how\":\"\"}]}") % (total, json.dumps(findings, ensure_ascii=False)[:3500])
        obj = llm.chat_json(prompt, max_tokens=1500, temperature=0.3)
        plan = [p for p in (obj.get("plan") or []) if isinstance(p, dict) and p.get("title")]
        return [{k: str(p.get(k, ""))[:300] for k in ("title", "why", "how")} for p in plan[:5]]
    except Exception as e:  # noqa: BLE001
        print("::warning::no model plan:", type(e).__name__)
        return []


def main():
    ps = pages()
    per_page = {u: check_page(u, p) for u, p in ps}
    per_page = {u: i for u, i in per_page.items() if i}
    findings = summarize(per_page, failed_runs())
    now = dt.datetime.now(dt.timezone.utc)
    item = {"id": now.strftime("%Y%m%d"), "at": now.isoformat(timespec="seconds"), "pages_checked": len(ps),
            "pages_with_issues": len(per_page), "findings": findings, "plan": plan_with_model(findings, len(ps)) if findings else []}
    data = {"items": []}
    if OUT.exists():
        try:
            data = json.loads(OUT.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            pass
    items = [i for i in data.get("items", []) if i.get("id") != item["id"]] + [item]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"updated": item["at"], "items": items[-KEEP:]}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("checked", len(ps), "pages;", len(per_page), "with issues;", [f["kind"] + "=" + str(f["count"]) for f in findings])
    return 0


if __name__ == "__main__":
    sys.exit(main())
