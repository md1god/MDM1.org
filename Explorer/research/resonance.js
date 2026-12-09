/* Explorer — Cymatics and Sonoluminescence screens, each with its own measurement reader.
 * Both pictures are SIMULATIONS driven by measured sound (loudness + dominant frequency).
 * The readers report measurements only; a shape or a flash is never a meaning or tafsir. */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirResonance = api;
}(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';
  var MODES = [];
  for (var m = 1; m <= 9; m++) for (var n = m + 1; n <= 10; n++) MODES.push([m, n]);
  MODES.sort(function (a, b) { return (a[0] * a[0] + a[1] * a[1]) - (b[0] * b[0] + b[1] * b[1]); });

  function modeFor(hz) {
    var x = Math.log(Math.max(80, Math.min(1000, hz)) / 80) / Math.log(1000 / 80);
    return MODES[Math.round(x * (MODES.length - 1))];
  }
  function plate(x, y, mode) {
    var a = mode[0] * Math.PI, b = mode[1] * Math.PI;
    return Math.cos(a * x) * Math.cos(b * y) - Math.cos(b * x) * Math.cos(a * y);
  }
  function summarize(samples, flashes) {
    var voiced = samples.filter(function (s) { return s.level > 0.02 && s.hz > 0; });
    if (voiced.length < 10) return null;
    var hz = voiced.map(function (s) { return s.hz; }).sort(function (a, b) { return a - b; });
    var counts = {}, top = null;
    voiced.forEach(function (s) { var k = modeFor(s.hz).join('×'); counts[k] = (counts[k] || 0) + 1; if (!top || counts[k] > counts[top]) top = k; });
    return {
      samples: voiced.length, median: Math.round(hz[Math.floor(hz.length / 2)]),
      low: Math.round(hz[Math.floor(hz.length * 0.1)]), high: Math.round(hz[Math.floor(hz.length * 0.9)]),
      level: Math.round(voiced.reduce(function (t, s) { return t + s.level; }, 0) / voiced.length * 100),
      modes: Object.keys(counts).length, topMode: top, topShare: Math.round(counts[top] / voiced.length * 100),
      silence: Math.round((samples.length - voiced.length) / samples.length * 100), flashes: flashes || 0
    };
  }
  function report(kind, now, before) {
    if (!now) return 'لم ألتقط صوتاً كافياً. شغّل التلاوة بصوت أوضح أو اختر ملفاً صوتياً.';
    var lines = ['وسيط التردد الغالب ' + now.median + ' هرتز، ومعظمه بين ' + now.low + ' و' + now.high + '.',
      'متوسط الشدة ' + now.level + '٪، ونسبة السكتات والخفوت ' + now.silence + '٪.'];
    if (kind === 'cymatics') lines.push('ظهر ' + now.modes + ' نمطاً، أكثرها ' + now.topMode + ' بنسبة ' + now.topShare + '٪.');
    else lines.push('عدد ومضات المحاكاة: ' + now.flashes + '.');
    if (before) lines.push('مقارنة بالتسجيل السابق: الوسيط ' + (now.median - before.median >= 0 ? 'ارتفع ' : 'انخفض ') + Math.abs(now.median - before.median) + ' هرتز، والسكتات من ' + before.silence + '٪ إلى ' + now.silence + '٪.');
    lines.push('هذه قياسات للأداء الصوتي والمسجل، وليست معنى للآيات ولا تفسيراً. أي ملاحظة لافتة فرضية تحتاج تكراراً على أكثر من تسجيل.');
    return lines.join('\n');
  }

  var stopCurrent = null;
  function stop() { if (stopCurrent) stopCurrent(); stopCurrent = null; }

  function mount(content, kind) {
    stop();
    var cym = kind === 'cymatics';
    var title = cym ? 'السايماتكس — أشكال الصوت' : 'السونولومينيسنس — التلألؤ الصوتي';
    var agent = cym ? 'وكيل قراءة السايماتكس' : 'وكيل قراءة التلألؤ';
    content.innerHTML = '<h2>' + title + '</h2><p class="mf-note">' + (cym
      ? 'محاكاة للوح كلادني: التردد الغالب يختار النمط، والحبيبات تتجمع على خطوط السكون. ليست تصويراً لمادة حقيقية.'
      : 'محاكاة تعليمية فقط: الظاهرة الحقيقية تحتاج موجات شديدة وسائلاً معداً في معمل، ولا يصنعها الهاتف. الفقاعة هنا تتبع شدة الصوت.') + '</p>' +
      '<div class="mf-card"><canvas id="rsCanvas" width="600" height="600" style="width:100%;max-width:520px;display:block;margin:auto;background:#030303;border-radius:12px"></canvas>' +
      '<div class="mf-row-actions"><button class="mf-btn primary" type="button" id="rsMic">استمع بالميكروفون</button><label class="mf-btn">ملف صوتي<input id="rsFile" type="file" accept="audio/*" hidden></label><button class="mf-btn" type="button" id="rsStop">إيقاف وقراءة</button></div>' +
      '<audio id="rsAudio" controls style="width:100%;margin-top:10px" hidden></audio><p id="rsLive" class="mf-muted">الصوت يُحلَّل على جهازك ولا يُرفع.</p></div>' +
      '<div class="mf-card"><h3>' + agent + '</h3><div id="rsReport" class="mf-muted" style="white-space:pre-line" aria-live="polite">ابدأ الاستماع ثم اضغط «إيقاف وقراءة».</div></div>';
    var $ = function (id) { return content.querySelector('#' + id); };
    var canvas = $('rsCanvas'), g = canvas.getContext('2d'), audio = $('rsAudio');
    var ctx = null, analyser = null, stream = null, mediaNode = null, url = null, frame = 0, timer = null, closed = false;
    var samples = [], flashes = 0, level = 0, hz = 0, phase = 0, glow = 0;
    var grains = []; for (var i = 0; i < 2600; i++) grains.push([Math.random(), Math.random()]);

    function ensure() {
      if (!ctx) { ctx = new (root.AudioContext || root.webkitAudioContext)(); analyser = ctx.createAnalyser(); analyser.fftSize = 4096; }
      if (ctx.state === 'suspended') ctx.resume();
      samples = []; flashes = 0;
      if (!timer) timer = setInterval(measure, 100);
    }
    function measure() {
      var wave = new Float32Array(analyser.fftSize), spec = new Uint8Array(analyser.frequencyBinCount), sum = 0, best = 0, bin = 0;
      analyser.getFloatTimeDomainData(wave); analyser.getByteFrequencyData(spec);
      for (var i = 0; i < wave.length; i++) sum += wave[i] * wave[i];
      var width = ctx.sampleRate / analyser.fftSize;
      for (var k = Math.ceil(70 / width); k < Math.min(spec.length, 2000 / width); k++) if (spec[k] > best) { best = spec[k]; bin = k; }
      level = Math.min(1, Math.sqrt(sum / wave.length) * 4); hz = bin * width;
      if (samples.length < 36000) samples.push({ level: level, hz: hz });
      $('rsLive').textContent = 'التردد الغالب: ' + Math.round(hz) + ' هرتز · الشدة: ' + Math.round(level * 100) + '٪';
    }
    function draw() {
      if (closed) return;
      if (!canvas.isConnected) { stop(); return; }
      var w = canvas.width;
      g.fillStyle = 'rgba(3,3,3,0.45)'; g.fillRect(0, 0, w, w);
      if (cym) {
        var mode = modeFor(hz || 200);
        g.fillStyle = '#f0c66e';
        grains.forEach(function (p) {
          var step = 0.004 + Math.abs(plate(p[0], p[1], mode)) * level * 0.035;
          var x = p[0] + (Math.random() - 0.5) * step, y = p[1] + (Math.random() - 0.5) * step;
          if (x >= 0 && x <= 1 && y >= 0 && y <= 1 && (Math.abs(plate(x, y, mode)) <= Math.abs(plate(p[0], p[1], mode)) || Math.random() < level * 0.15)) { p[0] = x; p[1] = y; }
          g.fillRect(p[0] * w, p[1] * w, 2, 2);
        });
      } else {
        var before = Math.sin(phase); phase += 0.12;
        var r = 40 + (Math.sin(phase) + 1) * 90 * Math.max(level, 0.05);
        if (before > -0.99 && Math.sin(phase) <= -0.99 && level > 0.12) { glow = 1; flashes++; }
        g.strokeStyle = 'rgba(120,190,255,0.8)'; g.lineWidth = 3; g.beginPath(); g.arc(w / 2, w / 2, r, 0, Math.PI * 2); g.stroke();
        if (glow > 0.02) {
          var light = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, 60 + glow * 160);
          light.addColorStop(0, 'rgba(235,245,255,' + glow + ')'); light.addColorStop(1, 'rgba(60,120,255,0)');
          g.fillStyle = light; g.fillRect(0, 0, w, w); glow *= 0.82;
        }
      }
      frame = root.requestAnimationFrame(draw);
    }
    function release() {
      if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
      audio.pause();
      if (timer) { clearInterval(timer); timer = null; }
    }
    function finish() {
      if (!timer) return;
      release(); level = 0;
      var now = summarize(samples, flashes), key = 'mufassir.resonance.' + kind, prior = null;
      try { prior = JSON.parse(root.localStorage.getItem(key)); if (now) root.localStorage.setItem(key, JSON.stringify(now)); } catch (e) {}
      $('rsReport').textContent = report(kind, now, prior);
    }
    $('rsMic').addEventListener('click', async function () {
      try {
        release(); ensure();
        var got = await root.navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        if (closed) { got.getTracks().forEach(function (t) { t.stop(); }); return; }
        stream = got; ctx.createMediaStreamSource(stream).connect(analyser);
      } catch (e) { release(); $('rsLive').textContent = 'تعذر فتح الميكروفون. اسمح بالإذن أو اختر ملفاً صوتياً.'; }
    });
    $('rsFile').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0]; if (!file) return;
      release(); ensure();
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(file); audio.src = encodeURI(url); audio.hidden = false;
      if (!mediaNode) { mediaNode = ctx.createMediaElementSource(audio); mediaNode.connect(ctx.destination); }
      mediaNode.connect(analyser);
      var started = audio.play(); if (started) started.catch(function () {});
    });
    audio.addEventListener('ended', finish);
    $('rsStop').addEventListener('click', finish);
    stopCurrent = function () { closed = true; release(); root.cancelAnimationFrame(frame); if (url) URL.revokeObjectURL(url); if (ctx) ctx.close(); };
    draw();
  }

  return { mount: mount, stop: stop, modeFor: modeFor, plate: plate, summarize: summarize, report: report };
}));
