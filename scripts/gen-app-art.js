#!/usr/bin/env node
/* MDM1 app art generator — no dependencies.
   Usage: node scripts/gen-app-art.js [--src apps,tools] [--out images/apps]
   For every <src>/<slug>.html it writes:
     <out>/<slug>-logo.svg   (512x512 square logo)
     <out>/<slug>-card.svg   (1200x630 social card)
   Title comes from the page's <h1> or <title> (Arabic supported); the category
   (colour + glyph) is inferred from the slug. Output is deterministic, so
   re-running only changes files whose page title/category changed. */
'use strict';
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i > -1 ? args[i + 1] : d; };
const SRC = opt('src', 'apps,tools').split(',');
const OUT = opt('out', 'images/apps');
const ROOT = opt('root', '.');

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const FONT = "Cairo, 'Noto Sans Arabic', 'Segoe UI', Tahoma, Arial, sans-serif";

/* category → [match regex, accent colour, glyph] — glyphs are drawn in a 100x100 box */
const CATS = [
  ['finance', /ledger|invoice|billing|bank|tax|pos\b|shop|store|cart|price|pricing|profit|finance|microfinance|erp|spend|wallet|trading|tariff|deal|lot-|prop-|subscription|usage|mizan|hisab|bill/, '#e8b84a',
    '<circle cx="50" cy="50" r="30" fill="none" stroke="#fff" stroke-width="7"/><path d="M50 32v36M40 42h14a6 6 0 010 12H42a6 6 0 000 12h18" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/>'],
  ['audio', /voice|audio|sound|music|dictation|vocal|call|caption|subtitle|wave|noise|retro-audio|breath|sakina|nutq|sawt|speech|calm/, '#39c5bb',
    '<path d="M18 50v0M30 36v28M42 22v56M54 32v36M66 40v20M78 46v8" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/>'],
  ['media', /photo|image|canvas|paint|camera|clip|video|film|pixel|layer|sketch|draw|diagram|comic|garment|scene|slide|gallery|3d|cad|molecul|room|ink|stencil|billboard/, '#e0679a',
    '<rect x="18" y="24" width="64" height="52" rx="8" fill="none" stroke="#fff" stroke-width="7"/><path d="M24 66l16-18 12 12 10-8 14 14" fill="none" stroke="#fff" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/><circle cx="64" cy="40" r="5" fill="#fff"/>'],
  ['ai', /agent|\bai\b|ai-|prompt|model|mcp|swarm|workflow|autopilot|llm|loop|relay|robot|pipeline|flow|sdr|reply-intent/, '#8b7cf6',
    '<circle cx="30" cy="30" r="9" fill="#fff"/><circle cx="72" cy="36" r="9" fill="#fff"/><circle cx="50" cy="72" r="9" fill="#fff"/><path d="M30 30L72 36L50 72Z" fill="none" stroke="#fff" stroke-width="5" stroke-linejoin="round"/>'],
  ['analytics', /seo|traffic|analytics|metric|citation|radar|lens|insight|signal|tracker|monitor|audit|scanner|score|compass|atlas|pulse|index|chart|sama|dashboard/, '#4aa3ff',
    '<path d="M22 76V52M42 76V34M62 76V44M82 76V22" stroke="#fff" stroke-width="10" stroke-linecap="round"/>'],
  ['health', /health|clinic|calorie|fit|workout|sleep|glp1|pet|dose|diet|macro|nutrition|baby|cradle|namaa|medical|glow|routine|race|pace|journal/, '#4fd18b',
    '<path d="M50 80S20 60 20 38a15 15 0 0130-6 15 15 0 0130 6c0 22-30 42-30 42z" fill="none" stroke="#fff" stroke-width="7" stroke-linejoin="round"/><path d="M28 50h12l6-10 8 18 6-8h12" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>'],
  ['dev', /code|dev|git|k8s|deploy|sandbox|config|spec|console|terminal|lisp|raw-|schema|graphql|api|browser-agent|playground|html|css|mockup|builder|studio-code|local-tab/, '#f0883e',
    '<path d="M36 30L16 50l20 20M64 30l20 20-20 20M56 22L44 78" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>'],
  ['docs', /note|meeting|flash|study|learn|lesson|quiz|course|text|dictionary|reading|review|spaced|word|pdf|form|doc|write|editor|news|feed|reader|resume|letter|plan|planner|journal/, '#f2c14e',
    '<path d="M28 18h30l16 16v48H28z" fill="none" stroke="#fff" stroke-width="7" stroke-linejoin="round"/><path d="M58 18v16h16M38 52h26M38 66h20" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>'],
  ['travel', /travel|map|rihla|explorer|starway|city|world|garden|farm|drought|hazard|energy|watt|heating|iot|drone|home/, '#35b8a6',
    '<path d="M50 84S24 56 24 38a26 26 0 0152 0c0 18-26 46-26 46z" fill="none" stroke="#fff" stroke-width="7" stroke-linejoin="round"/><circle cx="50" cy="38" r="9" fill="#fff"/>'],
  ['social', /social|publisher|campaign|growth|content|outreach|lead|crm|client|contact|landing|invite|marketing|promo|hook|post|vertical|listing|resale|offer|consulting|launch|saas|vendor/, '#ff7a59',
    '<path d="M20 58V42l50-20v56z" fill="none" stroke="#fff" stroke-width="7" stroke-linejoin="round"/><path d="M30 60l6 20h12l-4-16" fill="none" stroke="#fff" stroke-width="6" stroke-linejoin="round"/><path d="M80 40v16" stroke="#fff" stroke-width="7" stroke-linecap="round"/>'],
  ['secure', /vault|secure|password|privacy|sealed|security|backup|compliance|pass-|lock|encrypt/, '#9ad04a',
    '<rect x="24" y="44" width="52" height="38" rx="8" fill="none" stroke="#fff" stroke-width="7"/><path d="M34 44V34a16 16 0 0132 0v10" fill="none" stroke="#fff" stroke-width="7"/><circle cx="50" cy="63" r="5" fill="#fff"/>']
];
const DEFAULT = ['general', null, '#c9a24b',
  '<path d="M50 14l32 18v36L50 86 18 68V32z" fill="none" stroke="#fff" stroke-width="7" stroke-linejoin="round"/><circle cx="50" cy="50" r="9" fill="#fff"/>'];

/* match priority: first hit wins */
const ORDER = ['finance', 'audio', 'ai', 'secure', 'media', 'dev', 'analytics', 'health', 'docs', 'travel', 'social'];
CATS.sort((x, y) => ORDER.indexOf(x[0]) - ORDER.indexOf(y[0]));

function category(slug) {
  for (const c of CATS) if (c[1].test(slug)) return c;
  return DEFAULT;
}

/* deterministic hash → small hue shift so neighbours in one category differ slightly */
function hash(s) { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = v => Math.max(0, Math.min(255, v));
  const r = c((n >> 16) + amt), g = c(((n >> 8) & 255) + amt), b = c((n & 255) + amt);
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

function titleOf(html, slug) {
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  let s = (h1 && h1[1]) || (t && t[1]) || slug.replace(/-/g, ' ');
  let prev;
  do { prev = s; s = s.replace(/<[^>]+>/g, ''); } while (s !== prev);
  s = s.replace(/[<>]/g, '').replace(/&amp;/g, '&').replace(/&#?\w+;/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.split(/\s[|–—·-]\s(?=MD1|MDM1|mdm1)/i)[0]; /* drop " | MD1usd" style suffix */
  s = s.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').trim();
  return s.length > 60 ? s.slice(0, 57) + '…' : (s || slug);
}

function descOf(html) {
  const m = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i);
  let d = m ? m[1].replace(/&amp;/g, '&').replace(/&#?\w+;/g, ' ').replace(/\s+/g, ' ').trim() : '';
  /* Shorter than the 1200px card can hold so the description line never clips. */
  return d.length > 64 ? d.slice(0, 61) + '…' : d;
}

function wrap(text, max) { /* 2-line wrap for card titles */
  const words = text.split(' '); const lines = []; let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 2);
}

function logoSvg(slug, accent, glyph) {
  const h = hash(slug) % 40 - 20;
  const a = shade(accent, h), b = shade(accent, h - 60);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="${esc(slug)}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
<rect width="512" height="512" rx="112" fill="#0b0a08"/>
<rect x="16" y="16" width="480" height="480" rx="98" fill="url(#g)"/>
<rect x="16" y="16" width="480" height="480" rx="98" fill="none" stroke="#e8c15a" stroke-opacity=".55" stroke-width="6"/>
<g transform="translate(106 106) scale(3)">${glyph}</g>
</svg>
`;
}

function cardSvg(slug, title, desc, cat, accent, glyph) {
  const h = hash(slug) % 40 - 20;
  const a = shade(accent, h), b = shade(accent, h - 70);
  const lines = wrap(title, 24);
  /* Per-element RTL: app titles are often Latin while the Arabic description is
     RTL (and vice-versa). `direction` + `text-anchor` + edge `x` must match each
     string's own script or Arabic/English clips at the card edge. */
  const ARABIC = /[\u0600-\u06FF]/;
  const titleRtl = ARABIC.test(title), descRtl = ARABIC.test(desc);
  const margin = 96, W = 1200;
  const tAnchor = titleRtl ? 'end' : 'start', tX = titleRtl ? W - margin : margin, tDir = titleRtl ? 'rtl' : 'ltr';
  const dAnchor = descRtl ? 'end' : 'start', dX = descRtl ? W - margin : margin, dDir = descRtl ? 'rtl' : 'ltr';
  const tl = lines.map((l, i) => `<text x="${titleRtl ? W / 2 : margin}" y="${300 + i * 78}" font-size="68" font-weight="800" fill="#fff" text-anchor="${titleRtl ? 'middle' : 'start'}" direction="${tDir}" textLength="${W - 2 * margin}" lengthAdjust="spacingAndGlyphs" font-family="${FONT}">${esc(l)}</text>`).join('\n');
  const dy = 300 + lines.length * 78 + 12;
  const dl = desc ? `<text x="${descRtl ? W / 2 : margin}" y="${dy}" font-size="26" fill="#e9dfc8" fill-opacity=".85" text-anchor="${descRtl ? 'middle' : 'start'}" direction="${dDir}" textLength="${W - 2 * margin}" lengthAdjust="spacingAndGlyphs" font-family="${FONT}">${esc(desc)}</text>` : '';
  const rtl = titleRtl || descRtl;
  const logoX = rtl ? 96 : 1200 - 96 - 220;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630" role="img" aria-label="${esc(title)}">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b0a08"/><stop offset="1" stop-color="${shade(accent, -150)}"/></linearGradient>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
</defs>
<rect width="1200" height="630" fill="url(#bg)"/>
<circle cx="${rtl ? 1040 : 160}" cy="-40" r="320" fill="${accent}" fill-opacity=".10"/>
<rect x="32" y="32" width="1136" height="566" rx="36" fill="none" stroke="#e8c15a" stroke-opacity=".35" stroke-width="3"/>
<g transform="translate(${logoX} 96)"><rect width="220" height="220" rx="52" fill="url(#g)"/><rect x="3" y="3" width="214" height="214" rx="49" fill="none" stroke="#e8c15a" stroke-opacity=".6" stroke-width="3"/><g transform="translate(30 30) scale(1.6)">${glyph}</g></g>
${tl}
${dl}
<text x="${margin}" y="560" font-size="26" font-weight="700" fill="#e8c15a" text-anchor="start" direction="ltr" font-family="${FONT}" letter-spacing="2">MDM1.ORG  ·  ${esc(cat.toUpperCase())}</text>
</svg>
`;
}

let OUTDIR = '';
function main() {
  const outDir = path.join(ROOT, OUT);
  fs.mkdirSync(outDir, { recursive: true });
  let n = 0;
  const manifest = {};
  for (const dir of SRC) {
    const d = path.join(ROOT, dir);
    if (!fs.existsSync(d)) { console.warn('skip (missing):', dir); continue; }
    for (const f of fs.readdirSync(d)) {
      if (!f.endsWith('.html') || f === 'index.html') continue;
      const slug = f.slice(0, -5);
      const html = fs.readFileSync(path.join(d, f), 'utf8');
      const [cat, , accent, glyph] = category(slug);
      const title = titleOf(html, slug);
      const key = dir + '-' + slug; /* avoids collisions between apps/x and tools/x */
      fs.writeFileSync(path.join(outDir, key + '-logo.svg'), logoSvg(slug, accent, glyph));
      fs.writeFileSync(path.join(outDir, key + '-card.svg'), cardSvg(slug, title, descOf(html), cat, accent, glyph));
      manifest[dir + '/' + f] = { logo: `/${OUT}/${key}-logo.svg`, card: `/${OUT}/${key}-card.svg`, title, category: cat };
      n++;
    }
  }
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  OUTDIR = outDir;
  console.log(`generated ${n} logos + ${n} cards in ${OUT}/ (manifest.json lists page → image)`);
}
main();

/* Optional: --png renders every *-card.svg to PNG (needed for og:image / Telegram / WhatsApp
   previews, which ignore SVG). Requires `npm i --no-save playwright` + chromium (already used by
   the repo's office UI smoke test). */
if (args.includes('--png')) {
  (async () => {
    const { chromium } = require('playwright');
    const b = await chromium.launch();
    const pg = await b.newPage({ viewport: { width: 1200, height: 630 } });
    for (const f of fs.readdirSync(OUTDIR).filter(x => x.endsWith('-card.svg'))) {
      await pg.goto('file://' + path.resolve(OUTDIR, f));
      await pg.screenshot({ path: path.join(OUTDIR, f.replace(/\.svg$/, '.png')) });
    }
    await b.close();
    console.log('PNG cards written next to the SVGs');
  })().catch(e => { console.error('PNG step failed:', e.message); process.exit(1); });
}
