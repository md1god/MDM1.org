'use strict';
/* Regression guard: text the user pastes or types into these tools must be escaped before it reaches innerHTML. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'tools', f), 'utf8');
const cases = [
  ['json-response-validator.html', [/escHtml\(e\.message\)/], [/' \+ e\.message \+ '/]],
  ['api-contract-diff-checker.html', [/added\.map\(escHtml\)/, /removed\.map\(escHtml\)/, /modified\.map\(escHtml\)/], [/(added|removed|modified)\.join\(/]],
  ['debt-payoff-planner.html', [/escHtml\(name\)/, /payoffOrder\.map\(escHtml\)/], [/\+name\+'<\/b>/, /payoffOrder\.join\(/]]
];
for (const [file, must, mustNot] of cases) {
  test(file + ' escapes untrusted text before innerHTML', () => {
    const s = read(file);
    assert.match(s, /function escHtml\(/);
    must.forEach((re) => assert.match(s, re));
    mustNot.forEach((re) => assert.doesNotMatch(s, re));
  });
}
