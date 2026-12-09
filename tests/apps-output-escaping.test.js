'use strict';
/* Regression guard: user-pasted or user-typed text must be escaped before it reaches innerHTML in these tools. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'apps', f), 'utf8');
const cases = [
  ['ai-citation-radar.html', [/<td>\$\{escH\(it\.url \|\| '-'\)\}<\/td>/, /<td>\$\{escH\(it\.brand\)\}<\/td>/], [/<td>\$\{it\.(url|brand|platform)/]],
  ['flash-memory-cards.html', [/escH\(c\.question\.slice\(0,80\)\)/, /\$\{escH\(name\)\}<\/option>/], [/<strong>\$\{c\.question/]],
  ['arabic-text-authenticity-lab.html', [/\$\{escH\(s\.original\)\}/], [/"\$\{s\.original\}"/]],
  ['industrial-tag-studio.html', [/\$\{mdm1Esc\(l\.msg\)\}/], [/\] \$\{l\.msg\}/]],
  ['local-inbox-triage.html', [/\$\{mdm1Esc\(t\)\}/], [/badge">\$\{t\}</]]
];
for (const [file, must, mustNot] of cases) {
  test(file + ' escapes untrusted text before innerHTML', () => {
    const s = read(file);
    must.forEach((re) => assert.match(s, re));
    mustNot.forEach((re) => assert.doesNotMatch(s, re));
  });
}
