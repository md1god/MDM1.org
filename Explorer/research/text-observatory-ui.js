/* Explorer Text Observatory UI — lazy-loaded interactive controls. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirTextObservatoryUI = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function render(host, corpus, O, callbacks) {
    callbacks = callbacks || {};
    if (!host || !O) throw new Error('Text observatory UI needs a host and engine.');
    var words = O.topWords(corpus, { limit: 100, minLength: 2 });
    var phrases = O.repeatedPhrases(corpus, { minWords: 2, maxWords: 4, minAyahs: 2, minSurahs: 2, limit: 100 });
    var lastRelations = null, lastStructural = null;
    function notify() {
      if (typeof callbacks.onResults === 'function') callbacks.onResults({
        termRelations: lastRelations, structuralPatterns: lastStructural
      });
    }
    function wordRows(items) {
      return items.map(function (x) {
        return '<tr><td>' + esc(x.term) + '</td><td>' + x.occurrences + '</td><td>' + x.ayahCount +
          '</td><td>' + x.surahCount + '</td><td>' + esc((x.sampleRefs || []).join('، ')) +
          '</td><td><a class="mf-btn mf-observe-link" href="#" data-no-guard="true" data-obs-candidate="' + esc(x.term) + '">مواضع</a></td></tr>';
      }).join('');
    }
    function phraseRows(items) {
      return items.map(function (x) {
        return '<tr><td>' + esc(x.phrase) + '</td><td>' + x.occurrences + '</td><td>' + x.ayahCount +
          '</td><td>' + x.surahCount + '</td><td>' + esc((x.sampleRefs || []).join('، ')) +
          '</td><td><a class="mf-btn mf-observe-link" href="#" data-no-guard="true" data-obs-candidate="' + esc(x.phrase) + '">مواضع</a></td></tr>';
      }).join('');
    }
    function showCandidate(term) {
      var result = O.searchTerm(corpus, term, { limit: 100 });
      var out = host.querySelector('#obsCandidateOut');
      out.innerHTML = '<h3>مواضع اللفظ: ' + esc(result.term) + '</h3><p class="mf-muted">التكرارات: ' + result.occurrences +
        ' · الآيات: ' + result.ayahCount + ' · السور: ' + result.surahCount + (result.truncated ? ' · يعرض أول 100 موضع' : '') + '</p>' +
        '<div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>المرجع</th><th>السورة</th><th>النص الأصلي</th></tr></thead><tbody>' +
        (result.rows.map(function (x) { return '<tr><td>' + esc(x.ref) + '</td><td>' + esc(x.surahName || x.surah) +
          '</td><td>' + esc(x.text) + '</td></tr>'; }).join('') || '<tr><td colspan="3">لا توجد مواضع مطابقة.</td></tr>') +
        '</tbody></table></div>';
      out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    function bindCandidates() {
      Array.prototype.forEach.call(host.querySelectorAll('[data-obs-candidate]'), function (link) {
        if (link.getAttribute('data-obs-bound') === 'true') return;
        link.setAttribute('data-obs-bound', 'true');
        link.addEventListener('click', function (event) {
          event.preventDefault();
          showCandidate(link.getAttribute('data-obs-candidate') || '');
        });
      });
    }
    host.innerHTML =
      '<div class="mf-card"><h3>أكثر المفردات تكراراً</h3><p class="mf-muted">لا تُحذف كلمات الربط أو الأدوات؛ هذا ترتيب تكراري خام بعد التطبيع، وليس ترتيب أهمية لغوية. اختر «مواضع» لعرض الآيات التي وردت فيها المفردة.</p>' +
      '<div class="mf-observe-filters"><label>بحث في المفردات<input id="obsWordQuery" type="search" maxlength="80" placeholder="اكتب جزءاً من المفردة" /></label><label>الحد الأدنى للآيات<input id="obsWordAyahs" type="number" min="1" max="6236" value="1" /></label><label>الحد الأدنى للسور<input id="obsWordSurahs" type="number" min="1" max="114" value="1" /></label><label>ترتيب النتائج<select id="obsWordSort"><option value="occurrences">التكرار</option><option value="ayahs">عدد الآيات</option><option value="surahs">عدد السور</option><option value="alphabetical">أبجدي</option></select></label></div>' +
      '<p id="obsWordCount" class="mf-muted" aria-live="polite"></p><div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>المفردة المطبّعة</th><th>التكرار</th><th>الآيات</th><th>السور</th><th>نماذج مراجع</th><th>استكشاف</th></tr></thead><tbody id="obsWordRows"></tbody></table></div></div>' +
      '<div class="mf-card"><h3>عبارات متكررة عبر السور</h3><p class="mf-muted">عبارات من كلمتين إلى أربع كلمات ظهرت في آيتين على الأقل ومن سورتين على الأقل. التكرار لا يعني وحده علاقة موضوعية أو دلالة.</p>' +
      '<div class="mf-observe-filters"><label>بحث في العبارات<input id="obsPhraseQuery" type="search" maxlength="100" placeholder="اكتب جزءاً من العبارة" /></label><label>الحد الأدنى للآيات<input id="obsPhraseAyahs" type="number" min="2" max="6236" value="2" /></label><label>الحد الأدنى للسور<input id="obsPhraseSurahs" type="number" min="2" max="114" value="2" /></label><label>ترتيب النتائج<select id="obsPhraseSort"><option value="occurrences">التكرار</option><option value="ayahs">عدد الآيات</option><option value="surahs">عدد السور</option><option value="alphabetical">أبجدي</option></select></label></div>' +
      '<p id="obsPhraseCount" class="mf-muted" aria-live="polite"></p><div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>العبارة المطبّعة</th><th>التكرار</th><th>الآيات</th><th>السور</th><th>نماذج مراجع</th><th>استكشاف</th></tr></thead><tbody id="obsPhraseRows"></tbody></table></div></div>' +
      '<div class="mf-card"><h3>العلاقات اللفظية داخل الآية</h3><p class="mf-muted">يكشف أكثر أزواج المفردات ظهوراً في الآية نفسها. هذه مشاركة موضعية وليست ترادفاً أو علاقة دلالية أو سببية.</p>' +
      '<label>الحد الأدنى للآيات المشتركة<select id="obsRelationMin"><option value="2">آيتان</option><option value="3">3 آيات</option><option value="5">5 آيات</option><option value="10">10 آيات</option></select></label><div class="mf-row-actions"><button class="mf-btn primary" id="obsRelationsRun" type="button">احسب العلاقات اللفظية</button></div><div id="obsRelationsOut" class="mf-muted" aria-live="polite">لم يبدأ تحليل العلاقات بعد.</div></div>' +
      '<div class="mf-card"><h3>الأنماط الموضعية للعبارات</h3><p class="mf-muted">يصنف مواضع تكرار العبارة إلى افتتاح ووسط وختام وفق حد نسبي معلن. هذا وصف لمواضع الورود ولا يثبت تناظراً أو بنية حلقية.</p>' +
      '<div class="mf-observe-filters"><label>الحد الأدنى للآيات<input id="obsStructuralAyahs" type="number" min="2" max="6236" value="3" /></label><label>الحد الأدنى للسور<input id="obsStructuralSurahs" type="number" min="1" max="114" value="2" /></label></div><div class="mf-row-actions"><button class="mf-btn primary" id="obsStructuralRun" type="button">حلل الأنماط الموضعية</button></div><div id="obsStructuralOut" class="mf-muted" aria-live="polite">لم يبدأ تحليل المواضع بعد.</div></div>' + '<div class="mf-card" id="obsCandidateOut" aria-live="polite"><p class="mf-muted">اختر «مواضع» بجانب أي مفردة أو عبارة لعرض الآيات المطابقة ونصها الأصلي هنا.</p></div>';
    function paintWordRows() {
      var result = O.filterRanked(words, { query: host.querySelector('#obsWordQuery').value,
        minAyahs: host.querySelector('#obsWordAyahs').value, minSurahs: host.querySelector('#obsWordSurahs').value,
        sortBy: host.querySelector('#obsWordSort').value, limit: 25 });
      host.querySelector('#obsWordCount').textContent = 'النتائج المطابقة: ' + result.total + (result.truncated ? ' · يعرض أول 25' : '');
      host.querySelector('#obsWordRows').innerHTML = wordRows(result.rows) || '<tr><td colspan="6">لا توجد نتائج بهذه المرشحات.</td></tr>';
      bindCandidates();
    }
    function paintPhraseRows() {
      var result = O.filterRanked(phrases, { query: host.querySelector('#obsPhraseQuery').value,
        minAyahs: host.querySelector('#obsPhraseAyahs').value, minSurahs: host.querySelector('#obsPhraseSurahs').value,
        sortBy: host.querySelector('#obsPhraseSort').value, limit: 30 });
      host.querySelector('#obsPhraseCount').textContent = 'النتائج المطابقة: ' + result.total + (result.truncated ? ' · يعرض أول 30' : '');
      host.querySelector('#obsPhraseRows').innerHTML = phraseRows(result.rows) || '<tr><td colspan="6">لا توجد نتائج بهذه المرشحات.</td></tr>';
      bindCandidates();
    }
    paintWordRows(); paintPhraseRows();
    ['obsWordQuery', 'obsWordAyahs', 'obsWordSurahs', 'obsWordSort'].forEach(function (id) {
      host.querySelector('#' + id).addEventListener(id.indexOf('Query') >= 0 ? 'input' : 'change', paintWordRows);
    });
    ['obsPhraseQuery', 'obsPhraseAyahs', 'obsPhraseSurahs', 'obsPhraseSort'].forEach(function (id) {
      host.querySelector('#' + id).addEventListener(id.indexOf('Query') >= 0 ? 'input' : 'change', paintPhraseRows);
    });
    host.querySelector('#obsRelationsRun').addEventListener('click', function () {
      var button = host.querySelector('#obsRelationsRun'), out = host.querySelector('#obsRelationsOut');
      button.disabled = true; out.textContent = 'جارٍ حساب الأزواج على مستوى الآيات…';
      root.setTimeout(function () {
        try {
          lastRelations = O.termRelations(corpus, { minLength: 3, minSharedAyahs: Number(host.querySelector('#obsRelationMin').value) || 2, maxTerms: 40, limit: 80 });
          out.innerHTML = '<p>المفردات المرشحة: ' + lastRelations.candidateTermCount + ' · الآيات في النطاق: ' + lastRelations.scopeAyahs + ' · الأزواج المعروضة: ' + lastRelations.relations.length + '.</p>' +
            '<div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>اللفظ الأول</th><th>اللفظ الثاني</th><th>آيات مشتركة</th><th>Jaccard</th><th>Lift</th><th>PMI</th></tr></thead><tbody>' +
            (lastRelations.relations.map(function (x) { return '<tr><td>' + esc(x.left) + '</td><td>' + esc(x.right) + '</td><td>' + x.sharedAyahs + '</td><td>' + x.jaccard + '</td><td>' + x.lift + '</td><td>' + (x.pmiBits == null ? '—' : x.pmiBits) + '</td></tr>'; }).join('') || '<tr><td colspan="6">لا توجد أزواج تحقق الحد المحدد.</td></tr>') +
            '</tbody></table></div><p class="mf-muted">' + esc(lastRelations.note) + '</p>';
          notify();
        } catch (error) { out.textContent = 'تعذر حساب العلاقات: ' + (error.message || String(error)); }
        finally { button.disabled = false; }
      }, 0);
    });
    host.querySelector('#obsStructuralRun').addEventListener('click', function () {
      var button = host.querySelector('#obsStructuralRun'), out = host.querySelector('#obsStructuralOut');
      button.disabled = true; out.textContent = 'جارٍ فحص مواضع العبارات المتكررة…';
      root.setTimeout(function () {
        try {
          lastStructural = O.structuralPatterns(corpus, { minWords: 2, maxWords: 3,
            minAyahs: Number(host.querySelector('#obsStructuralAyahs').value) || 3,
            minSurahs: Number(host.querySelector('#obsStructuralSurahs').value) || 2,
            edgeRatio: 0.2, limit: 50 });
          out.innerHTML = '<p>العبارات المرشحة: ' + lastStructural.candidateCount + ' · حد الافتتاح والختام: ' + (lastStructural.edgeRatio * 100) + '% من طول السورة.</p>' +
            '<div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>العبارة</th><th>التكرار</th><th>الآيات</th><th>السور</th><th>افتتاح</th><th>وسط</th><th>ختام</th><th>استكشاف</th></tr></thead><tbody>' +
            (lastStructural.candidates.map(function (x) { return '<tr><td>' + esc(x.phrase) + '</td><td>' + x.occurrences + '</td><td>' + x.ayahCount + '</td><td>' + x.surahCount + '</td><td>' + x.positionCounts.opening + '</td><td>' + x.positionCounts.middle + '</td><td>' + x.positionCounts.closing + '</td><td><a class="mf-btn mf-observe-link" href="#" data-no-guard="true" data-obs-candidate="' + esc(x.phrase) + '">مواضع</a></td></tr>'; }).join('') || '<tr><td colspan="8">لا توجد عبارات تحقق الحدود الحالية.</td></tr>') +
            '</tbody></table></div><p class="mf-muted">' + esc(lastStructural.note) + '</p>';
          bindCandidates();
          notify();
        } catch (error) { out.textContent = 'تعذر تحليل المواضع: ' + (error.message || String(error)); }
        finally { button.disabled = false; }
      }, 0);
    });
    notify();
    return { get termRelations() { return lastRelations; }, get structuralPatterns() { return lastStructural; } };
  }
  return { render: render };
}));
