#!/usr/bin/env python3
"""Inject the shared contact/social bar into every public HTML page.

The bar (emails + official social links) is static HTML inserted before
</body> with the shared stylesheet /css/contact-bar.css linked from <head>,
so it renders without JavaScript on every public page. The private Office
app (/office/) is excluded: it is a tool shell with its own UI.

Idempotent: pages already carrying `data-mdm1-contact-bar` are skipped.
Re-run after any page regeneration (catalog / intl / trend / academy
builders) so freshly generated pages keep the bar:

    py scripts/inject_contact_bar.py            # inject everywhere
    py scripts/inject_contact_bar.py --check    # report missing count (CI)

Exit code with --check is 1 when any injectable page is missing the bar.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# office/: private app shell. Explorer/: separate app with its own UI bundle
# and test-gated mirror of the office runtime; injecting the marketing bar
# there would break its layout checks, so it stays excluded until its
# standalone mirror is deliberately re-synced.
EXCLUDE_DIRS = {'office', 'Explorer', '.git', 'node_modules', '.wrangler'}
MARKER = 'data-mdm1-contact-bar'
CSS_HREF = '/css/contact-bar.css'

LINKS = [
    ('✉️ info@mdm1.org', 'mailto:info@mdm1.org', 'بريدنا على MDM1'),
    ('✉️ info@md1usd.com', 'mailto:info@md1usd.com', 'بريدنا على MD1USD'),
    ('𝕏 إكس', 'https://x.com/MDm111000000', 'حسابنا على إكس'),
    ('📘 فيسبوك', 'https://www.facebook.com/profile.php?id=61591437517455', 'صفحتنا على فيسبوك'),
    ('📸 إنستجرام', 'https://www.instagram.com/dido5999999/', 'حسابنا على إنستجرام'),
    ('🧵 ثريدز', 'https://www.threads.com/@dido5999999', 'حسابنا على ثريدز'),
    ('✈️ تيليجرام', 'https://t.me/Mdm111000000', 'قناتنا على تيليجرام'),
    ('▶️ يوتيوب', 'https://youtube.com/@md-m1', 'قناتنا على يوتيوب'),
    ('🎵 تيك توك', 'https://www.tiktok.com/@md1usd', 'حسابنا على تيك توك'),
    ('💬 ديسكورد', 'https://discord.gg/ZmGBApH48', 'مجتمعنا على ديسكورد'),
    ('📌 بنترست', 'https://www.pinterest.com/dido599999/', 'حسابنا على بنترست'),
    ('👽 ريديت', 'https://www.reddit.com/user/mdm111000000/', 'حسابنا على ريديت'),
    ('🐙 جيت هب', 'https://github.com/md1god/MDM1.org', 'مستودعنا على جيت هب'),
]

NAV_HTML = (
    '<nav class="mdm1-contact-bar" data-mdm1-contact-bar aria-label="تواصل معنا">'
    '<span class="mdm1-contact-title">تواصل معنا:</span>'
    + ''.join(
        ' <a href="%s" target="_blank" rel="noopener noreferrer" aria-label="%s">%s</a>' % (url, label, text)
        for text, url, label in LINKS
    )
    + '</nav>'
)
CSS_LINK = '<link rel="stylesheet" href="%s">' % CSS_HREF


def iter_html_files():
    for path in sorted(ROOT.rglob('*.html')):
        rel = path.relative_to(ROOT)
        if any(part in EXCLUDE_DIRS for part in rel.parts):
            continue
        yield path


def process(path, check_only=False):
    """Return 'injected' | 'present' | 'no-body' | 'checked-missing'."""
    raw = path.read_bytes()
    text = raw.decode('utf-8', errors='surrogateescape')
    if MARKER in text:
        return 'present'
    body = list(re.finditer(r'</body\s*>', text, re.I))
    if not body:
        return 'no-body'
    if check_only:
        return 'checked-missing'
    if CSS_HREF not in text:
        head = list(re.finditer(r'</head\s*>', text, re.I))
        if head:
            at = head[0].start()
            text = text[:at] + CSS_LINK + '\n' + text[at:]
        else:
            text = text.replace('</body>', CSS_LINK + NAV_HTML + '</body>', 1) if '</body>' in text else text
            path.write_bytes(text.encode('utf-8', errors='surrogateescape'))
            return 'injected'
    # re-find body end after possible head insertion
    bodies = list(re.finditer(r'</body\s*>', text, re.I))
    at = bodies[-1].start()
    text = text[:at] + NAV_HTML + '\n' + text[at:]
    path.write_bytes(text.encode('utf-8', errors='surrogateescape'))
    return 'injected'


def main():
    check_only = '--check' in sys.argv[1:]
    counts = {'injected': 0, 'present': 0, 'no-body': 0, 'checked-missing': 0}
    missing = []
    for path in iter_html_files():
        result = process(path, check_only=check_only)
        counts[result] = counts.get(result, 0) + 1
        if result in ('checked-missing', 'no-body'):
            missing.append(str(path.relative_to(ROOT)))
    print('contact-bar:', counts)
    for rel in missing[:30]:
        print('  missing:', rel)
    if check_only and counts.get('checked-missing', 0):
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
