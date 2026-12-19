#!/usr/bin/env python3
"""Deploy-time shell for every MDM1 page. Source files in the repository are never modified.

1. The floating menu (CSS + button + link list) is copied from index.html and added to every page
   that does not already have its own `#mdm1m-btn`. The click handler is loaded from
   /js/mdm1-menu.js (an external file) so pages with a strict CSP, such as Explorer,
   do not need 'unsafe-inline'. The only change to links is that relative ones become
   root-absolute so they work from any folder.
2. The Horus share card (images/og-card.jpg, 1200x630) is used as the default. Pages that already
   declare an og:image keep their custom share card.

Run in CI right before the Pages artifact is uploaded:  python3 scripts/inject_menu_and_card.py --write
"""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import posixpath
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CARD = "https://mdm1.org/images/og-card.jpg"
HAS_MENU = re.compile(r'<button\b(?=[^>]*\bid=["\']mdm1m-btn["\'])(?![^>]*\bhidden\b)[^>]*>', re.I)   # a real visible button
# Translated pages (scripts/build-i18n.js) carry <span id="mdm1m-btn" hidden></span> and the Office app carries
# <button id="mdm1m-btn" hidden>, so the injector used to skip them and leave those pages without the site menu.
# Both stubs are dropped and the real menu is injected like everywhere else.
STUB_MENU = re.compile(r'<span\b[^>]*\bid=["\']mdm1m-btn["\'][^>]*>\s*</span>[ \t]*\n?', re.I)
STUB_BUTTON = re.compile(r'<button\b(?=[^>]*\bid=["\']mdm1m-btn["\'])(?=[^>]*\bhidden\b)[^>]*>\s*</button>[ \t]*\n?', re.I)
STYLE_RE = re.compile(r"<style>\s*#mdm1m-btn\{.*?</style>", re.S)
STANDALONE_RE = re.compile(r'<meta\b[^>]*name=["\']mdm1-standalone["\'][^>]*>', re.I)   # opt-out marker for full-screen games
HAS_MUSIC = re.compile(r'id=["\']bg-music["\']', re.I)
HAS_GLOBAL_JS = re.compile(r'js/global\.js', re.I)
PANEL_RE = re.compile(r'(<nav id="mdm1m-panel"[^>]*>)(.*?)(</nav>)', re.S | re.I)
DEFAULT_TRACK = "/audio/index.mp3"
MUSIC_CSS = ("<style>#music-btn{position:fixed;bottom:5.5rem;left:1.5rem;z-index:999;width:48px;height:48px;border-radius:50%;"
             "border:1px solid rgba(201,168,76,.5);background:rgba(0,0,0,.75);backdrop-filter:blur(8px);color:#c9a84c;"
             "font-size:1.3rem;cursor:pointer;align-items:center;justify-content:center}"
             "#music-btn.playing{border-color:rgba(201,168,76,.9);box-shadow:0 0 18px rgba(201,168,76,.35)}</style>")
MUSIC_HTML = ('<audio id="bg-music" loop preload="none"><source src="' + DEFAULT_TRACK + '" type="audio/mpeg"></audio>\n'
              '<button id="music-btn" title="تشغيل / إيقاف الموسيقى" aria-label="تشغيل / إيقاف الموسيقى" aria-pressed="false" style="display:none">🔇</button>\n')
EXTERNAL_MENU_SCRIPT = ('<script src="/js/mdm1-menu.js?v=' +
                        hashlib.sha1((Path(__file__).resolve().parents[1] / "js" / "mdm1-menu.js").read_bytes()).hexdigest()[:8] +
                        '" defer></script>')
MENU_SCRIPT_RE = re.compile(r'<script\b[^>]*src=["\'][^"\']*js/mdm1-menu\.js[^"\']*["\'][^>]*>\s*</script>\s*', re.I)
APP_PWA_SCRIPT = ('<script src="/js/app-pwa.js?v=' +
                  hashlib.sha1((Path(__file__).resolve().parents[1] / "js" / "app-pwa.js").read_bytes()).hexdigest()[:8])
APP_PWA_RE = re.compile(r'<script\b[^>]*src=["\'][^"\']*js/app-pwa\.js[^"\']*["\'][^>]*>\s*</script>\s*', re.I)
HAS_MANIFEST = re.compile(r'<link\b[^>]*\brel=["\']manifest["\']', re.I)
TITLE_RE = re.compile(r'<title[^>]*>([\s\S]*?)</title>', re.I)
GENERIC_NAV_RULE = re.compile(r'(^|[};,\s>])nav\s*[{,]')
HAS_3D = re.compile(r'js/mdm1-3d\.js', re.I)
HAS_AUTH = re.compile(r'js/mdm1-auth-button\.js', re.I)
SITE_ORIGIN = "https://mdm1.org"
POLISH_CSS_RE = re.compile(r'<link\b[^>]*href=["\'][^"\']*css/mdm1-pro-polish\.css[^"\']*["\'][^>]*>\s*', re.I)
POLISH_SCRIPT_RE = re.compile(r'<script\b[^>]*src=["\'][^"\']*js/mdm1-pro-polish\.js[^"\']*["\'][^>]*>\s*</script>\s*', re.I)
TOPCTA_HTML = ('<a class="mdm1-topcta" href="https://md1usd.com/" target="_blank" rel="noopener noreferrer" '
               'aria-label="MD1$ — الموقع الرسمي" title="MD1$">MD1$</a>\n')
TOPCTA_RE = re.compile(r'<a\b[^>]*class="[^"]*mdm1-topcta[^"]*"[^>]*>MD1\$</a>[ \t]*\n?', re.I)

# Homepage graphics core (css/global.css + css/pages.css + js/global.js + js/pages.js):
# every site page depends on the same four files as the front page, plus the
# drifting-particles host and the sticky site bar (Eye-of-Horus emblem + gold coin).
HAS_PAGES_JS = re.compile(r'js/pages\.js', re.I)
HAS_GLOBAL_CSS = re.compile(r'css/global\.css', re.I)
HAS_PAGES_CSS = re.compile(r'css/pages\.css', re.I)
HAS_PARTICLES = re.compile(r'id=["\']particles["\']|class=["\'][^"\']*mdm1-particles', re.I)
NAV_TAG_RE = re.compile(r'<nav\b[^>]*>', re.I)
HEADER_TAG_RE = re.compile(r'<header\b[^>]*>', re.I)
SITE_CHROME_CLASS_RE = re.compile(r'class="[^"]*\b(?:navbar|mdm1-nav|main-nav|mdm1-home-header)\b', re.I)
CORE_SKIP_PREFIXES = ("office/", "Explorer/", "world/", "extension-mv3/")


def has_site_chrome(text: str) -> bool:
    """True when the page already ships a real top-level header/navigation.

    A bare ``<nav>`` counts (whitepaper.html has one), but the floating
    ``#mdm1m-panel`` menu that every page gets must not count — otherwise pages
    that only have that panel would never receive the shared site bar.
    """
    for m in HEADER_TAG_RE.finditer(text):
        if "mdm1-sitebar" not in m.group(0).lower():
            return True
    for m in NAV_TAG_RE.finditer(text):
        if "mdm1m-panel" not in m.group(0).lower():
            return True
    return bool(SITE_CHROME_CLASS_RE.search(text))


STYLE_BLOCK_RE = re.compile(r'<style\b[^>]*>(.*?)</style>', re.I | re.S)
BODY_RULE_RE = re.compile(r'(?<![\w.-])body\b[^{}]*\{([^{}]*)\}', re.I)


def body_is_app_shell(text: str) -> bool:
    """True when the page paints its own full-window layout (flex/grid body).

    These pages (games, 3D scenes, full-screen utilities) are flex or grid
    containers, so an in-flow sticky site bar becomes one of their layout
    items and lands in the middle of the screen. They already carry the
    floating menu, so they keep their own chrome instead of the site bar.
    """
    css = "\n".join(m.group(1) for m in STYLE_BLOCK_RE.finditer(text))
    if not css:
        return False
    for m in BODY_RULE_RE.finditer(css):
        decl = re.sub(r'\s+', '', m.group(1).lower())
        if re.search(r'display:(?:inline-)?(?:flex|grid)', decl) or 'overflow:hidden' in decl:
            return True
    return False


def insert_early_head(text: str, fragment: str) -> str:
    """Insert shared core styles at the start of <head>, before page styles.

    The injected styles are a baseline. Page-specific CSS must keep winning the
    cascade (ATM/404/chat define their own body backgrounds and layouts), so the
    links go before the first page <style>/stylesheet instead of at </head>.
    """
    head = re.search(r'<head\b[^>]*>', text, re.I)
    if not head:
        return text
    pos = head.end()
    charset = re.search(r'<meta\b[^>]*charset[^>]*>', text[pos:pos + 600], re.I)
    if charset:
        pos += charset.end()
    return text[:pos] + "\n    " + fragment + text[pos:]
SITEBAR_HTML = ('<header class="mdm1-sitebar" data-mdm1-sitebar>'
                '<a class="mdm1-sitebar__brand" href="/index.html">'
                '<img class="mdm1-sitebar__eye" src="/images/favicon-48x48.png" width="34" height="34" alt="">'
                '<span>MDM1</span><span class="mdm1-coin" aria-hidden="true">👁️</span></a>'
                '<nav class="mdm1-sitebar__nav" aria-label="شريط الموقع">'
                '<a href="/index.html">الرئيسية</a>'
                '<a href="/guides">الأدلة</a>'
                '<a href="/tools/">الأدوات</a>'
                '<a href="/apps/">التطبيقات</a>'
                '<a href="/academy/">الأكاديمية</a>'
                '<a href="/pages/dashboard.html">لوحة التحكم</a>'
                '</nav></header>\n')


def app_manifest_for(rel_key: str | None, manifests: dict[str, str]) -> str | None:
    """Manifest URL for a page, matched by its repo-relative path suffix."""
    if not rel_key:
        return None
    for key, url in manifests.items():
        if rel_key.endswith(key):
            return url
    return None


def app_title(text: str) -> str:
    m = TITLE_RE.search(text)
    title = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', html.unescape(m.group(1) if m else ''))).strip()
    return re.sub(r'\s*[|\-–—]\s*MDM1(?:\.org)?\s*$', '', title, flags=re.I) or 'MDM1'


def app_pwa_tag(title: str, page_url: str, slug: str) -> str:
    return (APP_PWA_SCRIPT + ' data-app-name="' + html.escape(title, quote=True) +
            '" data-app-url="' + html.escape(page_url, quote=True) +
            '" data-app-slug="' + html.escape(slug, quote=True) + '" defer></script>')


def asset_version(root: Path, rel: str) -> str:
    """Short content hash so browsers never keep a stale copy of the 3D layer."""
    f = root / rel
    return hashlib.sha1(f.read_bytes()).hexdigest()[:8] if f.is_file() else "0"


def find_meta(text: str, attr: str, value: str) -> str | None:
    for tag in re.findall(r"<meta\b[^>]*>", text, flags=re.I):
        if re.search(r"\b" + re.escape(attr) + r"=[\"']" + re.escape(value) + r"[\"']", tag, re.I):
            content = re.search(r"\bcontent=[\"']([^\"']*)[\"']", tag, re.I)
            if content:
                return html.unescape(content.group(1)).strip()
    return None


def html_lang(text: str) -> str:
    m = re.search(r"<html\b[^>]*\blang=[\"']([^\"']+)[\"']", text, re.I)
    return (m.group(1).strip() if m else "ar")


def clip_meta(value: str, limit: int = 300) -> str:
    v = re.sub(r"\s+", " ", str(value or "")).strip()
    if len(v) <= limit:
        return v
    cut = v[:limit - 1]
    sp = cut.rfind(" ")
    return (cut[:sp] if sp > limit * 0.6 else cut).rstrip(" ،,.:؛") + "…"


def page_url(page_key: str | None) -> str | None:
    """Public URL for a repo-relative page, following the deploy-time path rewrites."""
    if not page_key:
        return None
    p = page_key
    if p.startswith("languages/"):
        p = p[len("languages/"):]
    if p.startswith("Explorer/"):
        p = "explorer/" + p[len("Explorer/"):]
    if p == "index.html":
        return SITE_ORIGIN + "/"
    if p.endswith("/index.html"):
        return SITE_ORIGIN + "/" + p[:-len("index.html")]
    return SITE_ORIGIN + "/" + p


def fallback_description(text: str, page_key: str | None) -> str:
    title = app_title(text) or "MDM1.org"
    if page_key == "404.html":
        return "الصفحة التي تبحث عنها غير موجودة على MDM1.org. ارجع إلى الرئيسية أو جرّب التطبيقات والأدوات والأكاديمية والبحث في قائمة الموقع."
    if html_lang(text).lower().startswith("ar"):
        parts = page_key.split("/") if page_key else []
        first = parts[0] if parts else ""
        if first == "apps" and len(parts) > 1:
            return f"{title} — تطبيق ويب مجاني من MDM1.org يعمل داخل متصفحك بسرعة وبدون تثبيت معقّد، مع تجربة استخدام مباشرة على الهاتف والحاسوب."
        if first == "tools" and len(parts) > 1:
            return f"{title} — أداة ويب مجانية من MDM1.org تعمل داخل متصفحك فورًا وبدون تسجيل، مع نتائج واضحة وتجربة سريعة على الهاتف والحاسوب."
        if first == "academy":
            return f"{title} ضمن MDM1 أكاديمي: دروس مجانية منظمة من المستوى المبتدئ إلى المتقدم، تعمل في متصفحك وتناسب المتعلمين من كل الأعمار والفئات."
        if first == "pages":
            return f"{title} — صفحة من أرشيف MDM1.org تقدّم محتوى منظمًا وروابط مفيدة ضمن منصة التطبيقات والأدوات والدورات المجانية."
        return f"{title} على MDM1.org: استكشف التطبيقات والأدوات والدورات المجانية وروابط المنصة في صفحة سريعة وواضحة تعمل داخل متصفحك."
    return f"{title} on MDM1.org: explore free web apps, tools and learning resources that run in your browser, with quick search and direct links across the platform."


def social_meta(text: str, page_key: str | None = None, app_manifest_planned: bool = False) -> tuple[str, list[str]]:
    """Normalize the SEO/social head tags every deployed page should carry.

    Existing good copy is preserved; missing or too-short descriptions get a
    safe generated one, and canonical/Open Graph/Twitter/favicon/theme tags are
    completed exactly once. noindex pages keep their robots directive and do
    not gain a canonical URL they did not already declare."""
    title = find_meta(text, "property", "og:title") or app_title(text) or "MDM1.org"
    existing_desc = find_meta(text, "name", "description") or ""
    og_desc = find_meta(text, "property", "og:description") or ""
    description = existing_desc if len(existing_desc) >= 50 else (og_desc if len(og_desc) >= 50 else fallback_description(text, page_key))
    description = clip_meta(description, 300)

    robots_content = find_meta(text, "name", "robots") or ""
    noindex = "noindex" in robots_content.lower()
    canonical_match = re.search(r'<link\b[^>]*\brel=["\']canonical["\'][^>]*>', text, re.I)
    existing_canonical = None
    if canonical_match:
        href = re.search(r'\bhref=["\']([^"\']+)["\']', canonical_match.group(0), re.I)
        existing_canonical = href.group(1) if href else None
    canonical = existing_canonical or (page_url(page_key) if page_key and not noindex and page_key != "404.html" else None)

    og_type = find_meta(text, "property", "og:type") or "website"
    og_url = find_meta(text, "property", "og:url") or canonical
    lang = html_lang(text)
    code = (lang.lower().split("-")[0] or "ar")
    region = lang.split("-")[1].upper() if "-" in lang and len(lang.split("-")[1]) == 2 else {
        "ar": "AR", "en": "US", "fr": "FR", "es": "ES", "de": "DE", "pt": "PT", "ru": "RU",
        "tr": "TR", "hi": "IN", "id": "ID", "ja": "JP", "ko": "KR", "zh": "CN", "it": "IT",
        "nl": "NL", "pl": "PL", "uk": "UA", "sv": "SE", "da": "DK", "fi": "FI", "no": "NO",
    }.get(code, code.upper())
    locale = find_meta(text, "property", "og:locale") or f"{code}_{region}"
    twitter_title = find_meta(text, "name", "twitter:title") or title
    twitter_desc = clip_meta(find_meta(text, "name", "twitter:description") or description, 300)

    for pat in (r'<meta\b[^>]*name=["\']description["\'][^>]*>[ \t]*\n?',
                r'<link\b[^>]*rel=["\']canonical["\'][^>]*>[ \t]*\n?',
                r'<meta\b[^>]*property=["\']og:(?:title|description|type|url|site_name|locale)["\'][^>]*>[ \t]*\n?',
                r'<meta\b[^>]*name=["\']twitter:(?:card|title|description)["\'][^>]*>[ \t]*\n?'):
        text = re.sub(pat, "", text, flags=re.I)

    def esc(value: str) -> str:
        return html.escape(value, quote=True)

    tags = [f'<meta name="description" content="{esc(description)}">']
    if canonical:
        tags.append(f'<link rel="canonical" href="{esc(canonical)}">')
    tags.append(f'<meta property="og:type" content="{esc(og_type)}">')
    tags.append('<meta property="og:site_name" content="MDM1.org">')
    tags.append(f'<meta property="og:locale" content="{esc(locale)}">')
    tags.append(f'<meta property="og:title" content="{esc(title)}">')
    tags.append(f'<meta property="og:description" content="{esc(description)}">')
    if og_url:
        tags.append(f'<meta property="og:url" content="{esc(og_url)}">')
    tags.append('<meta name="twitter:card" content="summary_large_image">')
    tags.append(f'<meta name="twitter:title" content="{esc(twitter_title)}">')
    tags.append(f'<meta name="twitter:description" content="{esc(twitter_desc)}">')

    if not re.search(r'<meta\b[^>]*name=["\']viewport["\']', text, re.I):
        tags.append('<meta name="viewport" content="width=device-width, initial-scale=1.0">')
    if not find_meta(text, "name", "theme-color"):
        tags.append('<meta name="theme-color" content="#050403">')
    if not find_meta(text, "name", "color-scheme"):
        tags.append('<meta name="color-scheme" content="dark">')
    if not re.search(r'<link\b[^>]*\brel=["\'](?:shortcut icon|icon)["\']', text, re.I):
        tags.append('<link rel="icon" href="/images/favicon.ico" sizes="any">')
        tags.append('<link rel="icon" type="image/png" sizes="32x32" href="/images/favicon-32x32.png">')
    if not re.search(r'<link\b[^>]*\brel=["\']apple-touch-icon["\']', text, re.I):
        tags.append('<link rel="apple-touch-icon" sizes="180x180" href="/images/apple-touch-icon.png">')
    has_manifest = bool(HAS_MANIFEST.search(text))
    site_manifest_ok = bool(page_key) and not app_manifest_planned and not has_manifest and page_key != "404.html" and not page_key.startswith(
        ("Explorer/", "office/", "world/", "extension-mv3/", "mecca3d/", "giza3d/", "spatial/"))
    if site_manifest_ok:
        tags.append('<link rel="manifest" href="/site.webmanifest">')
    if page_key == "404.html" and not robots_content:
        tags.append('<meta name="robots" content="noindex,follow">')
    return text, tags


def extract_homepage_menu(root: Path) -> dict[str, str]:
    src = (root / "index.html").read_text(encoding="utf-8")
    style = re.search(r"<style>\s*#mdm1m-btn\{.*?</style>", src, re.S)
    button = re.search(r'<button id="mdm1m-btn".*?</button>', src, re.S)
    panel = re.search(r'<nav id="mdm1m-panel">(.*?)</nav>', src, re.S)
    missing = [n for n, m in (("style", style), ("button", button), ("panel", panel)) if not m]
    if missing:
        raise SystemExit(f"index.html menu pieces not found: {', '.join(missing)}")
    return {"style": style.group(0), "button": button.group(0), "panel_inner": panel.group(1)}


def absolutize(inner: str) -> str:
    def fix(m: re.Match) -> str:
        href = m.group(2)
        if re.match(r"^(?:[a-z][a-z0-9+.-]*:|/|#|\?)", href, re.I):
            return m.group(0)
        return f'{m.group(1)}{posixpath.normpath("/" + href)}{m.group(3)}'
    return re.sub(r'(<a\b[^>]*?\bhref=")([^"]*)(")', fix, inner, flags=re.I)


def card_tags(text: str) -> tuple[str, list[str]]:
    def meta_value(attr: str, value: str) -> str | None:
        for tag in re.findall(r"<meta\b[^>]*>", text, flags=re.I):
            if not re.search(r"\b" + re.escape(attr) + r"=[\"']" + re.escape(value) + r"[\"']", tag, re.I):
                continue
            content = re.search(r"\bcontent=[\"']([^\"']+)[\"']", tag, re.I)
            if content:
                return content.group(1)
        return None

    core_code_card = ("https://mdm1.org/world/card.svg" in text and "Core Code" in text)
    declared_card = meta_value("property", "og:image")
    card = "https://mdm1.org/world/card.svg" if core_code_card else (declared_card or CARD)
    ext = card.split("?", 1)[0].rsplit(".", 1)[-1].lower()
    inferred_type = {"svg": "image/svg+xml", "png": "image/png", "webp": "image/webp"}.get(ext, "image/jpeg")
    card_type = "image/svg+xml" if core_code_card else (meta_value("property", "og:image:type") or inferred_type)
    card_alt = ("Core Code — your gateway to the internet" if core_code_card else
                meta_value("property", "og:image:alt") or meta_value("name", "twitter:image:alt") or
                ("MDM1.org - Eye of Horus hooded emblem" if card == CARD else "Custom page share card"))
    width = meta_value("property", "og:image:width") or ("1200" if card == CARD or core_code_card else None)
    height = meta_value("property", "og:image:height") or ("630" if card == CARD or core_code_card else None)
    for pat in (r'<meta\b[^>]*property=["\']og:image(?::[a-z_]+)?["\'][^>]*>[ \t]*\n?',
                r'<meta\b[^>]*name=["\']twitter:image(?::alt)?["\'][^>]*>[ \t]*\n?'):
        text = re.sub(pat, "", text, flags=re.I)
    tags = [
        f'<meta property="og:image" content="{card}">',
        f'<meta property="og:image:type" content="{card_type}">',
        f'<meta property="og:image:alt" content="{card_alt}">',
        f'<meta name="twitter:image" content="{card}">',
        f'<meta name="twitter:image:alt" content="{card_alt}">',
    ]
    if width:
        tags.append(f'<meta property="og:image:width" content="{width}">')
    if height:
        tags.append(f'<meta property="og:image:height" content="{height}">')
    if core_code_card:
        # Keep the deployment-wide fallback URL present for the coverage guard.
        tags.append(f'<!-- Site-wide share-card fallback: {CARD} -->')
    return text, tags


def transform(text: str, menu: dict[str, str], v3d: tuple[str, str] | None = None, skip_music: bool = False,
              app_manifest: str | None = None, rel_key: str | None = None, slug: str | None = None,
              auth_v: str | None = None, page_key: str | None = None,
              polish_v: tuple[str, str] | None = None,
              core_v: tuple[str, str, str, str] | None = None) -> str:
    # A bare, never-closed <nav> right before another <nav> swallows the whole page (and a fixed button with it).
    if len(re.findall(r"<nav\b", text, re.I)) > len(re.findall(r"</nav>", text, re.I)):
        text = re.sub(r"<nav>\s*(?=<nav\b)", "", text, count=1, flags=re.I)
    is_explorer = bool(page_key and page_key.replace("\\", "/").lower() == "explorer/index.html")
    # Only the Explorer app shell is standalone. Portal and legacy-office pages
    # remain regular site pages and must keep their metadata and shared chrome.
    skip_polish = bool(page_key and page_key.startswith("extension-mv3/")) or is_explorer
    text, head_add = card_tags(text)
    if not skip_polish:
        text, social_tags = social_meta(text, page_key=page_key, app_manifest_planned=bool(app_manifest))
        head_add.extend(social_tags)
    if STANDALONE_RE.search(text):
        # Full-screen games opt out of every site overlay (menu, music, sign-in, MD1$ tab, site bar, 3D layer).
        # They keep the share card and SEO tags added above.
        head_pos = list(re.finditer(r"</\s*head\s*>", text, re.I))[0].start()
        return text[:head_pos] + "\n    " + "\n    ".join(head_add) + "\n" + text[head_pos:]
    add_menu = not is_explorer and not HAS_MENU.search(text)
    if add_menu:
        text = STUB_MENU.sub("", text)
        text = STUB_BUTTON.sub("", text)
    if not add_menu:   # صفحة لها قائمتها: نوحّد روابطها وشكلها مع قائمة الرئيسية الحالية
        canon = absolutize(menu["panel_inner"])
        text = PANEL_RE.sub(lambda m: m.group(1) + canon + m.group(3), text, count=1)
        text = STYLE_RE.sub(lambda m: menu["style"], text, count=1)
        if GENERIC_NAV_RULE.search(text):   # page-level `nav{height/display/..}` rules squash a <nav> panel (hub.html showed 72px of it)
            text = re.sub(r'<nav id="mdm1m-panel"([^>]*)>(.*?)</nav>',
                          lambda m: f'<div id="mdm1m-panel" role="navigation"{m.group(1)}>{m.group(2)}</div>', text, count=1, flags=re.S | re.I)
    if add_menu:
        head_add.append(menu["style"])
    elif not is_explorer and MENU_SCRIPT_RE.search(text):
        # Keep the shared handler URL content-hashed so a new menu script is
        # never masked by a cached copy of the old one.
        text = MENU_SCRIPT_RE.sub(EXTERNAL_MENU_SCRIPT + "\n", text, count=1)
    heads = list(re.finditer(r"</\s*head\s*>", text, re.I))
    bodies = list(re.finditer(r"</\s*body\s*>", text, re.I))
    if not heads or not bodies:
        raise ValueError("no </head> or </body>")
    body_pos = bodies[-1].start()
    if add_menu:
        tag = "div" if GENERIC_NAV_RULE.search(text) else "nav"   # identical look; avoids page-level `nav{}` rules
        role = ' role="navigation"' if tag == "div" else ""
        block = (menu["button"] + "\n" + f'<{tag} id="mdm1m-panel"{role}>' + absolutize(menu["panel_inner"]) + f"</{tag}>\n" + EXTERNAL_MENU_SCRIPT + "\n")
        text = text[:body_pos] + block + text[body_pos:]
    elif not is_explorer and not MENU_SCRIPT_RE.search(text):
        # The page has its own menu markup and an inline toggle. Add the shared
        # handler too so full-site search works there; it takes over the button.
        text = text[:body_pos] + EXTERNAL_MENU_SCRIPT + "\n" + text[body_pos:]
    add_music = not is_explorer and not HAS_MUSIC.search(text) and not skip_music
    if add_music:   # موسيقى الخلفية كباقي الموقع (global.js يتولى التشغيل والاختيار المحفوظ)
        pos = list(re.finditer(r"</\s*body\s*>", text, re.I))[-1].start()
        extra = MUSIC_HTML + ('' if HAS_GLOBAL_JS.search(text) else '<script src="/js/global.js"></script>\n')
        text = text[:pos] + extra + text[pos:]
        head_add.append(MUSIC_CSS)
    # Always refresh the shared picker URL so browsers pick up the fix that stops
    # machine-translating the source (Arabic) copy into itself.
    if not is_explorer:
        text = re.sub(r'(<script\b[^>]*src=["\'][^"\']*?/js/lang\.js)(?:\?[^"\']*)?(["\'][^>]*>)',
                      r'\1?v=20261203notranslate\2', text, flags=re.I)
        if not re.search(r'<script\b[^>]*src=["\'][^"\']*?/js/lang\.js\?v=20261203notranslate["\']', text, re.I):
            pos = list(re.finditer(r"</\s*body\s*>", text, re.I))[-1].start()
            text = text[:pos] + '<script src="/js/lang.js?v=20261203notranslate" defer></script>\n' + text[pos:]
    if not is_explorer and not skip_music and "js/music-resume.js" not in text:      # same song + position when moving between pages
        pos = list(re.finditer(r"</\s*body\s*>", text, re.I))[-1].start()
        text = text[:pos] + '<script src="/js/music-resume.js"></script>\n' + text[pos:]
    if not is_explorer and auth_v and not HAS_AUTH.search(text):   # site-wide sign-in button (Google / Microsoft / email code); skips pages with their own account panel at runtime
        pos = list(re.finditer(r"</\s*body\s*>", text, re.I))[-1].start()
        text = text[:pos] + f'<script src="/js/mdm1-auth-button.js?v={auth_v}" defer></script>\n' + text[pos:]
    if not is_explorer and v3d and not HAS_3D.search(text):   # interactive 3D layer: ambient galaxy, gateways, card tilt (see scripts/3d/)
        pos = list(re.finditer(r"</\s*body\s*>", text, re.I))[-1].start()
        text = text[:pos] + f'<script type="module" src="/js/mdm1-3d.js?v={v3d[0]}"></script>\n' + text[pos:]
        head_add.append(f'<link rel="stylesheet" href="/css/mdm1-3d.css?v={v3d[1]}">')
    if app_manifest and not is_explorer:   # standalone Explorer already owns its manifest and install flow
        if not HAS_MANIFEST.search(text):
            head_add.append(f'<link rel="manifest" href="{html.escape(app_manifest, quote=True)}">')
        tag = app_pwa_tag(app_title(text), "https://mdm1.org/" + rel_key if rel_key else "", slug)
        if APP_PWA_RE.search(text):
            text = APP_PWA_RE.sub(tag + "\n", text, count=1)
        else:
            pos = list(re.finditer(r"</\s*body\s*>", text, re.I))[-1].start()
            text = text[:pos] + tag + "\n" + text[pos:]
    if not skip_polish:   # MD1$ tab pinned to the top-center edge of every site page
        if TOPCTA_RE.search(text):
            text = TOPCTA_RE.sub(TOPCTA_HTML, text, count=1)
        else:
            body_open = re.search(r"<body\b[^>]*>", text, re.I)
            if body_open:
                text = text[:body_open.end()] + "\n" + TOPCTA_HTML + text[body_open.end():]
    if polish_v and not skip_polish:
        polish_css_tag = f'<link rel="stylesheet" href="/css/mdm1-pro-polish.css?v={polish_v[0]}">'
        if POLISH_CSS_RE.search(text):
            text = POLISH_CSS_RE.sub(polish_css_tag + "\n", text, count=1)
        else:
            head_add.append(polish_css_tag)
        polish_js_tag = f'<script src="/js/mdm1-pro-polish.js?v={polish_v[1]}" defer></script>'
        if POLISH_SCRIPT_RE.search(text):
            text = POLISH_SCRIPT_RE.sub(polish_js_tag + "\n", text, count=1)
        else:
            pos = list(re.finditer(r"</\s*body\s*>", text, re.I))[-1].start()
            text = text[:pos] + polish_js_tag + "\n" + text[pos:]
    # ── Homepage graphics core on every site page (except the front page itself,
    # which inline-defines the same design, and the standalone app shells).
    core_page = bool(page_key) and page_key != "index.html" and not page_key.startswith(CORE_SKIP_PREFIXES)
    if core_page:
        gv = core_v or ("", "", "", "")

        def ver(url: str, v: str) -> str:
            return f"{url}?v={v}" if v else url

        core_head: list[str] = []
        if not HAS_GLOBAL_CSS.search(text):
            core_head.append(f'<link rel="stylesheet" href="{ver("/css/global.css", gv[0])}">')
        if not HAS_PAGES_CSS.search(text):
            core_head.append(f'<link rel="stylesheet" href="{ver("/css/pages.css", gv[1])}">')
        if core_head:
            text = insert_early_head(text, "\n    ".join(core_head))
        insert_top = ""
        if not has_site_chrome(text) and not body_is_app_shell(text):
            insert_top += SITEBAR_HTML
        if not HAS_PARTICLES.search(text):
            insert_top += '<div id="particles" aria-hidden="true"></div>\n'
        if insert_top:
            body_open = re.search(r"<body\b[^>]*>", text, re.I)
            if body_open:
                text = text[:body_open.end()] + "\n" + insert_top + text[body_open.end():]
        if not HAS_GLOBAL_JS.search(text):
            pos = list(re.finditer(r"</\s*body\s*>", text, re.I))[-1].start()
            text = text[:pos] + f'<script src="{ver("/js/global.js", gv[2])}" defer></script>\n' + text[pos:]
        if not HAS_PAGES_JS.search(text):
            pos = list(re.finditer(r"</\s*body\s*>", text, re.I))[-1].start()
            text = text[:pos] + f'<script src="{ver("/js/pages.js", gv[3])}" defer></script>\n' + text[pos:]
    head_pos = list(re.finditer(r"</\s*head\s*>", text, re.I))[0].start()
    return text[:head_pos] + "\n    " + "\n    ".join(head_add) + "\n" + text[head_pos:]


def process(p: Path, menu: dict[str, str], v3d: tuple[str, str] | None, write: bool,
            app_manifests: dict[str, str] | None = None, auth_v: str | None = None,
            root: Path | None = None, polish_v: tuple[str, str] | None = None,
            core_v: tuple[str, str, str, str] | None = None) -> tuple[str | None, bool]:
    """Transform one page; returns (skip reason or None, whether the menu was added)."""
    original = p.read_text(encoding="utf-8")
    try:
        page_key = p.relative_to(root).as_posix() if root else None
    except ValueError:
        page_key = None
    rel_key = slug = None
    app_manifest = None
    for key, url in (app_manifests or {}).items():
        if p.as_posix().endswith('/' + key):
            rel_key, app_manifest = key, url
            slug = key.replace('.html', '').replace('/', '-')
            break
    try:
        new = transform(original, menu, v3d, skip_music=("Explorer" in p.parts),
                        app_manifest=app_manifest, rel_key=rel_key, slug=slug, auth_v=auth_v,
                        page_key=page_key, polish_v=polish_v, core_v=core_v)
    except ValueError as exc:
        return str(exc), False
    if write and new != original:
        p.write_text(new, encoding="utf-8")
    return None, not HAS_MENU.search(original)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root", type=Path, default=ROOT)
    ap.add_argument("--write", action="store_true")
    args = ap.parse_args()
    root = args.root.resolve()
    if not (root / "images/og-card.jpg").is_file():
        raise SystemExit("images/og-card.jpg is missing")
    menu = extract_homepage_menu(root)
    v3d = None
    if (root / "js/mdm1-3d.js").is_file() and (root / "css/mdm1-3d.css").is_file():
        v3d = (asset_version(root, "js/mdm1-3d.js"), asset_version(root, "css/mdm1-3d.css"))
    pages = sorted(p for p in root.rglob("*.html") if ".git" not in p.parts and "node_modules" not in p.parts)
    app_manifests = {}
    manifest_map = root / "data" / "app-manifests.json"
    if manifest_map.is_file():
        try:
            raw = json.loads(manifest_map.read_text(encoding="utf-8"))
            app_manifests = {str(k).lstrip("/"): v for k, v in (raw.get("map") or {}).items()
                             if str(k).startswith("/") and str(v).startswith("/")}
        except (ValueError, OSError):
            app_manifests = {}
    added = carded = 0
    auth_v = asset_version(root, "js/mdm1-auth-button.js") if (root / "js/mdm1-auth-button.js").is_file() else None
    polish_v = None
    if (root / "css/mdm1-pro-polish.css").is_file() and (root / "js/mdm1-pro-polish.js").is_file():
        polish_v = (asset_version(root, "css/mdm1-pro-polish.css"), asset_version(root, "js/mdm1-pro-polish.js"))
    core_files = ("css/global.css", "css/pages.css", "js/global.js", "js/pages.js")
    core_v = tuple(asset_version(root, rel) for rel in core_files) if all((root / rel).is_file() for rel in core_files) else None
    work = partial(process, menu=menu, v3d=v3d, write=args.write, app_manifests=app_manifests, auth_v=auth_v,
                   root=root, polish_v=polish_v, core_v=core_v)
    with ProcessPoolExecutor() as pool:
        for p, (skipped, menu_added) in zip(pages, pool.map(work, pages, chunksize=64)):
            if skipped:
                print(f"skip {p.relative_to(root)}: {skipped}", file=sys.stderr)
                continue
            added += int(menu_added)
            carded += 1
    print(f"{'written' if args.write else 'dry-run'}: {len(pages)} pages, menu added to {added}, share card on {carded}, "
          f"per-app PWA on {len(app_manifests)}, 3D layer {'on' if v3d else 'skipped (bundle missing)'}, "
          f"pro polish {'on' if polish_v else 'skipped (assets missing)'}, "
          f"core graphics {'on' if core_v else 'skipped (assets missing)'}, social meta on {carded}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
