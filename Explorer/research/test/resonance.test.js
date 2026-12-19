const test = require('node:test');
const assert = require('node:assert');
const R = require('../resonance.js');

test('resonance: higher frequency picks a higher plate mode', () => {
  const e = (m) => m[0] * m[0] + m[1] * m[1];
  assert.ok(e(R.modeFor(800)) > e(R.modeFor(120)));
});

test('resonance: silence yields no reading; readings are labelled as not tafsir', () => {
  assert.equal(R.summarize(new Array(50).fill({ level: 0, hz: 0 }), 0), null);
  const s = R.summarize(new Array(50).fill({ level: 0.5, hz: 220 }), 3);
  assert.equal(s.median, 220);
  assert.match(R.report('sono', s, null), /ليست معنى للآيات/);
});

test('resonance: pitch is measured from the waveform, silence and noise-free zero give none', () => {
  const sr = 44100, w = new Float32Array(2048);
  for (let i = 0; i < w.length; i++) w[i] = 0.5 * Math.sin(2 * Math.PI * 220 * i / sr) + 0.2 * Math.sin(2 * Math.PI * 440 * i / sr);
  assert.ok(Math.abs(R.pitch(w, sr) - 220) < 3, 'pitch ≈ 220 Hz');
  assert.equal(R.pitch(new Float32Array(2048), sr), 0);
});

test('resonance: two spectral bumps are reported as F1 and F2', () => {
  const sr = 44100, size = 4096, width = sr / size, db = new Float32Array(2048);
  for (let k = 0; k < db.length; k++) { const f = k * width; db[k] = -90 + 50 * Math.exp(-Math.pow((f - 650) / 120, 2)) + 40 * Math.exp(-Math.pow((f - 1800) / 200, 2)); }
  const fm = R.formants(db, sr, size, 120);
  assert.ok(Math.abs(fm.f1 - 650) < 80 && Math.abs(fm.f2 - 1800) < 120, JSON.stringify(fm));
});

test('resonance: run analysis summarises holds, onsets and rhythm; too little data gives none', () => {
  assert.equal(R.analyzeRun([]), null);
  const frames = [];
  for (let i = 0; i < 400; i++) {
    const t = i * 0.05, holding = (i % 40) < 12;
    frames.push({ t, level: 0.2 + 0.15 * Math.sin(2 * Math.PI * t / 1.5), f0: 200, f1: holding ? 700 : 400 + (i % 7) * 40, f2: holding ? 1200 : 1500 + (i % 5) * 120, cent: 900, nasal: 0.1, onset: i % 10 === 0 });
  }
  const s = R.analyzeRun(frames);
  assert.equal(s.f0.median, 200);
  assert.ok(s.holds.count >= 5 && s.holds.maxSec >= 0.2, JSON.stringify(s.holds));
  assert.ok(s.onsets.count === 40 && s.onsets.perSec === 2);
  assert.ok(s.rhythm && Math.abs(s.rhythm.periodSec - 1.5) < 0.2, JSON.stringify(s.rhythm));
  assert.match(R.describe(s), /ليست معنى للآيات/);
});

test('resonance: the reading agent is told to give hypotheses, never meanings, and gets only measurements', () => {
  assert.match(R.AGENT_SYSTEM, /لا تفسّر الآيات/);
  assert.match(R.AGENT_SYSTEM, /فرضية/);
  const p = R.buildPrompt('سورة 18 · مرتل', { f0: { median: 200 } }, [{ label: 'x', summary: { f0: { median: 190 } } }]);
  assert.match(p, /"median":200/); assert.match(p, /تسجيلات سابقة/);
});

test('resonance: every letter has its own stable colour; marks and variants fold into their letter', () => {
  assert.equal(R.LETTERS.length, 28);
  const hues = R.LETTERS.map((c) => R.letterHue(c));
  assert.equal(new Set(hues).size, 28);
  const syms = R.LETTERS.map((c) => { const y = R.letterSymbol(c); return y.color + y.shape; });
  assert.equal(new Set(syms).size, 28, '7 colours x 4 shapes: every letter has a unique colour+shape pair');
  assert.equal(new Set(R.LETTERS.map((c) => R.letterSymbol(c).color)).size, 7);
  assert.equal(R.letterSymbol('ء').num, 1); assert.equal(R.letterSymbol('و').num, 28);
  assert.equal(R.letterSymbol('ء').value, 1); assert.equal(R.letterSymbol('ي').value, 20); assert.equal(R.letterSymbol('و').value, 1000);
  const values = R.LETTERS.map((c) => R.letterSymbol(c).value);
  assert.equal(new Set(values).size, 28, 'every letter has its own abjad value');
  assert.deepEqual(values, values.slice().sort((a, b) => a - b), 'values ascend with the owner order');
  assert.equal(R.letterSymbol('ء').colorName, 'أحمر'); assert.equal(R.letterSymbol('ق').colorName, 'أسود'); assert.equal(R.letterSymbol('ح').colorName, 'أزرق');
  assert.equal(R.letterSymbol('ء').colorName, R.letterSymbol('ك').colorName, '1 and 8 share a colour but differ in number');
  assert.deepEqual([7, 14, 21, 28].map((n) => R.letterSymbol(R.LETTERS[n - 1]).colorName), ['أسود', 'أسود', 'أسود', 'أسود']);
  assert.equal(typeof R.letterHue('ب'), 'number'); assert.ok(R.letterHue('ب') >= 0 && R.letterHue('ب') < 360);
  assert.deepEqual(R.normalizeLetters('بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ'), ['ب', 'س', 'م', 'ء', 'ل', 'ل', 'ه', 'ء', 'ل', 'ر', 'ح', 'م', 'ن']);
  assert.equal(R.letterHue('x'), -1);
});

test('resonance: letter timeline gives madd letters and ayah pauses more time', () => {
  const timeline = R.buildLetterTimeline([['ا', 'ب'], ['ت']], 8);
  assert.deepEqual(timeline.letters, ['ا', 'ب', 'ت']);
  assert.deepEqual(timeline.cumulative, [4, 5, 14]);
  assert.equal(timeline.total, 14);
  assert.equal(R.letterAtFraction(timeline, 0), 'ا');
  assert.equal(R.letterAtFraction(timeline, 0.5), 'ت');
  assert.equal(R.letterAtFraction(timeline, 0.9), 'ت');
  assert.equal(R.letterAtFraction(timeline, 1), 'ت');
  assert.equal(R.letterAtFraction(null, 0.5), null);
});

test('resonance: nasal band share is a percentage, never above 100', () => {
  const frames = Array.from({ length: 60 }, (_, i) => ({ t: i * 0.05, level: 0.4, f0: 200, f1: 500, f2: 1500, cent: 1500, nasal: 8, onset: i === 0 }));
  const s = R.analyzeRun(frames);
  assert.ok(s);
  assert.ok(s.nasalBandShare <= 100, String(s.nasalBandShare));
});

test('resonance: the run summary carries the numbered letter sequence the agent reads', () => {
  const frames = [];
  const seq = ['ء', 'ل', 'م'];
  for (let i = 0; i < 90; i++) frames.push({ t: i * 0.05, letter: seq[Math.floor(i / 30)], level: 0.4, f0: 200 + Math.floor(i / 30) * 20, f1: 500, f2: 1500, cent: 1500, nasal: 0.1, onset: i % 30 === 0 });
  const s = R.analyzeRun(frames);
  assert.deepEqual(s.letterSeq.map((r) => r[0]), [1, 13, 27]);
  assert.deepEqual(s.letterSeq.map((r) => r[2]), [200, 220, 240]);
  assert.equal(s.letterStats.length, 3);
});

test('resonance: alignLetter uses ayah timing only when it matches the audio length, skips the basmala, never mislabels from a long surah', () => {
  const ayahs = [['ء', 'ل', 'م'], ['ذ', 'ل', 'ك', 'ا', 'ل', 'ك', 'ت', 'ا', 'ب']];
  const timing = [{ a: 0, s: 0, e: 6 }, { a: 1, s: 6, e: 15 }, { a: 2, s: 15, e: 40 }];
  assert.equal(R.alignLetter(timing, ayahs, 3, 40).letter, null, 'basmala segment has no surah letters');
  assert.equal(R.alignLetter(timing, ayahs, 6.1, 40).letter, 'ء');
  assert.equal(R.alignLetter(timing, ayahs, 14.9, 40).letter, 'م');
  assert.equal(R.alignLetter(timing, ayahs, 15.2, 40).letter, 'ذ');
  assert.equal(R.alignLetter(timing, ayahs, 6.1, 40).mode, 'ayah-timing');
  // wrong recording (length differs by >3%): fall back and say so
  const bad = R.alignLetter(timing, ayahs, 6.1, 90);
  assert.equal(bad.mode, 'proportional-unverified');
  assert.equal(R.alignLetter(null, ayahs, 1, 40).mode, 'proportional');
  assert.equal(R.alignLetter(null, [], 1, 40).letter, null);
});


test('resonance render budget is lower on touch devices and bounded on desktop', () => {
  assert.ok(R.renderIntervalMs(true) > R.renderIntervalMs(false));
  assert.equal(R.grainCountFor(true), 360);
  assert.equal(R.grainCountFor(false), 620);
  assert.ok(R.grainCountFor(true) < 1400);
});

test('resonance cached field grid samples corners and interpolates smoothly', () => {
  const grid = new Float32Array([0, 10, 20, 30]);
  assert.equal(R.sampleGrid(grid, 1, 1, 0, 0), 0);
  assert.equal(R.sampleGrid(grid, 1, 1, 1, 0), 10);
  assert.equal(R.sampleGrid(grid, 1, 1, 0, 1), 20);
  assert.equal(R.sampleGrid(grid, 1, 1, 1, 1), 30);
  assert.equal(R.sampleGrid(grid, 1, 1, 0.5, 0.5), 15);
  assert.equal(R.sampleGrid(grid, 1, 1, -2, 3), 20);
});


test('resonance grain motion phase follows elapsed time, independent of rendered frame count', () => {
  const phase = R.grainPhaseAt(0.7, 1000);
  assert.ok(Math.abs(phase - 4.0) < 1e-9, String(phase));
  assert.equal(R.grainPhaseAt(0.7, 0), 0.7);
  assert.equal(R.grainPhaseAt(0.7, -100), 0.7);
  assert.equal(R.grainPhaseAt(0.7, 500), R.grainPhaseAt(0.7, 500));
});
