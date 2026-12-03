#!/usr/bin/env python3
"""Remove advertising markup from the deploy artifact without changing source content."""
from __future__ import annotations
import argparse
import re
from pathlib import Path

AD_SCRIPT = re.compile(
    r'<script\\b(?=[^>]*https?://(?:pagead2\\.googlesyndication\\.com|googleads\\.g\\.doubleclick\\.net|tpc\\.googlesyndication\\.com))[^>]*>\\s*</script\\s*>',
    re.I | re.S,
)
AD_META = re.compile(r'<meta\\s+name=["\\']google-adsense-account["\\'][^>]*>\\s*', re.I)
AD_SLOT = re.compile(r'<ins\\b[^>]*class=["\\'][^"\\']*adsbygoogle[^"\\']*["\\'][^>]*>.*?</ins\\s*>', re.I | re.S)
AD_PUSH = re.compile(r'<script\\b[^>]*>\\s*\\(adsbygoogle\\s*=.*?</script\\s*>', re.I | re.S)

def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, required=True)
    root = parser.parse_args().root
    if not root.is_dir():
        raise SystemExit(f'HTML root does not exist: {root}')
    changed = 0
    for path in root.rglob('*.html'):
        source = path.read_text(encoding='utf-8', errors='replace')
        cleaned = AD_PUSH.sub('', AD_SLOT.sub('', AD_META.sub('', AD_SCRIPT.sub('', source))))
        if cleaned != source:
            path.write_text(cleaned, encoding='utf-8')
            changed += 1
    print(f'Advertising markup removed from {changed} HTML files.')
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
