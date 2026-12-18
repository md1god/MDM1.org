#!/usr/bin/env python3
"""Remove advertising/tracker markup and enforce a conservative referrer policy in the deploy artifact."""
from __future__ import annotations

import argparse
import re
from concurrent.futures import ProcessPoolExecutor
from html.parser import HTMLParser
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
    r'(?:[a-z0-9-]+\.)*googleadservices\.com',
    r'(?:[a-z0-9-]+\.)*googletagservices\.com',
    r'(?:[a-z0-9-]+\.)*adservice\.google\.com',
    r'(?:[a-z0-9-]+\.)*adnxs\.com',
    r'(?:[a-z0-9-]+\.)*adsrvr\.org',
    r'(?:[a-z0-9-]+\.)*criteo\.com',
    r'(?:[a-z0-9-]+\.)*taboola\.com',
    r'(?:[a-z0-9-]+\.)*outbrain\.com',
    r'(?:[a-z0-9-]+\.)*amazon-adsystem\.com',
    r'(?:[a-z0-9-]+\.)*adroll\.com',
    r'(?:[a-z0-9-]+\.)*rubiconproject\.com',
    r'(?:[a-z0-9-]+\.)*pubmatic\.com',
    r'(?:[a-z0-9-]+\.)*openx\.net',
    r'(?:[a-z0-9-]+\.)*smartadserver\.com',
    r'(?:[a-z0-9-]+\.)*media\.net',
    r'(?:[a-z0-9-]+\.)*sovrn\.com',
    r'(?:[a-z0-9-]+\.)*lijit\.com',
    r'(?:[a-z0-9-]+\.)*casalemedia\.com',
    r'(?:[a-z0-9-]+\.)*bidswitch\.net',
    r'(?:[a-z0-9-]+\.)*quantserve\.com',
    r'(?:[a-z0-9-]+\.)*scorecardresearch\.com',
    r'(?:[a-z0-9-]+\.)*adform\.net',
    r'(?:[a-z0-9-]+\.)*applovin\.com',
    r'(?:[a-z0-9-]+\.)*inmobi\.com',
    r'(?:[a-z0-9-]+\.)*advertising\.com',
    r'(?:[a-z0-9-]+\.)*yieldmo\.com',
)
HOST_PATTERN = r'(?:' + '|'.join(TRACKER_HOSTS) + r')'
TRACKER_URL = re.compile(r'https?://' + HOST_PATTERN, re.I)
INLINE_TRACKER = re.compile(
    r'\b(?:adsbygoogle\s*=|gtag\s*\(|fbq\s*\(|clarity\s*\(|hj\s*\(|'
    r'mixpanel\.init\s*\(|amplitude\.init\s*\(|plausible\s*\(|'
    r'posthog\.init\s*\(|heap\.load\s*\()',
    re.I,
)
SAFE_REFERRER_POLICIES = {
    'no-referrer', 'same-origin', 'strict-origin',
    'strict-origin-when-cross-origin', 'origin', 'origin-when-cross-origin',
}
REFERRER_TAG = '<meta name="referrer" content="strict-origin-when-cross-origin">'
VOID_TAGS = {
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
    'link', 'meta', 'param', 'source', 'track', 'wbr',
}


def find_tracker_urls(source: str) -> list[str]:
    return sorted(set(match.group(0) for match in TRACKER_URL.finditer(source)))


class _PrivacyHTMLParser(HTMLParser):
    """HTML-aware scrubber: remove selected elements without regex-parsing HTML."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.parts: list[str] = []
        self.removed = 0
        self.referrer_seen = False
        self.referrer_added = False
        self.skip_tag: str | None = None
        self.skip_depth = 0
        self.script_start: str | None = None
        self.script_src = ''
        self.script_parts: list[str] = []
        self.svg_depth = 0   # >0 while inside <svg>, where `<tag/>` is real self-closing syntax

    @staticmethod
    def _attrs(attrs):
        return {str(key).lower(): (value or '') for key, value in attrs}

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        raw = self.get_starttag_text() or f'<{tag}>'
        values = self._attrs(attrs)

        if self.skip_tag:
            if tag == self.skip_tag:
                self.skip_depth += 1
            return

        if tag == 'svg':
            self.svg_depth += 1

        if tag == 'script':
            self.script_src = values.get('src', '')
            if TRACKER_URL.search(self.script_src):
                self.skip_tag = 'script'
                self.skip_depth = 1
                self.removed += 1
                return
            self.script_start = raw
            self.script_parts = []
            return

        if tag == 'meta':
            name = values.get('name', '').strip().lower()
            if name == 'google-adsense-account':
                self.removed += 1
                return
            if name == 'referrer':
                self.referrer_seen = True
                policy = values.get('content', '').strip().lower()
                if policy not in SAFE_REFERRER_POLICIES:
                    self.parts.append(REFERRER_TAG)
                    self.referrer_added = True
                else:
                    self.parts.append(raw)
                return

        # Inline CSS can fetch remote tracking pixels from any element.
        # Strip only the unsafe style attribute so visible page content survives.
        if TRACKER_URL.search(values.get('style', '')):
            raw = re.sub(
                r"""\sstyle\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)""",
                '',
                raw,
                flags=re.I,
            )

        if tag in {'iframe', 'img', 'source', 'audio', 'video', 'link', 'embed', 'object'}:
            # Check both immediate and lazy-loading attributes. Several page
            # components assign data-src/data-lazy-src to src after JS runs;
            # checking src alone would let a tracker load after hydration.
            network_attrs = (
                'src', 'href', 'data', 'poster', 'srcset', 'imagesrcset',
                'data-src', 'data-href', 'data-lazy-src', 'data-original',
                'data-url', 'background', 'style', 'xlink:href',
            )
            targets = (values.get(name, '') for name in network_attrs)
            if any(TRACKER_URL.search(target) for target in targets):
                self.removed += 1
                if tag not in VOID_TAGS:
                    self.skip_tag = tag
                    self.skip_depth = 1
                return

        if tag == 'ins' and 'adsbygoogle' in values.get('class', '').lower().split():
            self.skip_tag = 'ins'
            self.skip_depth = 1
            self.removed += 1
            return

        self.parts.append(raw)

    def handle_startendtag(self, tag, attrs):
        tag = tag.lower()
        inside_svg = self.svg_depth > 0 and tag != 'svg'
        self.handle_starttag(tag, attrs)
        # Inside <svg>, `<circle .../>` is already complete. Adding `</circle>` mangled inline SVG art
        # (e.g. the pyramids backdrop of the racing game). Skipped (removed) elements still need their end handled.
        if tag in VOID_TAGS or (inside_svg and not self.skip_tag and self.script_start is None):
            return
        self.handle_endtag(tag)

    def handle_endtag(self, tag):
        tag = tag.lower()
        if self.skip_tag:
            if tag == self.skip_tag:
                self.skip_depth -= 1
                if self.skip_depth <= 0:
                    self.skip_tag = None
                    self.skip_depth = 0
            return

        if tag == 'svg' and self.svg_depth > 0:
            self.svg_depth -= 1

        if tag == 'script' and self.script_start is not None:
            body = ''.join(self.script_parts)
            if TRACKER_URL.search(self.script_src) or TRACKER_URL.search(body) or INLINE_TRACKER.search(body):
                self.removed += 1
            else:
                self.parts.extend((self.script_start, body, '</script>'))
            self.script_start = None
            self.script_src = ''
            self.script_parts = []
            return

        if tag == 'head' and not self.referrer_seen:
            self.parts.append(REFERRER_TAG)
            self.referrer_seen = True
            self.referrer_added = True

        self.parts.append(f'</{tag}>')

    def handle_data(self, data):
        if self.skip_tag:
            return
        if self.script_start is not None:
            self.script_parts.append(data)
        else:
            self.parts.append(data)

    def handle_entityref(self, name):
        value = f'&{name};'
        if self.skip_tag:
            return
        if self.script_start is not None:
            self.script_parts.append(value)
        else:
            self.parts.append(value)

    def handle_charref(self, name):
        value = f'&#{name};'
        if self.skip_tag:
            return
        if self.script_start is not None:
            self.script_parts.append(value)
        else:
            self.parts.append(value)

    def handle_comment(self, data):
        if not self.skip_tag and self.script_start is None:
            self.parts.append(f'<!--{data}-->')

    def handle_decl(self, decl):
        if not self.skip_tag and self.script_start is None:
            self.parts.append(f'<!{decl}>')

    def handle_pi(self, data):
        if not self.skip_tag and self.script_start is None:
            self.parts.append(f'<?{data}>')

    def unknown_decl(self, data):
        if not self.skip_tag and self.script_start is None:
            self.parts.append(f'<![{data}]>')


def scrub_html(source: str) -> tuple[str, int, bool]:
    parser = _PrivacyHTMLParser()
    parser.feed(source)
    parser.close()
    # Preserve an unfinished script rather than silently dropping page content.
    if parser.script_start is not None:
        parser.parts.extend((parser.script_start, ''.join(parser.script_parts)))
    return ''.join(parser.parts), parser.removed, parser.referrer_added


def iter_html_files(root: Path):
    return (
        path for path in root.rglob('*')
        if path.is_file() and path.suffix.lower() in {'.html', '.htm'}
    )


def scrub_file(path: Path) -> tuple[bool, int, bool]:
    source = path.read_text(encoding='utf-8', errors='replace')
    cleaned, removed_count, added = scrub_html(source)
    if cleaned != source:
        path.write_text(cleaned, encoding='utf-8')
    return cleaned != source, removed_count, added


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, required=True)
    root = parser.parse_args().root
    if not root.is_dir():
        raise SystemExit(f'HTML root does not exist: {root}')

    changed = removed = referrer_added = 0
    with ProcessPoolExecutor() as pool:
        for was_changed, removed_count, added in pool.map(scrub_file, iter_html_files(root), chunksize=64):
            changed += int(was_changed)
            removed += removed_count
            referrer_added += int(added)

    residuals = []
    for suffix in ('.js', '.mjs', '.cjs', '.css', '.json', '.webmanifest', '.xml', '.svg', '.map'):
        for path in root.rglob('*' + suffix):
            source = path.read_text(encoding='utf-8', errors='replace')
            if find_tracker_urls(source):
                residuals.append(path.relative_to(root).as_posix())
    if residuals:
        raise SystemExit('Known tracker URLs remain in executable/config assets: ' + ', '.join(residuals[:30]))

    print(
        f'Privacy scrub: changed {changed} HTML files; removed {removed} ad/tracker elements; '
        f'added {referrer_added} referrer policies; executable/config asset audit passed.'
    )
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
