/* MDM1 Academy - shared behaviour: hub filtering, lesson progress, quiz,
   certificate. No inline handlers, no data leaves the browser. */
(function () {
  'use strict';

  var STORE = 'mdm1_academy_progress_v1';
  function readProgress() {
    try { var raw = JSON.parse(localStorage.getItem(STORE) || '{}'); return raw && typeof raw === 'object' ? raw : {}; } catch (e) { return {}; }
  }
  function writeProgress(p) { try { localStorage.setItem(STORE, JSON.stringify(p)); } catch (e) { /* private mode */ } }
  function courseKey() { return 'course:' + location.pathname.replace(/\/$/, ''); }

  /* ── hub filters ─────────────────────────────────────────────────────────── */
  function initHub() {
    var grid = document.getElementById('course-grid');
    var search = document.getElementById('academy-search');
    var level = document.getElementById('academy-level');
    var audience = document.getElementById('academy-audience');
    var count = document.getElementById('academy-count');
    if (!grid || !search) return;
    var cards = Array.prototype.slice.call(grid.querySelectorAll('.course-card'));
    function apply() {
      var q = String(search.value || '').trim().toLowerCase();
      var lv = level ? level.value : '';
      var au = audience ? audience.value : '';
      var shown = 0;
      cards.forEach(function (card) {
        var ok = (!q || String(card.getAttribute('data-search') || '').indexOf(q) !== -1) &&
          (!lv || card.getAttribute('data-level') === lv) &&
          (!au || (' ' + String(card.getAttribute('data-audiences') || '') + ' ').indexOf(' ' + au + ' ') !== -1);
        card.hidden = !ok;
        if (ok) shown++;
      });
      if (count) count.textContent = shown + ' من ' + cards.length + ' دورة';
    }
    search.addEventListener('input', apply);
    if (level) level.addEventListener('change', apply);
    if (audience) audience.addEventListener('change', apply);
    apply();
  }

  /* ── course progress ────────────────────────────────────────────────────── */
  function initCourse() {
    var lessons = Array.prototype.slice.call(document.querySelectorAll('details.lesson[data-lesson]'));
    if (!lessons.length) return;
    var progress = readProgress();
    var key = courseKey();
    var done = progress[key] && typeof progress[key] === 'object' ? progress[key] : {};
    var quizDone = progress[key + ':quiz'] === true;
    var fill = document.getElementById('progress-fill');
    var text = document.getElementById('progress-text');
    var certificate = document.getElementById('certificate');

    function refresh() {
      var total = lessons.length + (document.getElementById('quiz') ? 1 : 0);
      var n = lessons.filter(function (l) { return done[l.getAttribute('data-lesson')]; }).length + (quizDone ? 1 : 0);
      var pct = total ? Math.round((n / total) * 100) : 0;
      if (fill) fill.style.width = pct + '%';
      if (text) text.textContent = pct + '% مكتمل (' + n + ' من ' + total + ')';
      lessons.forEach(function (l) {
        var isDone = Boolean(done[l.getAttribute('data-lesson')]);
        l.classList.toggle('is-done', isDone);
        var check = l.querySelector('.lesson-check');
        if (check) check.textContent = isDone ? '✓' : '○';
        var btn = l.querySelector('[data-done]');
        if (btn) { btn.disabled = isDone; btn.textContent = isDone ? '✓ تم إنجاز الدرس' : '✓ أتممت هذا الدرس'; }
      });
      if (certificate && n >= total && total > 0) {
        certificate.hidden = false;
        var date = document.getElementById('cert-date');
        if (date && !date.textContent) date.textContent = new Date().toLocaleDateString('ar');
        var savedName = progress[key + ':name'] || '';
        var input = document.getElementById('cert-input');
        var nameEl = document.getElementById('cert-name');
        if (input && savedName) input.value = savedName;
        if (nameEl) nameEl.textContent = savedName || '—';
      }
    }

    lessons.forEach(function (lesson) {
      lesson.addEventListener('toggle', function () {
        if (lesson.open && done[lesson.getAttribute('data-lesson')]) return;
      });
    });
    document.addEventListener('click', function (event) {
      var btn = event.target.closest ? event.target.closest('[data-done]') : null;
      if (!btn) return;
      var id = btn.getAttribute('data-done');
      done[id] = true;
      progress[key] = done;
      writeProgress(progress);
      refresh();
    });

    /* ── quiz ─────────────────────────────────────────────────────────────── */
    var check = document.getElementById('quiz-check');
    if (check) {
      check.addEventListener('click', function () {
        var questions = Array.prototype.slice.call(document.querySelectorAll('.quiz-q'));
        var right = 0;
        questions.forEach(function (q) {
          var answer = Number(q.getAttribute('data-answer'));
          var picked = q.querySelector('input:checked');
          var value = picked ? Number(picked.value) : -1;
          q.classList.toggle('is-right', value === answer);
          q.classList.toggle('is-wrong', value !== answer);
          var why = q.querySelector('.quiz-why');
          if (why) why.hidden = false;
          if (value === answer) right++;
        });
        var pct = questions.length ? Math.round((right / questions.length) * 100) : 0;
        var result = document.getElementById('quiz-result');
        if (result) result.textContent = 'نتيجتك: ' + right + ' من ' + questions.length + ' (' + pct + '%)' + (pct >= 70 ? ' — ممتاز، اجتزت الاختبار ✅' : ' — أعد المحاولة بعد مراجعة الدروس.');
        if (pct >= 70) {
          progress[key + ':quiz'] = true;
          quizDone = true;
          writeProgress(progress);
          refresh();
        }
      });
    }

    /* ── certificate name + print ─────────────────────────────────────────── */
    var input = document.getElementById('cert-input');
    if (input) input.addEventListener('input', function () {
      var name = String(input.value || '').trim();
      var nameEl = document.getElementById('cert-name');
      if (nameEl) nameEl.textContent = name || '—';
      progress[key + ':name'] = name;
      writeProgress(progress);
    });
    var print = document.getElementById('cert-print');
    if (print) print.addEventListener('click', function () { window.print(); });

    refresh();
  }

  function boot() { initHub(); initCourse(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
