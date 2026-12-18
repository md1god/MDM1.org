#!/usr/bin/env python3
"""Deploy-time cleanup: remove currency/token wording from the published copy only.

The source repository keeps its original layout. This script runs on the generated
_site artifact so mdm1.org can stay a non-commercial technical site without touching
the design of any page. It replaces currency/token names, explorer and wallet links,
and crypto-specific wording with neutral technical labels, keeping the surrounding
HTML, CSS and JavaScript structure intact.
"""
from __future__ import annotations

import argparse
import re
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from pathlib import Path

ROOT_DEFAULT = Path(__file__).resolve().parents[1]

# Order matters: exact URLs/emails first, then branded names, then generic wording.
REPLACEMENTS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r'info@md1usd\.com', re.I), 'info@mdm1.org'),
    (re.compile(r'https?://md1usd\.com/?', re.I), 'https://mdm1.org/'),
    (re.compile(r'\bpages/md1usd\.html\b', re.I), 'pages/about.html'),
    (re.compile(r'\bpages/tokenomics\.html\b', re.I), 'pages/about.html'),
    (re.compile(r'\bpages/ATM\.html\b', re.I), 'pages/hub-services.html'),
    (re.compile(r'https?://(?:www\.)?(?:polygonscan|etherscan|bscscan|solscan)\.[a-z.]+/[^\s"\'<>]*', re.I), 'https://mdm1.org/'),
    (re.compile(r'https?://(?:www\.)?(?:quickswap|uniswap|pancakeswap)[^\s"\'<>]*', re.I), 'https://mdm1.org/'),
    (re.compile(r'https?://(?:www\.)?metamask\.io[^\s"\'<>]*', re.I), 'https://mdm1.org/'),
    (re.compile(r'https?://academy\.binance\.com[^\s"\'<>]*', re.I), 'https://mdm1.org/guides/'),
    (re.compile(r'https?://ethereum\.org/ar/web3/?[^\s"\'<>]*', re.I), 'https://mdm1.org/guides/'),
    (re.compile(r'MD1\s*\$', re.I), 'MDM1'),
    (re.compile(r'\bMD1USD\b|\bmd1usd\b', re.I), 'MDM1'),
    (re.compile(r'\bUSDT\b|\bUSDC\b|\bLUSD\b|\bDAI\b|\bMATIC\b', re.I), 'قيمة'),
    (re.compile(r'التوكنوميكس|اقتصاد الرمز|Tokenomics|tokenomics', re.I), 'دليل المنصة'),
    (re.compile(r'الدولار الرقمي|دولار رقمي|الدرع المستقر', re.I), 'المنصة الرقمية'),
    (re.compile(r'ماكينة الصراف|ماكينة صرافة|الصراف|صرافة|صراف', re.I), 'مركز الخدمات'),
    (re.compile(r'ماكينة مركز الخدمات|مركز الخدماتة', re.I), 'مركز الخدمات'),
    (re.compile(r'المنصة الرقمية مفتوح المصدر', re.I), 'منصة رقمية مفتوحة المصدر'),
    (re.compile(r'تبادل MDM1 بين الأفراد|تبادل العملة بين الأفراد|تبادل MDM1', re.I), 'خدمات MDM1'),
    (re.compile(r'عملة MDM1|العملة بين الأفراد', re.I), 'أداة MDM1'),
    (re.compile(r'الاستثمار|استثمار', re.I), 'المشاركة'),
    (re.compile(r'PolygonScan|polygonscan|QuickSwap|Uniswap|MetaMask|WalletConnect|Etherscan|etherscan|BscScan|bscscan|Solscan|solscan|Polygon|Ethereum|Solana|BNB', re.I), 'MDM1'),
    (re.compile(r'العملات الرقمية|عملة رقمية|العملات المشفرة|العملة المشفرة', re.I), 'الأدوات الرقمية'),
    (re.compile(r'البلوكتشين|بلوكتشين|Blockchain|blockchain', re.I), 'تقنية مفتوحة'),
    (re.compile(r'\bWeb3\b|\bweb3\b', re.I), 'الويب'),
    (re.compile(r'العقود الذكية|عقد ذكي|smart contract', re.I), 'واجهات البرمجة'),
    (re.compile(r'محفظة', re.I), 'حساب'),
    (re.compile(r'ربط الحساب', re.I), 'تسجيل الدخول'),
]

# Script tags that only exist to talk to wallets/explorers; removing them changes no visible layout.
DEAD_SCRIPT_RE = re.compile(
    r'<script\b[^>]*\bsrc=["\'][^"\']*(?:ethers|walletconnect)[^"\']*["\'][^>]*>\s*</script>\s*',
    re.I,
)

# Pages whose whole subject used to be currencies/tokens need a deeper wording pass.
# Other pages (prices in calculators, general banking tools) keep their normal vocabulary.
CRYPTO_PAGE_RE = re.compile(
    r'(?:^|/)(?:whitepaper\.html|pages/(?:ATM|md1usd|\d+)\.html|languages/[^/]+/pages/\d+\.html)$',
    re.I,
)
CRYPTO_PAGE_REPLACEMENTS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r'دولار(?:اً|ا)?', re.I), 'وحدة'),
    (re.compile(r'عملة', re.I), 'أداة'),
    (re.compile(r'تبادل', re.I), 'تنسيق'),
]

TEXT_SUFFIXES = {'.html', '.js', '.json', '.xml', '.txt'}


def required_literals(pattern: re.Pattern[str]) -> tuple[str, ...]:
    """Literals of which at least one must be present for the pattern to match ('' means: always run).

    A plain substring test is far cheaper than a case-insensitive regex scan, and most
    files contain none of these words. Each top-level alternative contributes its longest
    literal run; anything this simple reader cannot prove falls back to running the regex.
    """
    source = pattern.pattern
    # Split on top-level "|" only.
    parts, depth, current = [], 0, ''
    for token in re.findall(r'\\.|\[(?:\\.|[^\]\\])*\]|.', source, re.S):
        depth += (token == '(') - (token == ')')
        if token == '|' and depth == 0:
            parts.append(current)
            current = ''
        else:
            current += token
    parts.append(current)
    literals = []
    for part in parts:
        part = part.replace(r'\b', ' ').replace(r'\.', '.')
        # Drop groups, classes, escapes and optional characters: none of them is guaranteed text.
        part = re.sub(r'\((?:[^()]|\([^()]*\))*\)\??|\[(?:\\.|[^\]\\])*\][*+?]?|\\.[*+?]?|.[*?]', ' ', part)
        runs = [run.strip() for run in re.split(r'[ +^$()]', part)]
        literals.append(max(runs, key=len, default='').casefold())
    return tuple(literals)


RULES = [(required_literals(p), p, r) for p, r in REPLACEMENTS]


# The MD1$ top tab is an explicit owner-requested outbound button (injected by
# scripts/inject_menu_and_card.py). Its label and md1usd.com href are the point
# of the button, so stash it away from every replacement below and restore it
# verbatim afterwards. Currency cleanup still applies to all other copy.
TOPCTA_RE = re.compile(r'<a\b[^>]*class="[^"]*mdm1-topcta[^"]*"[^>]*>.*?</a>', re.I | re.S)

# Sitemaps must lose entries for pages the scrub unpublishes, not have their URLs
# rewritten: a rewritten <loc> publishes a second, duplicate URL for an unrelated
# page (the live sitemap.xml listed pages/about.html three times).
SITEMAP_URL_RE = re.compile(r'<url\b[^>]*>.*?</url>\s*', re.I | re.S)
SITEMAP_DROP_RE = re.compile(
    r'<loc>[^<]*(?:pages/(?:md1usd|tokenomics|ATM)\.html|md1usd\.com)[^<]*</loc>', re.I)


def clean_sitemap(text: str) -> str:
    if '<urlset' not in text.lower():
        return text
    return SITEMAP_URL_RE.sub(
        lambda m: '' if SITEMAP_DROP_RE.search(m.group(0)) else m.group(0), text)


# Embedded base64 payloads (images, audio, fonts) are binary data, not copy. The word
# rules below can match inside them and insert characters, corrupting the asset.
DATA_URI_RE = re.compile(r'data:[\w.+/-]+;base64,[A-Za-z0-9+/=]{64,}')


def clean(text: str, rel: str = '') -> str:
    # pages/ATM.html IS the wallet page: its wallet scripts, provider brand
    # names and token symbols are the product itself. Scrubbing them breaks
    # wallet connection entirely in the published artifact (verified live),
    # so this one page is exempt and published exactly as authored.
    # pages/dashboard.html has the same problem: its inline script keys
    # CONTRACTS by chain name and filters DexScreener pairs by chainId
    # ('polygon'/'ethereum'/'bsc'). Scrubbing collapsed every key to one
    # replacement token (duplicate keys, filters never match, stats stuck
    # at '—'), verified in the raw deployed HTML. Exempt it the same way.
    #
    # office/app.js and data/asset-status.json are functional, not marketing
    # copy: the asset centre health-checks https://md1usd.com/ and renders
    # the repository id md1god/MD1usd.com. Scrubbing rewrote the check URL to
    # https://mdm1.org/ (so the "second site" tick actually re-checked the
    # first site) and the repo id to md1god/MDM1.com. Exempt both files.
    # office/index.html and the edge worker carry the matching CSP
    # connect-src origin for that health check; scrubbing it there would
    # silently re-break the check (CSP-blocked fetch reported as site down).
    if rel.replace('\\', '/').endswith(('pages/ATM.html', 'pages/dashboard.html',
                                          'office/app.js', 'data/asset-status.json',
                                          'office/index.html',
                                          'edge/security-headers-worker.js')):
        return text
    protected: list[str] = []
    text = clean_sitemap(text)

    def stash(m: re.Match[str]) -> str:
        protected.append(m.group(0))
        return f'\x01MDM1TOPCTA{len(protected) - 1}\x01'

    text = TOPCTA_RE.sub(stash, text)
    text = DATA_URI_RE.sub(stash, text)
    text = DEAD_SCRIPT_RE.sub('', text)
    folded = text.casefold()
    for literals, pattern, replacement in RULES:
        if not any(literal in folded for literal in literals):
            continue
        text, count = pattern.subn(replacement, text)
        if count:
            folded = text.casefold()
    if CRYPTO_PAGE_RE.search(rel.replace('\\', '/')):
        for pattern, replacement in CRYPTO_PAGE_REPLACEMENTS:
            text = pattern.sub(replacement, text)
    for i, saved in enumerate(protected):
        text = text.replace(f'\x01MDM1TOPCTA{i}\x01', saved)
    return text


def process(path: Path, root: Path, write: bool) -> bool:
    original = path.read_text(encoding='utf-8', errors='ignore')
    updated = clean(original, str(path.relative_to(root)))
    if updated == original:
        return False
    if write:
        path.write_text(updated, encoding='utf-8')
    return True


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--root', type=Path, default=ROOT_DEFAULT)
    ap.add_argument('--write', action='store_true')
    args = ap.parse_args()
    root = args.root.resolve()
    paths = [p for p in sorted(root.rglob('*')) if p.is_file() and p.suffix.lower() in TEXT_SUFFIXES and 'vendor' not in p.relative_to(root).parts]
    with ProcessPoolExecutor() as pool:
        changed = sum(pool.map(partial(process, root=root, write=args.write), paths, chunksize=64))
    print(f"{'written' if args.write else 'dry-run'}: {changed} published files cleaned of currency references")
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
