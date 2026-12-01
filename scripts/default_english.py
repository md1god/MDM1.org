#!/usr/bin/env python3
"""Make English the default language on every published page of mdm1.org.

Arabic and all other languages stay available through the site's language picker.
Runs on the deployed artifact only, like adsense_guard.py / inject_menu_and_card.py.
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

MARK = "mdm1-default-english"

BOOT = """<script id="mdm1-default-english">
(function(){
  try {
    var KEY = 'mdm1_lang';
    if (/(bot|crawl|spider|slurp|bingpreview)/i.test(navigator.userAgent || '')) return;
    if (new URLSearchParams(location.search).has('lang')) return;
    var saved = null, seen = false;
    try {
      saved = localStorage.getItem(KEY);
      seen = localStorage.getItem(KEY + '_seen') === '1';
    } catch(e){}
    var manuallyChosen = /(?:^|;\\s*)mdm1_lang_manual=1(?:;|$)/.test(document.cookie || '');
    if (manuallyChosen || seen || (saved && saved !== 'en')) return;
    var path = location.pathname;
    if (path === '/office' || path.indexOf('/office/') === 0) {
      // The office app opens in English; js/lang.js handles its Arabic toggle and cookie.
      return;
    }
    try { localStorage.setItem(KEY, 'en'); } catch(e){}
    if (path === '/en/' || path.indexOf('/en/') === 0) return;
    var LANGS = __LANGS__;
    var first = path.split('/').filter(Boolean)[0] || '';
    if (LANGS.indexOf(first) >= 0) {
      try { localStorage.setItem(KEY, first); } catch(e){}
      return;
    }
    if (document.getElementById('i18n-data')) return;
    var target = __EN_MAP__[path];
    if (target) { location.replace(target); return; }
    var sel = document.getElementById('lang-select');
    if (sel) {
      var opt = Array.prototype.find.call(sel.options, function(o){ return /(^|\/)en(\/|$)/.test(o.value); });
      if (opt && opt.value) {
        var u = new URL(opt.value, location.href);
        if (u.origin === location.origin && u.pathname !== path) { location.replace(u.href); return; }
      }
    }
    var flag = 'mdm1_en_default_reloaded';
    if (sessionStorage.getItem(flag)) return;
    sessionStorage.setItem(flag, '1');
    document.cookie = 'googtrans=/ar/en;path=/';
    document.cookie = 'googtrans=/ar/en;path=/;domain=' + location.hostname;
    location.reload();
  } catch(e){}
})();
</script>
"""


def public_path(rel: str) -> str:
    if rel == 'index.html':
        return '/'
    if rel.endswith('/index.html'):
        return '/' + rel[:-len('index.html')]
    return '/' + rel


def build_map(root: Path) -> dict:
    en = set()
    enroot = root / 'en'
    if enroot.is_dir():
        for p in enroot.rglob('*.html'):
            en.add(p.relative_to(root).as_posix())
    mapping = {}
    for p in root.rglob('*.html'):
        rel = p.relative_to(root).as_posix()
        if rel.startswith(('en/', 'ar/', 'languages/', 'archive/', '.git/')):
            continue
        candidate = 'en/' + rel
        if candidate in en:
            mapping[public_path(rel)] = public_path(candidate)
    return mapping


def language_codes() -> list[str]:
    site = Path(__file__).resolve().parent.parent / 'i18n' / 'site.json'
    try:
        return sorted(json.loads(site.read_text(encoding='utf-8'))['langs'].keys())
    except Exception:
        return ['en', 'es', 'pt', 'id', 'tr', 'fr', 'de', 'hi', 'ru', 'he', 'nl', 'it', 'pl', 'uk', 'ro', 'el', 'cs', 'sv', 'hu', 'bg', 'sr', 'hr', 'da', 'fi', 'no', 'sk', 'ca', 'lt', 'fa', 'ur', 'bn', 'ta', 'te', 'mr', 'gu', 'pa', 'ne', 'zh', 'zh-tw', 'ja', 'ko', 'vi', 'th', 'ms', 'fil', 'sw', 'am', 'ha', 'af', 'az']


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--root', default='_site')
    ap.add_argument('--write', action='store_true', help='apply changes (default: dry run)')
    args = ap.parse_args()
    root = Path(args.root).resolve()
    if not root.is_dir():
        raise SystemExit('root not found: ' + str(root))
    mapping = build_map(root)
    langs = language_codes()
    boot = (BOOT
            .replace('__EN_MAP__', json.dumps(mapping, ensure_ascii=False, separators=(',', ':')))
            .replace('__LANGS__', json.dumps(langs, ensure_ascii=False, separators=(',', ':'))))
    tagged = changed = 0
    for p in sorted(root.rglob('*.html')):
        rel = p.relative_to(root).as_posix()
        if rel.startswith(('archive/', '.git/')):
            continue
        html = p.read_text(encoding='utf-8', errors='replace')
        if MARK in html or '</head>' not in html.lower():
            continue
        new = re.sub(r'(<head\b[^>]*>)', lambda m: m.group(1) + '\n' + boot, html, count=1, flags=re.I)
        tagged += 1
        if new != html:
            changed += 1
            if args.write:
                p.write_text(new, encoding='utf-8')
    print('default_english (%s): %d pages tagged, %d changed, %d static English targets'
          % ('WRITE' if args.write else 'dry run', tagged, changed, len(mapping)))


if __name__ == '__main__':
    main()
