'use strict';
/* Concatenate legacy fragments into one safe classic script; never eval. */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const parts = [
  'decision-policy.js', 'conversation-intelligence.js', 'autopilot-engine.js', 'vault-gate.js',
  'standalone-core.part.js', 'standalone-cpu.part.js', 'standalone-model.part.js', 'standalone-domain.part.js', 'standalone-api.part.js',
  'standalone-autopilot.part.js', 'standalone-promo.part.js', 'standalone-shift.part.js', 'standalone-revenue.part.js',
  'standalone-engine.part.js', 'standalone-ui.part.js', 'resilience.js'
];
/* Sloppy concatenation in global scope preserves the original indirect-eval semantics. */
let out = '/* Generated safe concatenation; no eval. */\n';
for (const part of parts) {
  out += '\n/* ---- ' + part + ' ---- */\n' + fs.readFileSync(path.join(root, 'office', part), 'utf8') + '\n';
}
fs.writeFileSync(path.join(root, 'office', 'standalone-bundle.js'), out);
