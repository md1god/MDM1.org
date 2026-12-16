#!/usr/bin/env python3
"""Append one honest row to the shift memory table in docs/shift/goals.md.

Called at the end of every night shift (see .github/workflows/office-night-shift.yml).
It only edits the "السجل" table and the "آخر تحديث" date; everything else is left alone.
No network, no secrets: the report comes from the agent's own text file.
"""
import argparse
import datetime as dt
import os
import re
import sys

GOALS = "docs/shift/goals.md"
MAX_ROWS = 7
HEADER = "| التاريخ | المناوبة | ما حدث | ما نجح | ما فشل / التالي |"


def cell(text, limit=160):
    """One markdown table cell: no pipes, no newlines, bounded length."""
    t = re.sub(r"\s+", " ", str(text or "")).strip().replace("|", "/")
    return t[:limit] if len(t) > limit else t


def first_line(report_text):
    for line in str(report_text or "").splitlines():
        line = re.sub(r"^#+\s*", "", line).strip()
        if line:
            return line
    return ""


def update(text, role, result, url="", report="", worked="", nxt="", today=None):
    """Return (new_text, inserted_row). Pure: tested in tests/shift_metrics_test.py."""
    day = today or dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    text = re.sub(r"آخر تحديث: \d{4}-\d{2}-\d{2}", "آخر تحديث: " + day, text, count=1)
    what = result or "مناوبة"
    detail = first_line(report)
    if detail and detail not in what:
        what = f"{what} — {detail}"
    row = "| {} | {} | {} | {} | {} |".format(
        day, cell(role, 20), cell(what), cell(worked or "انظر report.md"),
        cell(nxt or (("PR: " + url) if url else "انظر report.md")))

    lines = text.splitlines()
    try:
        start = lines.index(HEADER)
    except ValueError:
        return text, ""
    # header, separator, then data rows until the first non-table line
    insert_at = start + 2
    end = insert_at
    while end < len(lines) and lines[end].startswith("|"):
        end += 1
    rows = [row] + lines[insert_at:end]
    rows = rows[:MAX_ROWS]
    new_lines = lines[:insert_at] + rows + lines[end:]
    return "\n".join(new_lines) + ("\n" if text.endswith("\n") else ""), row


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--role", required=True)
    ap.add_argument("--result", default="")
    ap.add_argument("--url", default="")
    ap.add_argument("--report", default="")
    ap.add_argument("--worked", default="")
    ap.add_argument("--next", default="")
    args = ap.parse_args(argv)
    if not os.path.exists(GOALS):
        print("no goals.md")
        return 0
    report = ""
    if args.report and os.path.exists(args.report):
        report = open(args.report, encoding="utf-8", errors="replace").read()
    text = open(GOALS, encoding="utf-8").read()
    new_text, row = update(text, args.role, args.result, args.url, report, args.worked, args.next)
    if not row:
        print("goals table not found; nothing written")
        return 1
    open(GOALS, "w", encoding="utf-8", newline="\n").write(new_text)
    print("logged:", row)
    return 0


if __name__ == "__main__":
    sys.exit(main())
