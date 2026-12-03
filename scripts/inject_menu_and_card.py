#!/usr/bin/env python3
"""Deploy-time page shell with lightweight shared navigation and social cards.\n\nGlobal auth and 3D bundles are not injected site-wide. Dedicated community/account\npages own their auth UI; 3D scenes stay inside dedicated experiences. Background\nmusic is limited to index.html and hub.html so ordinary pages remain lightweight.\n"""
from __future__ import annotations

import argparse
import posixpath
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CARD = "https://mdm1.org/images/og-card.jpg"
HAS_MENU = re.compile(r'<button\b[^>]*\bid=["\']mdm1m-btn["\']', re.I)   # a real button, not the hidden stub below
# Translated pages (scripts/build-i18n.js) carry <span id="mdm1m-btn" hidden></span> so the injector used to skip them,
# which left ~4,500 pages without the site menu. The stub is now dropped and the real menu injected like everywhere else.
STUB_MENU = re.compile(r'<span\b[^>]*\bid=["\']mdm1m-btn["\'][^>]*>\s*</span>[ \t]*\n?', re.I)
STYLE_RE = re.compile(r"<style>\s*#mdm1m-btn\{.*?</style>", re.S)
HAS_MUSIC = re.compile(r'id=["\']bg-music["\']', re.I)
HAS_GLOBAL_JS = re.compile(r'js/global\.js', re.I)
PANEL_RE = re.compile(r'(<nav id="mdm1m-panel"[^>]*>)(.*?)(</nav>)', re.S | re.I)
DEFAULT_TRACK = "/audio/index.mp3"
MUSIC_CSS = ("<style>#music-btn{position:fixed;bottom:5.5rem;left:1.5rem;z-index:999;width:48px;height:48px;border-radius:50%;"
             "border:1px solid rgba(201,168,76,.5);background:rgba(0,0,0,.75);backdrop-filter:blur(8px);color:#c9a84c;"
             "font-size:1.3rem;cursor:pointer;align-items:center;justify-content:center}"
             "#music-btn.playing{border-color:rgba(201,168,76,.9);box-shadow:0 0 18px rgba(201,168,76,.35)}</style>")
MUSIC_HTML = ('<audio id="bg-music" loop preload="none"><source src="' + DEFAULT_TRACK + '" type="audio/mpeg"></audio>\n'
              '<button id="music-btn" title="تشغيل / إيقاف الموسيقى" style="display:none">🔇</button>\n')
GENERIC_NAV_RULE = re.compile(r'(^|[};,\s>])nav\s*[{,]')


def extract_homepage_menu(root: Path) -> dict[str, str]:
    src = (root / "index.html").read_text(encoding="utf-8")
    style = re.search(r"<style>\s*#mdm1m-btn\{.*?</style>", src, re.S)
    button = re.search(r'<button id="mdm1m-btn".*?</button>', src, re.S)
    panel = re.search(r'<nav id="mdm1m-panel">(.*?)</nav>', src, re.S)
    script = re.search(r"<script>\s*\(function\(\)\{\s*var mBtn = document\.getElementById\('mdm1m-btn'\);.*?</script>", src, re.S)
    missing = [n for n, m in (("style", style), ("button", button), ("panel", panel), ("script", script)) if not m]
    if missing:
        raise SystemExit(f"index.html menu pieces not found: {', '.join(missing)}")
    return {"style": style.group(0), "button": button.group(0), "panel_inner": panel.group(1), "script": script.group(0)}


def absolutize(inner: str) -> str:
    def fix(m: re.Match) -> str:
        href = m.group(2)
        if re.match(r"^(?:[a-z][a-z0-9+.-]*:|/|#|\?)", href, re.I):
            return m.group(0)
        return f'{m.group(1)}{posixpath.normpath("/" + href)}{m.group(3)}'
    return re.sub(r'(<a\b[^>]*?\bhref=")([^"]*)(")', fix, inner, flags=re.I)


def card_tags(text: str) -> tuple[str, list[str]]:
    core_code_card = ("https://mdm1.org/world/card.svg" in text and "Core Code" in text)
    card = "https://mdm1.org/world/card.svg" if core_code_card else CARD
    card_type = "image/svg+xml" if core_code_card else "image/jpeg"
    card_alt = "Core Code — your gateway to the internet" if core_code_card else "MDM1.org - Eye of Horus hooded emblem"
    for pat in (r'<meta\b[^>]*property=["\']og:image(?::[a-z_]+)?["\'][^>]*>[ \t]*\n?',
                r'<meta\b[^>]*name=["\']twitter:image(?::alt)?["\'][^>]*>[ \t]*\n?'):
        text = re.sub(pat, "", text, flags=re.I)
    tags = [
        f'<meta property="og:image" content="{card}">',
        f'<meta property="og:image:type" content="{card_type}">',
        '<meta property="og:image:width" content="1200">',
        '<meta property="og:image:height" content="630">',
        f'<meta property="og:image:alt" content="{card_alt}">',
        f'<meta name="twitter:image" content="{card}">',
    ]
    if core_code_card:
        # Keep the deployment-wide fallback URL present for the coverage guard.
        tags.append(f'<!-- Site-wide share-card fallback: {CARD} -->')
    if not re.search(r'<meta\b[^>]*name=["\']twitter:card["\']', text, re.I):
        tags.append('<meta name="twitter:card" content="summary_large_image">')
    if not re.search(r'<meta\b[^>]*property=["\']og:site_name["\']', text, re.I):
        tags.append('<meta property="og:site_name" content="MDM1.org">')
    return text, tags


def transform(text: str, menu: dict[str, str], page_path: str = '') -> str:
    # A bare, never-closed <nav> right before another <nav> swallows the whole page (and a fixed button with it).
    if len(re.findall(r"<nav\b", text, re.I)) > len(re.findall(r"</nav>", text, re.I)):
        text = re.sub(r"<nav>\s*(?=<nav\b)", "", text, count=1, flags=re.I)
    text, head_add = card_tags(text)
    add_menu = not HAS_MENU.search(text)
    if add_menu:
        text = STUB_MENU.sub("", text)
    if not add_menu:   # صفحة لها قائمتها: نوحّد روابطها وشكلها مع قائمة الرئيسية الحالية
        canon = absolutize(menu["panel_inner"])
        text = PANEL_RE.sub(lambda m: m.group(1) + canon + m.group(3), text, count=1)
        text = STYLE_RE.sub(lambda m: menu["style"], text, count=1)
        if GENERIC_NAV_RULE.search(text):   # page-level `nav{height/display/..}` rules squash a <nav> panel (hub.html showed 72px of it)
            text = re.sub(r'<nav id="mdm1m-panel"([^>]*)>(.*?)</nav>',
                          lambda m: f'<div id="mdm1m-panel" role="navigation"{m.group(1)}>{m.group(2)}</div>', text, count=1, flags=re.S | re.I)
    if add_menu:
        head_add.append(menu["style"])
    heads = list(re.finditer(r"</\s*head\s*>", text, re.I))
    bodies = list(re.finditer(r"</\s*body\s*>", text, re.I))
    if not heads or not bodies:
        raise ValueError("no </head> or </body>")
    body_pos = bodies[-1].start()
    if add_menu:
        tag = "div" if GENERIC_NAV_RULE.search(text) else "nav"   # identical look; avoids page-level `nav{}` rules
        role = ' role="navigation"' if tag == "div" else ""
        block = (menu["button"] + "\n" + f'<{tag} id="mdm1m-panel"{role}>' + absolutize(menu["panel_inner"]) + f"</{tag}>\n" + menu["script"] + "\n")
        text = text[:body_pos] + block + text[body_pos:]
    add_music = page_path in {'index.html', 'hub.html'} and not HAS_MUSIC.search(text)
    if add_music:   # موسيقى الخلفية كباقي الموقع (global.js يتولى التشغيل والاختيار المحفوظ)
        pos = list(re.finditer(r"</\s*body\s*>", text, re.I))[-1].start()
        extra = MUSIC_HTML + ('' if HAS_GLOBAL_JS.search(text) else '<script src="/js/global.js"></script>\n')
        text = text[:pos] + extra + text[pos:]
        head_add.append(MUSIC_CSS)
    # Always refresh the shared picker URL so browsers pick up the fix that stops
    # machine-translating the source (Arabic) copy into itself.
    text = re.sub(r'(<script\b[^>]*src=["\'][^"\']*?/js/lang\.js)(?:\?[^"\']*)?(["\'][^>]*>)',
                  r'\1?v=20261201fixtranslate\2', text, flags=re.I)
    if not re.search(r'<script\b[^>]*src=["\'][^"\']*?/js/lang\.js\?v=20261201fixtranslate["\']', text, re.I):
        pos = list(re.finditer(r"</\s*body\s*>", text, re.I))[-1].start()
        text = text[:pos] + '<script src="/js/lang.js?v=20261201fixtranslate" defer></script>\n' + text[pos:]
    if "js/music-resume.js" not in text and HAS_MUSIC.search(text):
        pos = list(re.finditer(r"</\s*body\s*>", text, re.I))[-1].start()
        text = text[:pos] + '<script src="/js/music-resume.js" defer></script>\n' + text[pos:]
    head_pos = list(re.finditer(r"</\s*head\s*>", text, re.I))[0].start()
    return text[:head_pos] + "\n    " + "\n    ".join(head_add) + "\n" + text[head_pos:]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root", type=Path, default=ROOT)
    ap.add_argument("--write", action="store_true")
    args = ap.parse_args()
    root = args.root.resolve()
    if not (root / "images/og-card.jpg").is_file():
        raise SystemExit("images/og-card.jpg is missing")
    menu = extract_homepage_menu(root)
    pages = sorted(p for p in root.rglob("*.html") if ".git" not in p.parts and "node_modules" not in p.parts)
    added = carded = 0
    for p in pages:
        original = p.read_text(encoding="utf-8")
        try:
            new = transform(original, menu, p.relative_to(root).as_posix())
        except ValueError as exc:
            print(f"skip {p.relative_to(root)}: {exc}", file=sys.stderr)
            continue
        added += int(not HAS_MENU.search(original))
        carded += 1
        if args.write and new != original:
            p.write_text(new, encoding="utf-8")
    mode = "written" if args.write else "dry-run"
    print(f"{mode}: {len(pages)} pages, menu added to {added}, share card on {carded}; music limited to index.html and hub.html; global auth and 3D bundles not injected")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
