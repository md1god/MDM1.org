#!/usr/bin/env node
/* المفسّر — static app; "build" = verify everything is publishable. No bundler required. */
'use strict';
const { execFileSync } = require('child_process'); const path = require('path'); const fs = require('fs');
const ROOT = __dirname;
// run syntax + JSON + assets + version + no-secrets check
execFileSync(process.execPath, [path.join(ROOT, 'scripts-check.js')], { stdio: 'inherit' });
// legacy reusable artifacts intact (not regenerated; preserved)
const required = ['index.html', 'research/mufassir.js', 'research/mufassir.css', 'office-sanitize.js', 'manifest.webmanifest', 'sw.js', 'pwa.js', 'VERSION', 'fonts/Cairo-Arabic.ttf', 'vendor/jszip.min.js', 'vendor/fontkit.umd.js', 'vendor/pdfjs/pdf.min.mjs', 'standalone-bundle.js'];
for (const f of required) { if (!fs.existsSync(path.join(ROOT, f))) { console.error('MISSING', f); process.exit(1); } }
console.log('BUILD OK — static app verified; serve Explorer/ over any static server or the secure bridge.');
