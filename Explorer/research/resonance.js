/* Explorer — Sound screens drawn BY the recitation itself.
 * Nothing here is a hand-made picture: every mark is computed from the audio (waveform, pitch, spectrum, onsets).
 *   - "أثر الصوت" (cymatics screen): delay-embedding trace of the waveform + the path of the two lowest vocal-tract resonances (F1/F2).
 *   - "بصمة الزمن" (sono screen): a scrolling spectrogram with a spark at every detected onset.
 * The text of the verse is never drawn. The reading agent receives MEASUREMENTS only and must return testable hypotheses,
 * never a meaning or a tafsir. A pattern is a lead for repetition on other reciters/recordings, not evidence. */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirResonance = api;
}(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  /* ---------- legacy helpers (kept: simple plate model used by older tests/tools) ---------- */
  var MODES = [];
  for (var m = 1; m <= 9; m++) for (var n = m + 1; n <= 10; n++) MODES.push([m, n]);
  MODES.sort(function (a, b) { return (a[0] * a[0] + a[1] * a[1]) - (b[0] * b[0] + b[1] * b[1]); });
  function modeFor(hz) { var x = Math.log(Math.max(80, Math.min(1000, hz)) / 80) / Math.log(1000 / 80); return MODES[Math.round(x * (MODES.length - 1))]; }
  function plate(x, y, mode) { var a = mode[0] * Math.PI, b = mode[1] * Math.PI; return Math.cos(a * x) * Math.cos(b * y) - Math.cos(b * x) * Math.cos(a * y); }

  /* ---------- letters: one colour per Arabic letter, ordered by articulation (throat → tongue → lips) ---------- */
  /* 28 letters = 7 unmistakable colours x 4 shapes, so a letter is read by colour AND shape (never by a light/dark shade). */
  var LETTERS = ['ء', 'ه', 'ع', 'ح', 'غ', 'خ', 'ق', 'ك', 'ج', 'ش', 'ي', 'ض', 'ل', 'ن', 'ر', 'ط', 'د', 'ت', 'ص', 'س', 'ز', 'ظ', 'ذ', 'ث', 'ف', 'ب', 'م', 'و'];   /* phonetic order (makharij) requested by the owner: number = position 1..28 */
  var LETTER_ALIAS = { 'أ': 'ء', 'إ': 'ء', 'آ': 'ء', 'ٱ': 'ء', 'ا': 'ء', 'ؤ': 'ء', 'ئ': 'ء', 'ة': 'ه', 'ى': 'ي' };
  /* Abjad (jummal) values for the same 28 letters, as specified by the owner. */
  var LETTER_VALUES = { 'ء': 1, 'ه': 2, 'ع': 3, 'ح': 4, 'غ': 5, 'خ': 6, 'ق': 7, 'ك': 8, 'ج': 9, 'ش': 10, 'ي': 20, 'ض': 30, 'ل': 40, 'ن': 50, 'ر': 60, 'ط': 70, 'د': 80, 'ت': 90, 'ص': 100, 'س': 200, 'ز': 300, 'ظ': 400, 'ذ': 500, 'ث': 600, 'ف': 700, 'ب': 800, 'م': 900, 'و': 1000 };
  var COLORS = [{ n: 'أحمر', c: '#e53935' }, { n: 'أصفر', c: '#fdd835' }, { n: 'أخضر', c: '#2e9e44' }, { n: 'أزرق', c: '#1e6fe0' }, { n: 'بنفسجي', c: '#a23cc4' }, { n: 'بني', c: '#8d5a2b' }, { n: 'أسود', c: '#050505' }];
  var SHAPES = [{ n: 'دائرة', g: '●' }, { n: 'مربع', g: '■' }, { n: 'مثلث', g: '▲' }, { n: 'نجمة', g: '★' }];
  /* 7 colours repeat every 7 letters (colour = (n-1) mod 7); the number 1..28 is the exact id; the shape marks the group of seven. */
  function letterSymbol(ch) { var i = LETTERS.indexOf(ch); if (i < 0) return null; var sh = Math.floor(i / 7); return { num: i + 1, value: LETTER_VALUES[ch] || 0, color: COLORS[i % 7].c, colorName: COLORS[i % 7].n, shape: sh, shapeName: SHAPES[sh].n, glyph: SHAPES[sh].g }; }
  function letterHue(ch) { var i = LETTERS.indexOf(ch); return i < 0 ? -1 : Math.round(i / LETTERS.length * 330); }
  function letterColor(ch) { var y = letterSymbol(ch); return y ? y.color : '#9a9a9a'; }
  /* path of one mark; black gets a white rim so it stays visible on the dark plate */
  function markPath(g, shape, x, y, r) {
    g.beginPath();
    if (shape === 0) g.arc(x, y, r, 0, 6.2832);
    else if (shape === 1) g.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8);
    else if (shape === 2) { g.moveTo(x, y - r * 1.05); g.lineTo(x + r * 1.0, y + r * 0.8); g.lineTo(x - r * 1.0, y + r * 0.8); g.closePath(); }
    else { for (var k = 0; k < 10; k++) { var rad = k % 2 ? r * 0.45 : r * 1.15, an = -1.5708 + k * 0.62832; g[k ? 'lineTo' : 'moveTo'](x + Math.cos(an) * rad, y + Math.sin(an) * rad); } g.closePath(); }
  }
  /* a mark = the group shape (circle/square/triangle/star) filled with the letter's colour; big marks (bubbles) carry the number 1..28 inside */
  function drawMark(g, ch, x, y, r, alpha, big) {
    var sy = letterSymbol(ch); if (!sy) return;
    var black = sy.color === '#050505', yellow = sy.color === '#fdd835';
    g.globalAlpha = alpha == null ? 1 : alpha;
    markPath(g, sy.shape, x, y, r); g.fillStyle = sy.color; g.fill();
    g.strokeStyle = black ? '#fff' : 'rgba(255,255,255,.55)'; g.lineWidth = Math.max(1, r * 0.12); g.stroke();
    if (big) {
      g.font = '700 ' + Math.round(Math.max(9, r * 1.05)) + 'px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = yellow ? '#1a1408' : '#fff'; g.fillText(String(sy.num), x, y + (sy.shape === 2 ? r * 0.2 : 0));
    }
    g.globalAlpha = 1;
  }
  /* Which letter is being recited at time t? timing = [{a, s, e}] per ayah (seconds), ayahs = letters per ayah.
     Returns {letter, mode}. ayah-timing is used only when the timing's last end matches the real duration (3%);
     otherwise the whole surah's letters are spread over the audio and mode says it is unverified. */
  function alignLetter(timing, ayahs, t, dur) {
    var all = [].concat.apply([], ayahs || []);
    if (!all.length || !dur || !isFinite(dur)) return { letter: null, mode: 'none' };
    if (timing && timing.length && Math.abs(timing[timing.length - 1].e - dur) / dur <= 0.03) {
      for (var i = 0; i < timing.length; i++) {
        var x = timing[i];
        if (t >= x.s && t < x.e) {
          var al = x.a >= 1 ? ayahs[x.a - 1] : null;                 // ayah 0 = the basmala before the surah text
          if (!al || !al.length) return { letter: null, mode: 'ayah-timing' };
          return { letter: al[Math.min(al.length - 1, Math.floor((t - x.s) / Math.max(0.05, x.e - x.s) * al.length))], mode: 'ayah-timing' };
        }
      }
      return { letter: null, mode: 'ayah-timing' };
    }
    return { letter: all[Math.min(all.length - 1, Math.floor(t / dur * all.length))], mode: timing ? 'proportional-unverified' : 'proportional' };
  }
  function normalizeLetters(text) {
    var out = [], clean = String(text == null ? '' : text).replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '');
    for (var i = 0; i < clean.length; i++) { var c = LETTER_ALIAS[clean[i]] || clean[i]; if (LETTERS.indexOf(c) >= 0) out.push(c); }
    return out;
  }
  /* Duration-weighted letter timeline for the approximate time mapping.
     A uniform one-letter-per-tick mapping races ahead during madd (ا/و/ي) and
     pauses between ayahs. This is still an estimate, never a pronunciation
     detector: exact alignment needs real ayah timings. */
  function buildLetterTimeline(groups, pauseWeight) {
    var letters = [], cumulative = [], total = 0, list = Array.isArray(groups) ? groups : [];
    list.forEach(function (group, groupIndex) {
      var items = Array.isArray(group) ? group : normalizeLetters(group);
      items.forEach(function (ch) { letters.push(ch); total += /[اوي]/.test(ch) ? 4 : 1; cumulative.push(total); });
      if (groupIndex < list.length - 1) total += Math.max(0, Number(pauseWeight) || 0);
    });
    return { letters: letters, cumulative: cumulative, total: total };
  }
  function letterAtFraction(timeline, fraction) {
    if (!timeline || !timeline.letters.length || !(timeline.total > 0)) return null;
    var target = Math.max(0, Math.min(1, Number(fraction) || 0)) * timeline.total;
    if (target >= timeline.total) return timeline.letters[timeline.letters.length - 1];
    var lo = 0, hi = timeline.cumulative.length - 1;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (timeline.cumulative[mid] <= target) lo = mid + 1; else hi = mid; }
    return timeline.letters[lo];
  }
  function hslToRgb(h, s, l) { h /= 360; var a = s * Math.min(l, 1 - l), f = function (n) { var k = (n + h * 12) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)]; }

  /* ---------- measurements ---------- */
  /* Fundamental frequency by normalised autocorrelation; 0 when unvoiced. */
  function pitch(wave, sr, fmin, fmax) {
    fmin = fmin || 70; fmax = fmax || 500;
    var n = Math.min(wave.length, 2048), lo = Math.floor(sr / fmax), hi = Math.min(Math.ceil(sr / fmin), n - 1), e0 = 0, i;
    for (i = 0; i < n; i++) e0 += wave[i] * wave[i];
    if (e0 / n < 1e-6) return 0;
    var best = 0, bestLag = 0, prev = 1, rising = false, r = [];
    for (var lag = lo; lag <= hi; lag++) {
      var s = 0, e1 = 0; for (i = 0; i + lag < n; i++) { s += wave[i] * wave[i + lag]; e1 += wave[i + lag] * wave[i + lag]; }
      r[lag] = s / Math.sqrt(e0 * (e1 || 1));
    }
    for (lag = lo + 1; lag < hi; lag++) { if (r[lag] > r[lag - 1] && r[lag] >= r[lag + 1] && r[lag] > best) { best = r[lag]; bestLag = lag; } }
    if (best < 0.55 || !bestLag) return 0;
    /* prefer the shortest repeat that is nearly as strong, so a pitch is not reported an octave too low in lag (too high in Hz) */
    for (lag = lo + 1; lag < bestLag; lag++) { if (r[lag] > r[lag - 1] && r[lag] >= r[lag + 1] && r[lag] >= 0.85 * best) { bestLag = lag; best = r[lag]; break; } }
    var a = r[bestLag - 1], b = r[bestLag], c = r[bestLag + 1], d = (a - 2 * b + c);
    var shift = d ? 0.5 * (a - c) / d : 0;
    return sr / (bestLag + shift);
  }
  /* The two lowest broad spectral peaks (vocal-tract resonances) from a dB spectrum; approximate by design. */
  function formants(db, sr, fftSize, f0) {
    var width = sr / fftSize, half = Math.max(2, Math.round(Math.max(110, 1.6 * (f0 || 120)) / width / 2)), sm = [], i, j;
    var kmin = Math.floor(200 / width), kmax = Math.min(db.length - 1, Math.floor(3200 / width));
    for (i = kmin; i <= kmax; i++) { var s = 0, c = 0; for (j = Math.max(0, i - half); j <= Math.min(db.length - 1, i + half); j++) { s += db[j]; c++; } sm[i] = s / c; }
    var peaks = [];
    for (i = kmin + 1; i < kmax; i++) if (sm[i] > sm[i - 1] && sm[i] >= sm[i + 1]) peaks.push({ hz: i * width, v: sm[i] });
    var f1 = null, f2 = null;
    peaks.forEach(function (p) { if (p.hz >= 250 && p.hz <= 1000 && (!f1 || p.v > f1.v)) f1 = p; });
    if (f1) peaks.forEach(function (p) { if (p.hz >= f1.hz + 250 && p.hz <= 3000 && (!f2 || p.v > f2.v)) f2 = p; });
    return f1 && f2 ? { f1: Math.round(f1.hz), f2: Math.round(f2.hz) } : null;
  }
  function centroid(spec, sr, fftSize) {
    var width = sr / fftSize, num = 0, den = 0, kmax = Math.min(spec.length, Math.floor(6000 / width));
    for (var k = 1; k < kmax; k++) { var v = spec[k]; num += v * k * width; den += v; }
    return den ? num / den : 0;
  }

  /* ---------- run analysis: from frame records to a compact, comparable summary ---------- */
  function quantile(sorted, q) { return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : 0; }
  function analyzeRun(frames) {
    frames = (frames || []).filter(function (f) { return f && isFinite(f.t); });
    if (frames.length < 20) return null;
    var dt = (frames[frames.length - 1].t - frames[0].t) / Math.max(1, frames.length - 1) || 0.05;
    var duration = frames[frames.length - 1].t - frames[0].t;
    var voiced = frames.filter(function (f) { return f.f0 > 0 && f.level > 0.02; });
    if (voiced.length < 10) return null;
    var f0s = voiced.map(function (f) { return f.f0; }).sort(function (a, b) { return a - b; });
    var withF = voiced.filter(function (f) { return f.f1 && f.f2; });
    var f1s = withF.map(function (f) { return f.f1; }).sort(function (a, b) { return a - b; });
    var f2s = withF.map(function (f) { return f.f2; }).sort(function (a, b) { return a - b; });
    /* dwell: stretches where the resonances stay put (long vowel / madd-like holds) */
    var dwell = [], run = 0, prev = null;
    withF.forEach(function (f) {
      if (prev && Math.abs(f.f1 - prev.f1) < 70 && Math.abs(f.f2 - prev.f2) < 180 && f.t - prev.t < dt * 3) run += f.t - prev.t;
      else { if (run >= 0.2) dwell.push(run); run = 0; }
      prev = f;
    });
    if (run >= 0.2) dwell.push(run);
    var onsets = frames.filter(function (f) { return f.onset; }).map(function (f) { return f.t; });
    var gaps = []; for (var i = 1; i < onsets.length; i++) gaps.push(onsets[i] - onsets[i - 1]);
    var meanGap = gaps.length ? gaps.reduce(function (a, b) { return a + b; }, 0) / gaps.length : 0;
    var cv = meanGap ? Math.sqrt(gaps.reduce(function (a, b) { return a + (b - meanGap) * (b - meanGap); }, 0) / gaps.length) / meanGap : 0;
    /* most visited cells of the vowel plane */
    var cells = {}; withF.forEach(function (f) { var k = (Math.round(f.f1 / 60) * 60) + '/' + (Math.round(f.f2 / 150) * 150); cells[k] = (cells[k] || 0) + 1; });
    var top = Object.keys(cells).sort(function (a, b) { return cells[b] - cells[a]; }).slice(0, 4).map(function (k) { var p = k.split('/'); return { f1: +p[0], f2: +p[1], share: Math.round(cells[k] / Math.max(1, withF.length) * 100) }; });
    /* slow rhythm of loudness (period of the strongest repeat between 0.3 and 3 s) */
    var env = frames.map(function (f) { return f.level; }), mean = env.reduce(function (a, b) { return a + b; }, 0) / env.length, bestLag = 0, bestR = 0;
    var energy = env.reduce(function (a, v) { return a + (v - mean) * (v - mean); }, 0);
    for (var lag = Math.max(2, Math.round(0.3 / dt)); lag <= Math.min(env.length >> 1, Math.round(3 / dt)); lag++) {
      var s = 0; for (var k = 0; k + lag < env.length; k++) s += (env[k] - mean) * (env[k + lag] - mean);
      var r = energy ? s / energy : 0; if (r > bestR) { bestR = r; bestLag = lag; }
    }
    var perLetter = {};
    withF.forEach(function (f) { if (f.letter) { var o = perLetter[f.letter] || (perLetter[f.letter] = { n: 0, f1: [], f2: [] }); o.n++; o.f1.push(f.f1); o.f2.push(f.f2); } });
    var letters = Object.keys(perLetter).filter(function (k) { return perLetter[k].n >= 8; }).sort(function (a, b) { return perLetter[b].n - perLetter[a].n; }).slice(0, 10).map(function (k) {
      var o = perLetter[k]; o.f1.sort(function (a, b) { return a - b; }); o.f2.sort(function (a, b) { return a - b; }); return { letter: k, frames: o.n, f1: quantile(o.f1, 0.5), f2: quantile(o.f2, 0.5) };
    });
    /* the letter-by-letter record the reading agent works from: numbered letters in order with duration, pitch and loudness */
    var runs = [], cur = null, stat = {};
    frames.forEach(function (f) {
      var sy = f.letter ? letterSymbol(f.letter) : null; if (!sy) { cur = null; return; }
      var q = stat[sy.num] || (stat[sy.num] = { n: 0, f0: 0, f0n: 0, lv: 0, on: 0 });
      q.n++; q.lv += f.level; if (f.f0 > 0 && f.level > 0.02) { q.f0 += f.f0; q.f0n++; } if (f.onset) q.on++;
      if (!cur || cur.num !== sy.num) { cur = { num: sy.num, t0: f.t, t1: f.t, f0: 0, f0n: 0, lv: 0, n: 0 }; runs.push(cur); }
      cur.t1 = f.t; cur.n++; cur.lv += f.level; if (f.f0 > 0 && f.level > 0.02) { cur.f0 += f.f0; cur.f0n++; }
    });
    var letterSeq = runs.slice(0, 220).map(function (r) { return [r.num, Math.round((r.t1 - r.t0 + dt) * 100) / 100, r.f0n ? Math.round(r.f0 / r.f0n) : 0, Math.round(r.lv / r.n * 100) / 100]; });
    var letterStats = Object.keys(stat).map(function (k) { var q = stat[k]; return { num: +k, frames: q.n, meanF0: q.f0n ? Math.round(q.f0 / q.f0n) : 0, meanLevel: Math.round(q.lv / q.n * 100) / 100, onsets: q.on }; }).sort(function (a, b) { return a.num - b.num; });
    var nasal = voiced.reduce(function (a, f) { return a + (f.nasal || 0); }, 0) / voiced.length;
    return {
      letterSeq: letterSeq, letterStats: letterStats,
      seconds: Math.round(duration * 10) / 10, frames: frames.length, voicedPct: Math.round(voiced.length / frames.length * 100),
      f0: { median: Math.round(quantile(f0s, 0.5)), p10: Math.round(quantile(f0s, 0.1)), p90: Math.round(quantile(f0s, 0.9)) },
      f1: f1s.length ? { median: quantile(f1s, 0.5), p10: quantile(f1s, 0.1), p90: quantile(f1s, 0.9) } : null,
      f2: f2s.length ? { median: quantile(f2s, 0.5), p10: quantile(f2s, 0.1), p90: quantile(f2s, 0.9) } : null,
      holds: { count: dwell.length, meanSec: dwell.length ? Math.round(dwell.reduce(function (a, b) { return a + b; }, 0) / dwell.length * 100) / 100 : 0, maxSec: dwell.length ? Math.round(Math.max.apply(null, dwell) * 100) / 100 : 0 },
      onsets: { count: onsets.length, perSec: duration ? Math.round(onsets.length / duration * 10) / 10 : 0, gapVariation: Math.round(cv * 100) / 100 },
      rhythm: bestR > 0.25 ? { periodSec: Math.round(bestLag * dt * 100) / 100, strength: Math.round(bestR * 100) / 100 } : null,
      nasalBandShare: Math.min(100, Math.round(nasal * 100)), topVowelCells: top,
      letters: letters.length ? { alignment: 'الحرف يُقدَّر من توقيت الآية إن توفّر (راجع حقل alignment) وإلا بتقدير زمني على السورة كلها؛ وليس مواءمة صوتية دقيقة', perLetter: letters } : null
    };
  }
  function describe(s) {
    if (!s) return 'لم ألتقط صوتاً كافياً. شغّل التلاوة بصوت أوضح أو اختر ملفاً صوتياً.';
    var out = ['المدة ' + s.seconds + ' ثانية، المنطوق ' + s.voicedPct + '٪ منها.',
      'النغمة الأساسية: وسيط ' + s.f0.median + ' هرتز (من ' + s.f0.p10 + ' إلى ' + s.f0.p90 + ').'];
    if (s.f1 && s.f2) out.push('رنينا مجرى الصوت التقريبيان: F1 وسيط ' + s.f1.median + '، F2 وسيط ' + s.f2.median + ' هرتز.');
    out.push('مدّات مستقرة (≥ 0.2 ث): ' + s.holds.count + (s.holds.count ? '، متوسطها ' + s.holds.meanSec + ' ث وأطولها ' + s.holds.maxSec + ' ث.' : '.'));
    out.push('بدايات نطق مرصودة: ' + s.onsets.count + ' (' + s.onsets.perSec + ' في الثانية، تباين الفواصل ' + s.onsets.gapVariation + ').');
    if (s.rhythm) out.push('إيقاع بطيء متكرر كل ' + s.rhythm.periodSec + ' ث (قوته ' + s.rhythm.strength + ').');
    out.push('حصة نطاق الغنّة التقريبي (250–350 هرتز): ' + s.nasalBandShare + '٪.');
    if (s.letters) out.push('ألوان الحروف تقريبية: الحرف مُقدَّر من توقيت الآية أو بالتناسب لا بمواءمة صوتية دقيقة، فلا تُبنَ عليه نتيجة قبل التحقق.');
    out.push('هذه قياسات للأداء الصوتي والتسجيل، وليست معنى للآيات ولا تفسيراً.');
    return out.join('\n');
  }
  var AGENT_SYSTEM = 'اكتب لقارئ غير متخصص بعربية بسيطة وجمل قصيرة، ولا تذكر مصطلحاً تقنياً (F1 وF2 والغنّة والتردد) إلا ومعه معناه بين قوسين بكلمات عادية. لا تزد على 250 كلمة. اجعل ردك بهذا الترتيب بعناوين قصيرة: «ما الذي لاحظته» (ثلاث نقاط كحد أقصى)، «ماذا قد يعني وماذا لا يعني»، «كيف نتأكد» (تجربة سهلة واحدة أو اثنتان). ' +
    'أنت «وكيل قراءة الصوت» في مختبر استكشاف القرآن. تتلقى قياسات آلية مأخوذة من تسجيل تلاوة (نغمة، رنينات مجرى الصوت التقريبية، مدّات، بدايات نطق، إيقاع). ' +
    'مهمتك: اقتراح أنماط أو فرضيات قابلة للاختبار فقط. قواعد صارمة: (1) لا تفسّر الآيات ولا تربط شكلاً أو رقماً بمعنى ديني. (2) لكل ملاحظة اذكر: القياس الذي تستند إليه، والتفسير البديل الأبسط (القارئ، المقام، جودة التسجيل، الضغط الصوتي، حجم الجمهور)، وتجربة تفرّق بينها (قارئ آخر، سورة أخرى، نفس الصوت بتسجيل آخر). ' +
    '(3) لا تدّعِ اكتشافاً؛ سمِّ كل شيء «فرضية» وقدّر ثقتك. (4) إن كانت القياسات ضعيفة أو غير كافية فقل ذلك صراحة. (5) اختم بثلاث تجارب مقارنة مقترحة بالترتيب الأرخص أولاً.';
  /* skill given to the reading agent: how to read the numbered, coloured, shaped letter code */
  function codeTable() { return LETTERS.map(function (c, i) { var y = letterSymbol(c); return y.num + '/' + y.value + '=' + c + '(' + y.colorName + ' ' + y.shapeName + ')'; }).join('، '); }
  var AGENT_SKILL = 'مهارة قراءة رموز الحروف: كل حرف عربي له رقم من 1 إلى 28 (ترتيب صوتي حسب مخارج الحروف) وقيمة أبجدية (حساب الجمل: 1، 2، …، 1000)، ولون من 7 ألوان يتكرر كل سبعة حروف، وشكل يدل على مجموعته (دائرة 1–7، مربع 8–14، مثلث 15–21، نجمة 22–28). الجدول: ';
  var AGENT_SKILL_TAIL = '\nحقل alignment: ayah-timing = الحرف مأخوذ من توقيت الآية الحقيقي ثم موزّع زمنياً داخلها (دقة بحدود الآية)؛ proportional أو proportional-unverified = توزيع على السورة كلها فالحروف لا تطابق المنطوق ولا يصح استنتاج شيء منها. حقل letterSeq = قائمة متتابعة من [رقم الحرف، المدة بالثانية، متوسط النغمة هرتز، متوسط الشدة] بترتيب النطق؛ وletterStats = إحصاء لكل رقم. ' +
    'تنبيه منهجي: نسبة الحرف إلى الزمن تقريبية (توزيع زمني متناسب لا مواءمة صوتية دقيقة)، فاعتبر أي نمط على مستوى الحرف الواحد ضعيف الدليل ما لم يتكرر عبر مواضع كثيرة؛ ابحث عن أنماط متكررة (تتابعات، حروف تطول أو تعلو نغمتها باطّراد، إيقاع) وقارن مع التسجيلات السابقة، واذكر ما يمكن أن يفسّره القارئ أو المقام وحدهما.';
  function buildPrompt(label, summary, prior) {
    var p = 'التسجيل: ' + (label || 'غير مسمّى') + '\nالقياسات الحالية (JSON):\n' + JSON.stringify(summary);
    if (prior && prior.length) p += '\n\nتسجيلات سابقة للمقارنة (JSON، الأحدث أولاً):\n' + JSON.stringify(prior.slice(0, 4));
    return AGENT_SKILL + codeTable() + AGENT_SKILL_TAIL + '\n\n' + p + '\n\nاقرأ القياسات وفق القواعد.';
  }

  /* ---------- screen ---------- */

  function renderIntervalMs(coarsePointer) { return coarsePointer ? 1000 / 24 : 1000 / 30; }
  function grainCountFor(coarsePointer) { return coarsePointer ? 360 : 620; }
  /* Advance particle phase by elapsed time, not by the number of rendered frames. */
  function grainPhaseAt(basePhase, elapsedMs) { return basePhase + Math.max(0, Number(elapsedMs) || 0) * 0.0033; }
  function sampleGrid(grid, columns, rows, x, y) {
    if (!grid || columns < 1 || rows < 1) return 0;
    var gx = Math.max(0, Math.min(columns, Number(x) * columns));
    var gy = Math.max(0, Math.min(rows, Number(y) * rows));
    var x0 = Math.floor(gx), y0 = Math.floor(gy);
    var x1 = Math.min(columns, x0 + 1), y1 = Math.min(rows, y0 + 1);
    var tx = gx - x0, ty = gy - y0, stride = columns + 1;
    var a = grid[y0 * stride + x0], b = grid[y0 * stride + x1];
    var c = grid[y1 * stride + x0], d = grid[y1 * stride + x1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }

  var stopCurrent = null, sharedCtx = null, resumePlayerOnNextMount = false;
  function audioContext() { if (!sharedCtx || sharedCtx.state === 'closed') sharedCtx = new (root.AudioContext || root.webkitAudioContext)(); return sharedCtx; }
  function stop() { if (stopCurrent) stopCurrent(); stopCurrent = null; }
  var RUNS_KEY = 'mufassir.resonance.runs';
  function loadRuns() { try { return JSON.parse(root.localStorage.getItem(RUNS_KEY)) || []; } catch (e) { return []; } }
  function saveRun(entry) { try { var all = loadRuns(); all.unshift(entry); root.localStorage.setItem(RUNS_KEY, JSON.stringify(all.slice(0, 20))); } catch (e) { /* storage may be unavailable */ } }

  function mount(content, kind, opts) {
    stop(); opts = opts || {};
    var cym = kind === 'cymatics';
    var title = cym ? 'السايماتكس — رمال يحرّكها الصوت' : 'التلألؤ الصوتي — فقاقيع ولمعات';
    var note = cym
      ? 'حبات رمل حرة الحركة: تتحرك بحسب طيف الصوت الحقيقي وتتجمع حيث يسكن الاهتزاز، وتُلوَّن بالحرف الجاري. لا شكل جاهزاً ولا نصّاً مرسوماً.'
      : 'فقاقيع ملوّنة تولد من الصوت (العدد بالشدة، والموضع بمركز الطيف، واللون بالحرف الجاري) وتلمع عند كل بداية نطق يرصدها الجهاز.';
    var surahOpts = (opts.surahs || []).map(function (n, i) { return '<option value="' + (i + 1) + '">' + (i + 1) + ' — ' + n + '</option>'; }).join('');
    content.innerHTML = '<h2>' + title + '</h2><p class="mf-note">' + note + '</p>' +
      '<div class="mf-card"><canvas id="rsCanvas" width="640" height="320" style="width:100%;display:block;margin:auto;background:#030303;border-radius:12px"></canvas>' +
      (surahOpts ? '<div class="mf-row-actions" style="margin-top:.6rem"><label>السورة <select id="rsSurah">' + surahOpts + '</select></label><label>الأداء <select id="rsStyle"><option value="murattal">مرتل</option><option value="mujawwad">مجوّد</option></select></label><button class="mf-btn primary" type="button" id="rsRecite">▶ شغّل التلاوة وارسم</button></div>' : '') +
      '<div class="mf-row-actions" style="margin-top:.6rem"><button class="mf-btn" type="button" id="rsTapPlayer" data-no-guard="true">حلّل التلاوة الجارية</button><button class="mf-btn" type="button" id="rsMic">الميكروفون</button><label class="mf-btn">ملف صوتي<input id="rsFile" type="file" accept="audio/*" hidden /></label><button class="mf-btn" type="button" id="rsStop">إيقاف وقراءة</button></div>' +
      ''+ '<div id="rsLegend" style="display:flex;flex-wrap:wrap;gap:3px;margin-top:.6rem;direction:rtl" aria-label="ألوان الحروف">' + LETTERS.map(function (c) { var y = letterSymbol(c); return '<span title="' + y.colorName + ' ' + y.shapeName + '" style="display:inline-flex;align-items:center;gap:3px;min-width:3.4em;justify-content:center;border:1px solid rgba(120,100,60,.35);border-radius:6px;padding:1px 4px;font-weight:700;background:#fffdf6;color:#1a1408"><span style="color:' + y.color + ';' + (y.color === '#050505' ? '' : 'text-shadow:0 0 1px #0006;') + '">' + y.num + '<small style="font-weight:400">·' + y.value + '</small></span>' + c + '<span style="color:' + y.color + ';font-size:.9em">' + y.glyph + '</span></span>'; }).join('') + '</div><p class="mf-muted" style="margin:.3rem 0 0">كل حرف داخل رمز: ترتيبه (1–28) وقيمته الأبجدية (1، 2، … 1000) تحدّده بدقة، ولونه من 7 ألوان صريحة تتكرر كل سبعة حروف، وشكل رمزه (● ■ ▲ ★) يدل على مجموعته من سبعة. عند تشغيل سورة يُلوَّن الرسم بالحرف الجاري تقريباً (بحسب توقيت الآيات إن توفّر وتطابق مع طول التسجيل، وإلا بالتناسب على السورة كلها فلا تعتمد عليه).</p>' + '<audio id="rsAudio" controls style="width:100%;margin-top:10px" hidden></audio><p id="rsLive" class="mf-muted">الصوت يُحلَّل على جهازك ولا يُرفع.</p></div>' +
      '<div class="mf-card"><h3>وكيل قراءة الصوت</h3><div id="rsReport" class="mf-muted" style="white-space:pre-line" aria-live="polite">ابدأ الاستماع ثم اضغط «إيقاف وقراءة».</div>' +
      '<div class="mf-row-actions" style="margin-top:.6rem"><button class="mf-btn primary" type="button" id="rsAgent">اطلب من الوكيل قراءة القياسات</button></div><div id="rsAgentOut" class="mf-muted" style="white-space:pre-wrap;margin-top:.6rem" aria-live="polite"></div></div>';
    var $ = function (id) { return content.querySelector('#' + id); };
    var canvas = $('rsCanvas'), g = canvas.getContext('2d'), audio = $('rsAudio');
    var W = canvas.width, H = canvas.height, closed = false, frameId = 0;
    var coarsePointer = !!((root.matchMedia && root.matchMedia('(pointer: coarse)').matches) || (root.innerWidth && root.innerWidth < 700));
    var frameInterval = renderIntervalMs(coarsePointer), lastFrameAt = 0, animationStartedAt = 0;
    var usingPlayer = false, ctx = null, analyser = null, node = null, stream = null, fileUrl = null, fileNode = null;
    var playerEl = null, observedPlayerSrc = '';
    var frames = [], label = '', started = 0, tick = 0, last = null, fluxHist = [], lastOnset = -1, peak = 0.05, prevSpec = null, lastSummary = null, loopErrorShown = false;
    var wave = null, spec = null, db = null, f0 = 0, fm = null, level = 0, cent = 0;
    g.fillStyle = '#030303'; g.fillRect(0, 0, W, H);

    function ensure() {
      if (!ctx) { ctx = audioContext(); analyser = ctx.createAnalyser(); analyser.fftSize = 4096; analyser.smoothingTimeConstant = 0.3; wave = new Float32Array(analyser.fftSize); spec = new Uint8Array(analyser.frequencyBinCount); db = new Float32Array(analyser.frequencyBinCount); }
      if (ctx.state === 'suspended') { var resumed = ctx.resume(); if (resumed && resumed.catch) resumed.catch(function () {}); }
    }
    function detach() { if (node) { try { if (node.__elementSource) node.disconnect(analyser); else node.disconnect(); } catch (e) {} node = null; } if (stream && stream.__ownTracks) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    function begin(text) {
      frames = []; started = 0; last = null; tick = 0; lastFrameAt = 0; animationStartedAt = 0;
      fluxHist = []; lastOnset = -1; prevSpec = null; label = text || ''; lastSummary = null;
      $('rsAgentOut').textContent = '';
      if (typeof grains !== 'undefined') grains.forEach(function (grain) { grain.x = grain.x0; grain.y = grain.y0; });
      if (typeof bubbles !== 'undefined') bubbles.length = 0;
      if (typeof flashes !== 'undefined') flashes.length = 0;
      if (typeof bandE !== 'undefined') bandE.fill(0);
      if (typeof fieldGrid !== 'undefined') fieldGrid.fill(0);
      g.fillStyle = '#030303'; g.fillRect(0, 0, W, H);
    }
    function attachStream(s, own, text, fromPlayer) {
      ensure(); detach(); begin(text); usingPlayer = !!fromPlayer; stream = s;
      if (own) stream.__ownTracks = true;
      node = ctx.createMediaStreamSource(stream); node.connect(analyser); requestLoop();
    }

    /* the tap on the persistent recitation player never reroutes its sound: captureStream copies it */
    var playerTap = { el: null, node: null };   // reuse the same source across stop/restart taps
    function tapPlayer() {
      var el = opts.playerElement && opts.playerElement();
      if (!el) { $('rsLive').textContent = 'لا توجد تلاوة تعمل الآن. اختر سورة واضغط «شغّل التلاوة وارسم».'; return false; }
      watchPlayer(el);
      var label = (opts.playerLabel && opts.playerLabel()) || 'التلاوة الجارية';
      var clean = el.crossOrigin === 'anonymous' || /^(blob|data):/.test(el.currentSrc || '') || (el.currentSrc || '').indexOf(root.location.origin) === 0;
      if (clean && (el.paused || el.readyState < 2)) {
        /* Arm a one-shot retry instead of refusing: analysis starts by itself once playback begins. */
        if (!el.__rsArmed) {
          el.__rsArmed = true;
          el.addEventListener('playing', function () { el.__rsArmed = false; if (!closed) tapPlayer(); }, { once: true });
        }
        $('rsLive').textContent = 'بانتظار بدء التلاوة… سيبدأ التحليل تلقائياً عند التشغيل.';
        return false;
      }
      var cap = el.captureStream || el.mozCaptureStream;
      if (cap && !el.__resSource) {
        /* Within one screen, preserve the original retry: attempt a fresh capture first, then
           reconnect the previous node if the browser returns no tracks. Across screen mounts,
           reuse the cached live stream instead of invoking captureStream repeatedly. */
        var s = null;
        if (playerTap.el === el && playerTap.node) {
          try {
            var fresh = cap.call(el);
            if (fresh && fresh.getAudioTracks().some(function (track) { return track.readyState === 'live'; })) s = fresh;
          } catch (e) { /* reuse the previous node below */ }
        } else {
          try {
            var cached = el.__rsCaptureStream;
            var live = cached && cached.getAudioTracks && cached.getAudioTracks().some(function (track) { return track.readyState === 'live'; });
            s = live ? cached : cap.call(el);
          } catch (e) { /* fall through to the media-element source */ }
        }
        if (s && s.getAudioTracks().some(function (track) { return track.readyState === 'live'; })) {
          el.__rsCaptureStream = s;
          attachStream(s, false, label, true); playerTap = { el: el, node: node }; return true;
        }
      }
      if (playerTap.el === el && playerTap.node) {
        ensure(); detach(); begin(label); usingPlayer = true;
        playerTap.node.connect(analyser); node = playerTap.node; requestLoop();
        return true;
      }
      if (clean) {
        try {
          ensure(); detach(); begin(label); usingPlayer = true;
          var src = el.__resSource;
          if (!src) { src = el.__resSource = ctx.createMediaElementSource(el); src.__elementSource = true; src.connect(ctx.destination); }
          src.connect(analyser); node = src; stream = null; playerTap = { el: el, node: src }; requestLoop(); return true;
        } catch (e) { /* fall through */ }
      }
      $('rsLive').textContent = 'مصدر هذه التلاوة لا يسمح للمتصفح بتحليل صوتها مباشرة. اضغط «الميكروفون» وشغّل التلاوة بصوت مسموع، أو اختر «ملف صوتي».';
      return false;
    }

    function measureFrame(now) {
      analyser.getFloatTimeDomainData(wave); analyser.getByteFrequencyData(spec); analyser.getFloatFrequencyData(db);
      var sum = 0, i; for (i = 0; i < wave.length; i++) sum += wave[i] * wave[i];
      level = Math.min(1, Math.sqrt(sum / wave.length) * 4);
      if (tick % 3 === 0) { f0 = level > 0.02 ? pitch(wave, ctx.sampleRate, 70, 500) : 0; fm = f0 ? formants(db, ctx.sampleRate, analyser.fftSize, f0) : null; }
      cent = centroid(spec, ctx.sampleRate, analyser.fftSize);
      /* onset: positive spectral flux above an adaptive threshold */
      var flux = 0; if (prevSpec) for (i = 4; i < 400; i++) { var d = spec[i] - prevSpec[i]; if (d > 0) flux += d; } else prevSpec = new Uint8Array(spec.length);
      prevSpec.set(spec); fluxHist.push(flux); if (fluxHist.length > 40) fluxHist.shift();
      var mean = fluxHist.reduce(function (a, b) { return a + b; }, 0) / fluxHist.length, sd = Math.sqrt(fluxHist.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / fluxHist.length);
      var onset = fluxHist.length > 10 && flux > mean + 2.2 * sd && level > 0.04 && (lastOnset < 0 || now - lastOnset > 0.08);
      if (onset) lastOnset = now;
      var width = ctx.sampleRate / analyser.fftSize, nasalSum = 0, bandSum = 0, k;
      for (k = Math.floor(250 / width); k <= Math.floor(350 / width); k++) nasalSum += spec[k];
      for (k = Math.floor(150 / width); k <= Math.floor(3000 / width); k++) bandSum += spec[k];
      var ltr = usingPlayer && opts.letterAt ? opts.letterAt() : null;
      var rec = { t: now, letter: ltr || '', level: level, f0: Math.round(f0), f1: fm ? fm.f1 : 0, f2: fm ? fm.f2 : 0, cent: Math.round(cent), nasal: bandSum ? Math.min(1, nasalSum / bandSum) : 0, onset: onset };
      if (frames.length < 24000) frames.push(rec);
      return rec;
    }
    function hz2y(f, h) { return h - h * Math.log(1 + f / 100) / Math.log(1 + 4000 / 100); }
    /* Sand: every grain feels the REAL spectrum. Band energies (not a chosen shape) weight a mix of plate modes;
       grains hop toward quieter places, so they gather where the actual sound leaves still lines. Colour = current letter. */
    var BANDS = 14, grains = [], bubbles = [], bandE = new Float32Array(BANDS), i0;
    var FIELD_COLS = 32, FIELD_ROWS = 16, fieldGrid = new Float32Array((FIELD_COLS + 1) * (FIELD_ROWS + 1));
    for (i0 = 0; i0 < grainCountFor(coarsePointer); i0++) grains.push({
      x: Math.random(), y: Math.random(), x0: 0, y0: 0, o: (Math.random() - 0.5) * 36, phase: Math.random() * 6.2832
    });
    grains.forEach(function (grain) { grain.x0 = grain.x; grain.y0 = grain.y; });
    function buildFieldGrid() {
      var stride = FIELD_COLS + 1, p = 0;
      for (var y = 0; y <= FIELD_ROWS; y++) for (var x = 0; x <= FIELD_COLS; x++) {
        var px = x / FIELD_COLS, py = y / FIELD_ROWS, value = 0;
        for (var i = 0; i < BANDS; i++) if (bandE[i] > 0.02) value += bandE[i] * plate(px, py, MODES[i * 3 % MODES.length]);
        fieldGrid[p++] = value;
      }
    }
    function fieldAt(x, y) { return Math.abs(sampleGrid(fieldGrid, FIELD_COLS, FIELD_ROWS, x, y)); }
    function bandEnergies() {
      var width = ctx.sampleRate / analyser.fftSize;
      for (var i = 0; i < BANDS; i++) {
        var f0b = 80 * Math.pow(2500 / 80, i / BANDS), f1b = 80 * Math.pow(2500 / 80, (i + 1) / BANDS), sum = 0, c = 0;
        for (var k = Math.floor(f0b / width); k < Math.ceil(f1b / width) && k < spec.length; k++) { sum += spec[k]; c++; }
        bandE[i] = c ? Math.pow(sum / c / 255, 1.5) : 0;
      }
    }
    function grainHue(rec, g1) { var h = rec.letter ? letterHue(rec.letter) : -1; if (h < 0) return (Math.min(300, rec.cent / 8) + g1.o * 3 + 720) % 360; return (h + g1.o + 360) % 360; }
    function drawCym(rec, dtScale, elapsedMs) {
      g.fillStyle = 'rgba(3,3,3,0.22)'; g.fillRect(0, 0, W, H);
      if (tick % 4 === 0) { bandEnergies(); buildFieldGrid(); }
      var lv = Math.min(1, level * 1.5), n = grains.length;
      var currentHue = rec.letter ? letterHue(rec.letter) : -1;
      for (var q = 0; q < n; q++) {
        var gr = grains[q];
        /* Update every grain on every drawn frame. The former 1-in-3 cadence made
           each grain jump, especially at the 24 fps touch-device budget. Divide
           the per-frame displacement by three to preserve the old average speed. */
        var a0 = fieldAt(gr.x, gr.y), step = (0.0025 + a0 * lv * 0.045) * dtScale / 3;
        var phase = grainPhaseAt(gr.phase, elapsedMs);
        var nx = gr.x + Math.sin(phase) * step, ny = gr.y + Math.cos(phase * 0.83) * step * 1.25;
        if (nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1 &&
            (fieldAt(nx, ny) <= a0 || Math.sin(phase + 1.7) > 0.88 - 0.08 * lv)) {
          gr.x = nx; gr.y = ny;
        }
        if (currentHue >= 0) drawMark(g, rec.letter, gr.x * W, gr.y * H, 2.6 + lv * 1.2, 0.95);
        else { g.fillStyle = 'hsla(' + grainHue(rec, gr) + ',90%,' + (55 + lv * 15) + '%,0.9)'; g.fillRect(gr.x * W, gr.y * H, 2.2, 2.2); }
      }
    }
    /* Bubbles: born from the voice (rate = loudness, place = spectral centre, colour = letter), rise and wobble with pitch;
       a detected onset bursts a cluster and flashes — the "sonoluminescence" is the onset itself. */
    function spawn(rec, count, burst) {
      for (var i = 0; i < count && bubbles.length < 360; i++) {
        var hue = rec.letter ? letterHue(rec.letter) : Math.min(300, rec.cent / 8);
        bubbles.push({ x: (burst ? 0.15 + 0.7 * Math.min(1, rec.cent / 3500) : Math.random()) * W + (Math.random() - 0.5) * (burst ? 60 : 0), y: H - 6 - Math.random() * 10,
          r: 2 + Math.random() * (3 + level * 14), vy: 0.4 + Math.random() * 1.2 + (rec.f0 ? rec.f0 / 250 : 0), ph: Math.random() * 6.28, w: 0.05 + Math.random() * 0.1,
          hue: (hue < 0 ? 40 : hue) + (Math.random() - 0.5) * 30, letter: rec.letter || '', life: 1 });
      }
    }
    var flashes = [];
    function drawSono(rec, dtScale) {
      g.fillStyle = 'rgba(3,3,3,0.2)'; g.fillRect(0, 0, W, H);
      if (level > 0.03) spawn(rec, Math.max(1, Math.round((1 + Math.round(level * 3)) * dtScale)), false);
      if (rec.onset) { spawn(rec, 14, true); flashes.push({ x: W * (0.15 + 0.7 * Math.min(1, rec.cent / 3500)), y: H * 0.55, a: 1, hue: rec.letter && letterHue(rec.letter) >= 0 ? letterHue(rec.letter) : 45 }); }
      for (var i = bubbles.length - 1; i >= 0; i--) {
        var b = bubbles[i]; b.ph += b.w * dtScale; b.y -= b.vy * (0.6 + level * 1.4) * dtScale; b.x += Math.sin(b.ph) * (0.6 + level * 2) * dtScale; b.life -= 0.006 * dtScale;
        if (b.life <= 0 || b.y < -10) { bubbles.splice(i, 1); continue; }
        var rr = b.r * (1 + 0.25 * Math.sin(b.ph * 3) * (0.3 + level));
        if (b.letter) drawMark(g, b.letter, b.x, b.y, Math.max(9, rr * 1.15), Math.min(1, b.life * 1.1), true);
        else { g.strokeStyle = 'hsla(' + b.hue + ',90%,65%,' + (b.life * 0.85) + ')'; g.lineWidth = 1.5; g.beginPath(); g.arc(b.x, b.y, rr, 0, 6.2832); g.stroke();
          g.fillStyle = 'hsla(' + b.hue + ',90%,70%,' + (b.life * 0.18) + ')'; g.fill(); }
      }
      for (var j = flashes.length - 1; j >= 0; j--) {
        var f = flashes[j], gl = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, 30 + (1 - f.a) * 110);
        gl.addColorStop(0, 'hsla(' + f.hue + ',100%,90%,' + f.a + ')'); gl.addColorStop(1, 'hsla(' + f.hue + ',100%,60%,0)');
        g.fillStyle = gl; g.fillRect(f.x - 150, f.y - 150, 300, 300); f.a *= Math.pow(0.86, dtScale); if (f.a < 0.03) flashes.splice(j, 1);
      }
    }
    function requestLoop() {
      if (!closed && node && !frameId && !(root.document && root.document.hidden)) frameId = root.requestAnimationFrame(loop);
    }
    function loop(now) {
      frameId = 0;
      if (closed || !node) return;
      if (!canvas.isConnected) { stop(); return; }
      if (root.document && root.document.hidden) return;
      var stamp = Number(now) || Date.now();
      if (lastFrameAt && stamp - lastFrameAt < frameInterval - 1) { requestLoop(); return; }
      var dtScale = lastFrameAt ? Math.max(0.5, Math.min(3, (stamp - lastFrameAt) / 16.667)) : 1;
      lastFrameAt = stamp;
      if (!animationStartedAt) animationStartedAt = stamp;
      var elapsedMs = Math.max(0, stamp - animationStartedAt);
      try {
        if (analyser && node) {
          if (!started) started = ctx.currentTime; tick++;
          var rec = measureFrame(ctx.currentTime - started);
          if (cym) drawCym(rec, dtScale, elapsedMs); else drawSono(rec, dtScale);
          last = rec;
          if (tick % 6 === 0) $('rsLive').textContent = 'نغمة ' + (f0 ? Math.round(f0) + ' هرتز' : '—') + (fm ? ' · F1 ' + fm.f1 + ' · F2 ' + fm.f2 : '') + ' · شدة ' + Math.round(level * 100) + '٪' + (frames.length > 40 && frames.every(function (f) { return f.level === 0; }) ? ' — لا صوت يصل للتحليل (قد يمنع الخادم التقاط البث).' : '');
        }
      } catch (e) {
        if (!loopErrorShown) { loopErrorShown = true; $('rsLive').textContent = 'تعذّر تحليل إطار صوتي: ' + (e && e.message || e); }
      }
      requestLoop();
    }
    function finish() {
      if (!node) return;
      resumePlayerOnNextMount = false;
      detach();
      if (frameId) root.cancelAnimationFrame(frameId);
      frameId = 0; lastFrameAt = 0;
      audio.pause();
      var s = analyzeRun(frames); lastSummary = s;
      $('rsReport').textContent = describe(s);
      if (s) {
        var runRecord = { at: Date.now(), kind: kind, label: label, summary: s };
        saveRun(runRecord);
        if (typeof opts.onObservation === 'function') {
          try {
            Promise.resolve(opts.onObservation({ kind: kind, label: label, summary: s, frames: frames.slice(), at: runRecord.at }))
              .catch(function (error) { if (root.console && console.warn) console.warn('[NOVA] تعذر حفظ قياسات الصوت', error); });
          } catch (error) { if (root.console && console.warn) console.warn('[NOVA] تعذر حفظ قياسات الصوت', error); }
        }
      }
    }
    function playerLabel() { return (opts.playerLabel && opts.playerLabel()) || 'التلاوة الجارية'; }
    function playerLoadStart() {
      if (!playerEl) return;
      var src = playerEl.currentSrc || playerEl.src || '';
      if (src !== observedPlayerSrc) {
        observedPlayerSrc = src;
        if (node && usingPlayer) begin(playerLabel());
      }
    }
    function playerPlaying() {
      if (closed) return;
      playerLoadStart();
      if (node && usingPlayer) { label = playerLabel(); requestLoop(); }
      else if (!node) tapPlayer();
    }
    function watchPlayer(el) {
      if (playerEl === el) return;
      if (playerEl) {
        playerEl.removeEventListener('loadstart', playerLoadStart);
        playerEl.removeEventListener('emptied', playerLoadStart);
        playerEl.removeEventListener('playing', playerPlaying);
      }
      playerEl = el || null;
      observedPlayerSrc = playerEl ? (playerEl.currentSrc || playerEl.src || '') : '';
      if (playerEl) {
        playerEl.addEventListener('loadstart', playerLoadStart);
        playerEl.addEventListener('emptied', playerLoadStart);
        playerEl.addEventListener('playing', playerPlaying);
      }
    }
    watchPlayer(opts.playerElement && opts.playerElement());
    function onVisibilityChange() {
      if (root.document && root.document.hidden) {
        if (frameId) root.cancelAnimationFrame(frameId);
        frameId = 0;
      } else requestLoop();
    }
    if (root.document) root.document.addEventListener('visibilitychange', onVisibilityChange);

    $('rsStop').addEventListener('click', finish);
    $('rsTapPlayer').addEventListener('click', tapPlayer);
    var reciteBtn = $('rsRecite');
    if (reciteBtn) reciteBtn.addEventListener('click', function () {
      if (opts.playRecitation) opts.playRecitation(Number($('rsSurah').value), $('rsStyle').value);
      if (node && usingPlayer) begin(playerLabel());
      else if (node) detach();
      var tries = 0; (function retry() { if (closed || (node && usingPlayer)) return; if (node) detach(); if (tapPlayer() || ++tries > 20) return; setTimeout(retry, 500); })();
    });
    $('rsMic').addEventListener('click', async function () {
      try { var got = await root.navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); if (closed) { got.getTracks().forEach(function (t) { t.stop(); }); return; } attachStream(got, true, 'ميكروفون'); }
      catch (e) { $('rsLive').textContent = 'تعذر فتح الميكروفون. اسمح بالإذن أو اختر ملفاً صوتياً.'; }
    });
    $('rsFile').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0]; if (!file) return;
      ensure(); detach(); begin(file.name); usingPlayer = false;
      if (fileUrl) URL.revokeObjectURL(fileUrl);
      fileUrl = URL.createObjectURL(file); audio.src = encodeURI(fileUrl); audio.hidden = false;
      if (!fileNode) { fileNode = ctx.createMediaElementSource(audio); fileNode.connect(ctx.destination); }
      fileNode.connect(analyser); node = fileNode;
      var p = audio.play(); if (p) p.catch(function () {});
    });
    audio.addEventListener('ended', finish);
    /* Free, offline reading: rule-based observations from the measurements, with no model and no account. */
    function localReading(s) {
      var out = ['قراءة محلية آلية (بلا نموذج لغوي ولا اتصال):', ''];
      out.push('• ما سُجّل: ' + describe(s).split('\n').slice(0, -1).join('\n• '));
      var notes = [];
      if (s.holds && s.holds.count >= 5 && s.holds.maxSec >= 1) notes.push('وُجدت مدّات طويلة (أطولها ' + s.holds.maxSec + ' ث): قارن مواضعها بمواضع المدّ في النص قبل أي استنتاج.');
      if (s.onsets && s.onsets.gapVariation > 0.6) notes.push('فواصل النطق غير منتظمة (تباين ' + s.onsets.gapVariation + '): قد يكون الأداء حرّ الإيقاع، أو يكون الكشف تأثر بالضجيج.');
      if (s.onsets && s.onsets.gapVariation <= 0.35 && s.onsets.count > 12) notes.push('فواصل النطق منتظمة نسبياً (تباين ' + s.onsets.gapVariation + ').');
      if (s.rhythm) notes.push('ظهر إيقاع متكرر كل ' + s.rhythm.periodSec + ' ث: افحص هل يتكرر مع نهايات الآيات.');
      if (s.nasalBandShare >= 12) notes.push('حصة نطاق الغنّة مرتفعة نسبياً (' + s.nasalBandShare + '٪): قارنها بتسجيل آخر لنفس القارئ قبل الجزم.');
      if (s.voicedPct < 40) notes.push('المنطوق ' + s.voicedPct + '٪ فقط: قد يكون الصوت خافتاً أو الالتقاط ناقصاً، فأعد التسجيل بصوت أوضح.');
      out.push('', '• ملاحظات قابلة للاختبار (فرضيات لا نتائج):');
      (notes.length ? notes : ['لا شيء لافت في هذا التسجيل وحده. كرر على تسجيلين آخرين قبل أي ملاحظة.']).forEach(function (n) { out.push('  – ' + n); });
      out.push('', 'للحصول على فرضيات أعمق من نموذج لغوي اربط مزوّداً من «الموصلات».');
      return out.join('\n');
    }
    $('rsAgent').addEventListener('click', async function () {
      var out = $('rsAgentOut');
      if (!lastSummary && node) finish();
      if (!lastSummary) { out.textContent = 'لا توجد قياسات بعد. شغّل التلاوة أو الميكروفون أو اختر ملفاً صوتياً حتى تظهر شدة أعلى من 0٪، ثم اضغط هنا.'; return; }
      var summary = lastSummary, btn = $('rsAgent'), local = localReading(summary) + '\n\n— قياسات آلية وفرضيات، وليست دليلاً ولا تفسيراً.';
      if (!opts.generate) { out.textContent = local; return; }
      out.textContent = 'الوكيل يقرأ القياسات…'; btn.disabled = true;
      try { var prior = loadRuns().filter(function (r) { return r.kind === kind && r.summary !== summary; }).slice(0, 4).map(function (r) { return { label: r.label, summary: r.summary }; });
        var got = await opts.generate(AGENT_SYSTEM, buildPrompt(label, Object.assign({}, summary, { alignment: opts.alignment ? opts.alignment() : 'unknown' }), prior)), text = got && got.text !== undefined ? got.text : got, who = got && got.model ? '\n\n(قرأه: ' + got.model + (got.attempts > 1 ? ' بعد ' + (got.attempts - 1) + ' محاولة فاشلة' : '') + ')' : '';
        if (root.MufassirNotify) root.MufassirNotify.notify('انتهت قراءة الوكيل', 'جاهزة فرضيات الوكيل حول قياسات الصوت.', { tag: 'mufassir-reading', hiddenOnly: true });
        out.textContent = (text || local) + who + '\n\n— فرضيات من نموذج لغوي على قياسات آلية، وليست دليلاً ولا تفسيراً.'; }
      catch (e) { var why = e && e.errors && e.errors.length ? e.errors.slice(0, 4).map(function (x) { return '– ' + (x.model ? x.provider + ' / ' + x.model : x.provider) + ': ' + (x.friendly || x.error); }).join('\n') : (e && e.message) || ''; out.textContent = 'تعذّر على كل النماذج المتصلة الرد الآن، فهذه قراءة محلية بدلها:\n' + (why ? why + '\n' : '') + '\n' + local; }
      btn.disabled = false;
    });
    stopCurrent = function () {
      resumePlayerOnNextMount = !!(node && usingPlayer && playerEl && !playerEl.paused);
      closed = true; detach();
      if (frameId) root.cancelAnimationFrame(frameId);
      frameId = 0;
      if (playerEl) {
        playerEl.removeEventListener('loadstart', playerLoadStart);
        playerEl.removeEventListener('emptied', playerLoadStart);
        playerEl.removeEventListener('playing', playerPlaying);
      }
      playerEl = null; observedPlayerSrc = '';
      if (root.document) root.document.removeEventListener('visibilitychange', onVisibilityChange);
      try { audio.pause(); } catch (e) {}
      if (fileUrl) URL.revokeObjectURL(fileUrl);
    };
    if (resumePlayerOnNextMount && playerEl && !playerEl.paused && playerEl.readyState >= 2) tapPlayer();
    resumePlayerOnNextMount = false;
  }

  return { alignLetter: alignLetter, LETTERS: LETTERS, buildLetterTimeline: buildLetterTimeline, letterAtFraction: letterAtFraction, letterHue: letterHue, letterColor: letterColor, letterSymbol: letterSymbol, normalizeLetters: normalizeLetters, mount: mount, stop: stop, modeFor: modeFor, plate: plate, pitch: pitch, formants: formants, analyzeRun: analyzeRun, describe: describe, buildPrompt: buildPrompt, AGENT_SYSTEM: AGENT_SYSTEM, renderIntervalMs: renderIntervalMs, grainCountFor: grainCountFor, grainPhaseAt: grainPhaseAt, sampleGrid: sampleGrid,
    /* back-compat for older callers/tests */
    summarize: function (samples, flashes) { var v = (samples || []).filter(function (s) { return s.level > 0.02 && s.hz > 0; }); if (v.length < 10) return null; var hz = v.map(function (s) { return s.hz; }).sort(function (a, b) { return a - b; }); return { samples: v.length, median: Math.round(hz[Math.floor(hz.length / 2)]), low: Math.round(hz[Math.floor(hz.length * 0.1)]), high: Math.round(hz[Math.floor(hz.length * 0.9)]), level: Math.round(v.reduce(function (t, s) { return t + s.level; }, 0) / v.length * 100), silence: Math.round((samples.length - v.length) / samples.length * 100), flashes: flashes || 0 }; },
    report: function (kind, now) { if (!now) return describe(null); return 'وسيط التردد الغالب ' + now.median + ' هرتز، ومعظمه بين ' + now.low + ' و' + now.high + '.\nهذه قياسات للأداء الصوتي والمسجل، وليست معنى للآيات ولا تفسيراً.'; } };
}));
