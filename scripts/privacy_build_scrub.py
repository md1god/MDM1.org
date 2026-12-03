#!/usr/bin/env python3
"""Remove ad/tracker markup and apply a conservative referrer policy to deploy HTML."""
from __future__ import annotations
import argparse
import re
from pathlib import Path

TRACKER_HOSTS = (
    r'(?:[a-z0-9-]+\.)*googlesyndication\.com',
    r'(?:[a-z0-9-]+\.)*doubleclick\.net',
    r'(?:[a-z0-9-]+\.)*googletagmanager\.com',
    r'(?:[a-z0-9-]+\.)*google-analytics\.com',
    r'(?:[a-z0-9-]+\.)*static\.cloudflareinsights\.com',
    r'(?:[a-z0-9-]+\.)*clarity\.ms',
    r'(?:[a-z0-9-]+\.)*hotjar\.com',
    r'(?:[a-z0-9-]+\.)*segment\.com',
    r'(?:[a-z0-9-]+\.)*mixpanel\.com',
    r'(?:[a-z0-9-]+\.)*amplitude\.com',
    r'(?:[a-z0-9-]+\.)*plausible\.io',
    r'(?:[a-z0-9-]+\.)*connect\.facebook\.net',
    r'(?:[a-z0-9-]+\.)*analytics\.tiktok\.com',
    r'(?:[a-z0-9-]+\.)*snap\.licdn\.com',
    r'(?:[a-z0-9-]+\.)*static\.ads-twitter\.com',
)
HOST_PATTERN = r'(?:' + '|'.join(TRACKER_HOSTS) + r')'
TRACKER_SCRIPT = re.compile(
    r'<script\b(?=[^>]*https?://' + HOST_PATTERN + r')[^>]*>\s*</\s*script\s*>',
    re.I | re.S,
)
TRACKER_PIXEL = re.compile(
    r'<img\b(?=[^>]*https?://' + r'(?:' + r'|'.join((
        r'(?:[a-z0-9-]+\.)*doubleclick\.net',
        r'(?:[a-z0-9-]+\.)*google-analytics\.com',
        r'(?:[a-z0-9-]+\.)*facebook\.com/tr',
        r'(?:[a-z0-9-]+\.)*clarity\.ms',
    )) + r'))[^>]*>',
    re.I | re.S,
)
TRACKER_INLINE = re.compile(
    r'<script\b[^>]*>(?:(?!</\s*script\s*>).)*(?:'
    r'\bgtag\s*\(|\bfbq\s*\(|\bclarity\s*\(|\bhj\s*\(|'
    r'\bmixpanel\.init\s*\(|\bamplitude\.init\s*\(|'
    r'\bplausible\s*\(|\bposthog\.init\s*\(|\bheap\.load\s*\('
    r')(?:(?!</\s*script\s*>).)*</\s*script\s*>',
    re.I | re.S,
)
ADS_META = re.compile(r'<meta\s+name=["\']google-adsense-account["\'][^>]*>\s*', re.I)
ADS_SLOT = re.compile(r'<ins\b[^>]*class=["\'][^"\']*adsbygoogle[^"\']*["\'][^>]*>.*?</\s*ins\s*>', re.I | re.S)
ADS_PUSH = re.compile(r'<script\b[^>]*>\s*\(adsbygoogle\s*=.*?</\s*script\s*>', re.I | re.S)
REFERRER_META_TAG = re.compile(r'<meta\s+name=["\']referrer["\'][^>]*>', re.I)
REFERRER_CONTENT = re.compile(r'content=["\']([^"\']+)["\']', re.I)
SAFE_REFERRER_POLICIES = {'no-referrer', 'same-origin', 'strict-origin', 'strict-origin-when-cross-origin', 'origin', 'origin-when-cross-origin'}
REFERRER_TAG = '<meta name="referrer" content="strict-origin-when-cross-origin">'
TRACKER_URL = re.compile(r'https?://' + HOST_PATTERN, re.I)

def find_tracker_urls(source: str) -> list[str]:
    return sorted(set(match.group(0) for match in TRACKER_URL.finditer(source)))

def iter_html_files(root: Path):
    return (path for path in root.rglob('*') if path.is_file() and path.suffix.lower() in {'.html', '.htm'})

def scrub_html(source: str) -> tuple[str, int, bool]:
    cleaned = source
    removed = 0
    for pattern in (TRACKER_SCRIPT, TRACKER_PIXEL, TRACKER_INLINE, ADS_META, ADS_SLOT, ADS_PUSH):
        cleaned, count = pattern.subn('', cleaned)
        removed += count
    added_referrer = False
    existing = REFERRER_META_TAG.search(cleaned)
    if existing:
        content = REFERRER_CONTENT.search(existing.group(0))
        policy = content.group(1).strip().lower() if content else ''
        if policy not in SAFE_REFERRER_POLICIES:
            cleaned = cleaned[:existing.start()] + REFERRER_TAG + cleaned[existing.end():]
            added_referrer = True
    else:
        cleaned, count = re.subn(r'</head\s*>', REFERRER_TAG + '\n</head>', cleaned, count=1, flags=re.I)
        added_referrer = count == 1
    return cleaned, removed, added_referrer

def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, required=True)
    root = parser.parse_args().root
    if not root.is_dir():
        raise SystemExit(f'HTML root does not exist: {root}')
    changed = removed = referrer_added = 0
    for path in iter_html_files(root):
        source = path.read_text(encoding='utf-8', errors='replace')
        cleaned, removed_count, added = scrub_html(source)
        removed += removed_count
        referrer_added += int(added)
        if cleaned != source:
            path.write_text(cleaned, encoding='utf-8')
            changed += 1
    residuals = []
    for suffix in ('.js', '.mjs', '.cjs', '.css', '.json', '.webmanifest', '.xml'):
        for path in root.rglob('*' + suffix):
            source = path.read_text(encoding='utf-8', errors='replace')
            if find_tracker_urls(source):
                residuals.append(path.relative_to(root).as_posix())
    if residuals:
        raise SystemExit('Known tracker URLs remain in executable assets: ' + ', '.join(residuals[:30]))
    print(f'Privacy scrub: changed {changed} HTML files; removed {removed} tracker/ad elements; added {referrer_added} referrer policies; executable asset audit passed.')
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
