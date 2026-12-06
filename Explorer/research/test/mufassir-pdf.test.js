'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const fontkit = require('../../vendor/fontkit.umd.js');
const Pdf = require('../mufassir-pdf.js');
const ttf = fs.readFileSync(path.join(__dirname, '..', '..', 'fonts', 'Cairo-Arabic.ttf'));

test('embedded font covers Arabic, digits, Latin and report punctuation (no tofu boxes)', () => {
  const font = fontkit.create(ttf);
  const need = '0123456789abcXYZ:.-/()[]%,؟،ابتث—• ';
  const missing = Array.from(need).filter(ch => !font.hasGlyphForCodePoint(ch.codePointAt(0)));
  assert.deepEqual(missing, []);
});

test('Latin/digit runs inside RTL text keep left-to-right order', () => {
  const font = fontkit.create(ttf);
  const line = Pdf.shapeLine(font, 'سورة 2:255', 12);
  const digits = line.items.filter(i => /[0-9:]/.test(String.fromCodePoint(i.cps[0] || 0))).sort((a, b) => a.x - b.x);
  assert.equal(digits.map(i => String.fromCodePoint(i.cps[0])).join(''), '2:255');
  // logical start of the line (Arabic word) is at the right edge
  const arabicX = Math.max(...line.items.filter(i => i.cps[0] > 0x600).map(i => i.x));
  assert.ok(arabicX > Math.max(...digits.map(i => i.x)));
});

test('pdf with digits and mixed text is generated', async () => {
  const bytes = await Pdf.pdfFromMarkdown('# تقرير 2026\n\nالآية (2:255) في report-1.txt', { fontTtf: ttf, fontkit });
  assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), '%PDF-');
});
