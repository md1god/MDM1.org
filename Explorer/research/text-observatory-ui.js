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
    var lastRelations = null, lastStructural = null, lastStructuralTest = null, lastPermutation = null, lastPermutationPlan = null, permutationRuns = Object.create(null);
    function notify() {
      if (typeof callbacks.onResults === 'function') callbacks.onResults({
        termRelations: lastRelations, structuralPatterns: lastStructural, structuralPositionTest: lastStructuralTest, permutation: lastPermutation, permutationPlan: lastPermutationPlan, permutationRuns: permutationRuns
      });
    }
    function wordRows(items) {
      return items.map(function (x) {
        return '<tr><td>' + esc(x.term) + '</td><td>' + x.occurrences + '</td><td>' + x.ayahCount +
          '</td><td>' + x.surahCount + '</td><td>' + esc((x.sampleRefs || []).join('، ')) +
          '</td><td>' + candidateDetails(x.term) + '</td></tr>';
      }).join('');
    }
    function phraseRows(items) {
      return items.map(function (x) {
        return '<tr><td>' + esc(x.phrase) + '</td><td>' + x.occurrences + '</td><td>' + x.ayahCount +
          '</td><td>' + x.surahCount + '</td><td>' + esc((x.sampleRefs || []).join('، ')) +
          '</td><td>' + candidateDetails(x.phrase) + '</td></tr>';
      }).join('');
    }
    function candidateDetails(term) {
      var result = O.searchTerm(corpus, term, { limit: 3 });
      return '<details><summary>مواضع (' + result.ayahCount + ')</summary><ul>' +
        (result.rows.map(function (x) { return '<li><strong>' + esc(x.ref) + ' · ' + esc(x.surahName || x.surah) +
          '</strong><div>' + esc(x.text) + '</div></li>'; }).join('') || '<li>لا توجد مواضع مطابقة.</li>') +
        '</ul></details>';
    }
    host.innerHTML =
      '<div class="mf-card"><h3>أكثر المفردات تكراراً</h3><p class="mf-muted">لا تُحذف كلمات الربط أو الأدوات؛ هذا ترتيب تكراري خام بعد التطبيع، وليس ترتيب أهمية لغوية. اختر «مواضع» لعرض الآيات التي وردت فيها المفردة.</p>' +
      '<div class="mf-observe-filters"><label>بحث في المفردات<input id="obsWordQuery" type="search" maxlength="80" placeholder="اكتب جزءاً من المفردة" /></label><label>الحد الأدنى للآيات<input id="obsWordAyahs" type="number" min="1" max="6236" value="1" /></label><label>الحد الأدنى للسور<input id="obsWordSurahs" type="number" min="1" max="114" value="1" /></label><label>ترتيب النتائج<select id="obsWordSort"><option value="occurrences">التكرار</option><option value="ayahs">عدد الآيات</option><option value="surahs">عدد السور</option><option value="alphabetical">أبجدي</option></select></label></div>' +
      '<p id="obsWordCount" class="mf-muted" aria-live="polite"></p><div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>المفردة المطبّعة</th><th>التكرار</th><th>الآيات</th><th>السور</th><th>نماذج مراجع</th><th>استكشاف</th></tr></thead><tbody id="obsWordRows"></tbody></table></div></div>' +
      '<div class="mf-card"><h3>عبارات متكررة عبر السور</h3><p class="mf-muted">عبارات من كلمتين إلى أربع كلمات ظهرت في آيتين على الأقل ومن سورتين على الأقل. التكرار لا يعني وحده علاقة موضوعية أو دلالة.</p>' +
      '<div class="mf-observe-filters"><label>بحث في العبارات<input id="obsPhraseQuery" type="search" maxlength="100" placeholder="اكتب جزءاً من العبارة" /></label><label>الحد الأدنى للآيات<input id="obsPhraseAyahs" type="number" min="2" max="6236" value="2" /></label><label>الحد الأدنى للسور<input id="obsPhraseSurahs" type="number" min="2" max="114" value="2" /></label><label>ترتيب النتائج<select id="obsPhraseSort"><option value="occurrences">التكرار</option><option value="ayahs">عدد الآيات</option><option value="surahs">عدد السور</option><option value="alphabetical">أبجدي</option></select></label></div>' +
      '<p id="obsPhraseCount" class="mf-muted" aria-live="polite"></p><div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>العبارة المطبّعة</th><th>التكرار</th><th>الآيات</th><th>السور</th><th>نماذج مراجع</th><th>استكشاف</th></tr></thead><tbody id="obsPhraseRows"></tbody></table></div></div>' +
      '<div class="mf-card"><h3>العلاقات اللفظية داخل الآية</h3><p class="mf-muted">يقارن المحرك التشارك المرصود بنموذج فوق هندسي، ويصحح تعدد المقارنات بطريقة Benjamini-Hochberg. p-value وq-value مؤشرات استكشافية لا تثبت علاقة دلالية أو سببية أو قصدية.</p>' +
      '<label>الحد الأدنى للآيات المشتركة<select id="obsRelationMin"><option value="2">آيتان</option><option value="3">3 آيات</option><option value="5">5 آيات</option><option value="10">10 آيات</option></select></label><div class="mf-row-actions"><button class="mf-btn primary" id="obsRelationsRun" type="button" data-no-guard="true">احسب العلاقات اللفظية</button></div><div id="obsRelationsOut" class="mf-muted" aria-live="polite">لم يبدأ تحليل العلاقات بعد.</div></div>' +
      '<div class="mf-card"><h3>اختبار التبديل بهوامش ثابتة</h3><p class="mf-muted">حدد المفردات والفرضية قبل التشغيل. يبدل الاختبار وجود المفردات بين الآيات مع الحفاظ على عدد المفردات المحددة في كل آية وعدد الآيات لكل مفردة. هذا نموذج صفري مستقل عن الاختبار فوق الهندسي السابق.</p>' +
      '<label>المفردات المحددة مسبقاً (افصل بينها بفواصل)<input id="obsPermTerms" type="text" maxlength="500" placeholder="الله، الرحمن، الرحيم" /></label>' +
      '<label>الفرضية قبل التشغيل<input id="obsPermHypothesis" type="text" maxlength="500" placeholder="هل يزيد التشارك بين هذه المفردات على المتوقع؟" /></label>' +
      '<label>النموذج الصفري<select id="obsPermModel"><option value="fixed">هوامش الآية والمفردة ثابتة بدقة</option><option value="length">تبديل داخل فئات طول الآية</option></select></label>' +
      '<div class="mf-observe-filters"><label>عدد التبديلات (99–5000)<input id="obsPermRuns" type="number" min="99" max="5000" step="100" value="499" /></label><label>البذرة<input id="obsPermSeed" type="text" maxlength="40" value="20261219" /></label><label>السلاسل المستقلة لنموذج الهوامش الثابتة (2–4)<input id="obsPermChains" type="number" min="2" max="4" step="1" value="2" /></label></div>' +
      '<div class="mf-row-actions"><button class="mf-btn primary" id="obsPermutationRun" type="button" data-no-guard="true">سجل الخطة وشغل الاختبار</button></div><div id="obsPermutationOut" class="mf-muted" aria-live="polite">لم تسجل خطة أو تشغل اختبار التبديل بعد.</div></div>' +
      '<div class="mf-card"><h3>الأنماط الموضعية للعبارات</h3><p class="mf-muted">يصنف مواضع تكرار العبارة إلى افتتاح ووسط وختام وفق حد نسبي معلن. هذا وصف لمواضع الورود ولا يثبت تناظراً أو بنية حلقية.</p>' +
      '<div class="mf-observe-filters"><label>الحد الأدنى للآيات<input id="obsStructuralAyahs" type="number" min="2" max="6236" value="3" /></label><label>الحد الأدنى للسور<input id="obsStructuralSurahs" type="number" min="1" max="114" value="2" /></label></div><div class="mf-row-actions"><button class="mf-btn primary" id="obsStructuralRun" type="button" data-no-guard="true">حلل الأنماط الموضعية</button></div><div id="obsStructuralOut" class="mf-muted" aria-live="polite">لم يبدأ تحليل المواضع بعد.</div></div>' +
      '<div class="mf-card"><h3>اختبار التوزيع الموضعي بنموذج تبديل داخل السورة</h3><p class="mf-muted">يخلط مواقع آيات كل عبارة داخل كل سورة مع تثبيت عدد آيات ورود العبارة في كل سورة. يختبر اختلاف توزيع افتتاح ووسط وختام، ولا يختبر أو يثبت بنية حلقية.</p>' +
      '<div class="mf-observe-filters"><label>عدد التبديلات (99–5000)<input id="obsStructuralPermutations" type="number" min="99" max="5000" value="199" /></label><label>البذرة<input id="obsStructuralSeed" type="text" maxlength="40" value="20261220" /></label></div>' +
      '<div class="mf-row-actions"><button class="mf-btn primary" id="obsStructuralTest" type="button" data-no-guard="true">اختبر التوزيع الموضعي</button></div><div id="obsStructuralTestOut" class="mf-muted" aria-live="polite">لم يبدأ الاختبار الموضعي بعد.</div></div>';
    function paintWordRows() {
      var result = O.filterRanked(words, { query: host.querySelector('#obsWordQuery').value,
        minAyahs: host.querySelector('#obsWordAyahs').value, minSurahs: host.querySelector('#obsWordSurahs').value,
        sortBy: host.querySelector('#obsWordSort').value, limit: 25 });
      host.querySelector('#obsWordCount').textContent = 'النتائج المطابقة: ' + result.total + (result.truncated ? ' · يعرض أول 25' : '');
      host.querySelector('#obsWordRows').innerHTML = wordRows(result.rows) || '<tr><td colspan="6">لا توجد نتائج بهذه المرشحات.</td></tr>';
    }
    function paintPhraseRows() {
      var result = O.filterRanked(phrases, { query: host.querySelector('#obsPhraseQuery').value,
        minAyahs: host.querySelector('#obsPhraseAyahs').value, minSurahs: host.querySelector('#obsPhraseSurahs').value,
        sortBy: host.querySelector('#obsPhraseSort').value, limit: 30 });
      host.querySelector('#obsPhraseCount').textContent = 'النتائج المطابقة: ' + result.total + (result.truncated ? ' · يعرض أول 30' : '');
      host.querySelector('#obsPhraseRows').innerHTML = phraseRows(result.rows) || '<tr><td colspan="6">لا توجد نتائج بهذه المرشحات.</td></tr>';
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
      try {
        lastRelations = O.termRelations(corpus, { minLength: 3, minSharedAyahs: Number(host.querySelector('#obsRelationMin').value) || 2, maxTerms: 40, limit: 80 });
        out.innerHTML = '<p>المفردات المرشحة: ' + lastRelations.candidateTermCount + ' · الآيات في النطاق: ' + lastRelations.scopeAyahs + ' · الأزواج المختبرة: ' + lastRelations.testedPairCount + ' · الأزواج المعروضة: ' + lastRelations.relations.length + '.</p>' +
          '<div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>اللفظ الأول</th><th>اللفظ الثاني</th><th>آيات مشتركة</th><th>Jaccard</th><th>Lift</th><th>PMI</th><th>p-value</th><th>q-value</th></tr></thead><tbody>' +
          (lastRelations.relations.map(function (x) { return '<tr><td>' + esc(x.left) + '</td><td>' + esc(x.right) + '</td><td>' + x.sharedAyahs + '</td><td>' + x.jaccard + '</td><td>' + x.lift + '</td><td>' + (x.pmiBits == null ? '—' : x.pmiBits) + '</td><td>' + x.pValue.toExponential(3) + '</td><td>' + x.qValue.toExponential(3) + '</td></tr>'; }).join('') || '<tr><td colspan="8">لا توجد أزواج تحقق الحد المحدد.</td></tr>') +
          '</tbody></table></div><p class="mf-muted">' + esc(lastRelations.note) + '</p>';
        notify();
        if (typeof callbacks.onExperiment === 'function') callbacks.onExperiment({ kind: 'term-relations', plan: { hypothesis: 'توجد أزواج مفردات يزيد تشاركها في الآيات على المتوقع وفق النموذج فوق الهندسي.', nullHypothesis: 'لا يزيد التشارك على المتوقع وفق نموذج السحب العشوائي بهوامش التكرار.', alternativeHypothesis: 'يزيد التشارك المرصود على المتوقع وفق النموذج المحدد.', parameters: { minLength: 3, minSharedAyahs: Number(host.querySelector('#obsRelationMin').value) || 2, maxTerms: 40, limit: 80 }, selection: { candidateTermCount: lastRelations.candidateTermCount, testedPairCount: lastRelations.testedPairCount }, normalization: { algorithm: lastRelations.algorithm }, multiplicity: { method: 'Benjamini-Hochberg', family: 'all-selected-term-pairs' }, unitOfAnalysis: 'ayah-presence' }, result: lastRelations });
      } catch (error) { out.textContent = 'تعذر حساب العلاقات: ' + (error.message || String(error)); }
      finally { button.disabled = false; }
    });
    host.querySelector('#obsPermutationRun').addEventListener('click', async function () {
      var button = host.querySelector('#obsPermutationRun'), out = host.querySelector('#obsPermutationOut');
      var rawTerms = host.querySelector('#obsPermTerms').value.split(/[،,]/).map(function (x) { return x.trim(); }).filter(Boolean);
      var hypothesis = host.querySelector('#obsPermHypothesis').value.trim();
      var permutations = Number(host.querySelector('#obsPermRuns').value);
      var seed = host.querySelector('#obsPermSeed').value.trim();
      var chainCount = Number(host.querySelector('#obsPermChains').value);
      var selectedTerms = [], invalidTerm = false;
      rawTerms.forEach(function (term) {
        var tokens = O.tokenize(term);
        if (tokens.length !== 1) invalidTerm = true;
        else selectedTerms.push(tokens[0]);
      });
      if (invalidTerm) { out.textContent = 'يجب إدخال كل مفردة منفردة دون عبارات متعددة الكلمات.'; return; }
      if (selectedTerms.length < 2 || selectedTerms.length > 40) { out.textContent = 'حدد من مفردتين إلى 40 مفردة قبل التشغيل.'; return; }
      if (new Set(selectedTerms).size !== selectedTerms.length) { out.textContent = 'توجد مفردة مكررة في القائمة؛ احذف التكرار قبل التشغيل.'; return; }
      if (!hypothesis) { out.textContent = 'اكتب الفرضية قبل التشغيل حتى تسجل ضمن خطة التحليل.'; return; }
      if (!Number.isInteger(permutations) || permutations < 99 || permutations > 5000) { out.textContent = 'عدد التبديلات يجب أن يكون بين 99 و5000.'; return; }
      if (!seed) { out.textContent = 'أدخل بذرة ثابتة لإعادة التجربة.'; return; }
      if (!Number.isInteger(chainCount) || chainCount < 2 || chainCount > 4) { out.textContent = 'عدد السلاسل المستقلة يجب أن يكون بين 2 و4.'; return; }
      var model = host.querySelector('#obsPermModel').value;
      lastPermutationPlan = { hypothesis: hypothesis, selectedTerms: selectedTerms.slice(), permutations: permutations,
        seed: seed, chainCount: model === 'fixed' ? chainCount : 1, recordedAt: new Date().toISOString(), algorithm: model === 'length' ? 'length-stratified-term-presence-shuffle' : 'text-observatory-fixed-margin-switch-v1', nullModel: model };
      notify();
      button.disabled = true;
      out.textContent = 'سجلت خطة التحليل قبل التشغيل: ' + JSON.stringify(lastPermutationPlan) + ' — جار تحميل محرك التبديل…';
      try {
        if (typeof callbacks.loadPermutation !== 'function') throw new Error('محمل محرك التبديل غير متاح.');
        var P = await callbacks.loadPermutation();
        if (!P || typeof P.run !== 'function') throw new Error('محرك التبديل غير متاح.');
        var runTest = model === 'length' ? P.runLengthStratified : P.run;
        if (typeof runTest !== 'function') throw new Error('النموذج الصفري المختار غير متاح.');
        var runOptions = { selectedTerms: selectedTerms, hypothesis: hypothesis,
          permutations: permutations, seed: seed, minLength: 1, maxTerms: selectedTerms.length };
        var result = model === 'fixed'
          ? P.runMultiChain(corpus, Object.assign({}, runOptions, { chainCount: chainCount }))
          : runTest(corpus, runOptions);
        if (!result.ok) throw new Error(result.reason === 'selected_terms_not_found'
          ? 'مفردات غير موجودة بعد التطبيع: ' + result.missingTerms.join('، ')
          : 'البيانات غير كافية للاختبار.');
        lastPermutation = result;
        permutationRuns[model] = { plan: lastPermutationPlan, result: result };
        if (typeof callbacks.onExperiment === 'function') callbacks.onExperiment({ kind: 'permutation-' + model, plan: { hypothesis: hypothesis, nullHypothesis: 'لا يزيد التشارك المرصود على المتوقع وفق النموذج الصفري المختار.', alternativeHypothesis: 'يزيد التشارك المرصود على المتوقع وفق النموذج الصفري المختار.', parameters: { model: model, permutations: permutations, seed: seed, chainCount: lastPermutationPlan.chainCount, algorithm: lastPermutationPlan.algorithm }, selection: { terms: selectedTerms.slice(), candidateTermCount: result.candidateTermCount, testedPairCount: result.testedPairCount }, normalization: { algorithm: result.algorithm || O.ALGORITHM }, multiplicity: { method: 'Benjamini-Hochberg', family: 'all-selected-term-pairs' }, unitOfAnalysis: 'ayah-term-presence', seed: seed, repetitions: permutations }, result: result });
        var multiChain = result.multiChain === true;
        var primaryResult = multiChain ? result.chains[0] : result;
        var primaryResults = primaryResult.results;
        var chainSummary = multiChain ? '<p>سلاسل مستقلة: ' + result.chainCount + ' · البذور: ' + result.independentSeeds.join('، ') +
          ' · أكبر R-hat معياري: ' + (result.convergenceScreen.maxRHat == null ? 'غير متاح' : result.convergenceScreen.maxRHat) +
          ' · أقل ESS أساسي: ' + (result.convergenceScreen.minBulkEffectiveSampleSize == null ? 'غير متاح' : result.convergenceScreen.minBulkEffectiveSampleSize) +
          ' · أقل ESS طرفي: ' + (result.convergenceScreen.minTailEffectiveSampleSize == null ? 'غير متاح' : result.convergenceScreen.minTailEffectiveSampleSize) +
          ' · الأزواج التي اجتازت الفحص: ' + result.convergenceScreen.passedPairCount + ' من ' + result.testedPairCount + '.</p>' +
          (result.convergenceScreen.allPairsPassed ? '<p class="mf-note">اجتازت كل الأزواج حدود التشخيص المحددة؛ هذا فحص Monte Carlo وليس إثباتاً للتقارب أو صحة النموذج.</p>' :
            '<p class="mf-warn">بعض الأزواج لم تجتز تشخيصات التقارب أو حجم العينة الفعّال؛ لا تعتبر نتائجها مستقرة. زد عدد الخطوات أو غيّر البذور وأعد الفحص.</p>') : '';
        out.innerHTML = '<p>النموذج الصفري: ' + (result.nullModel === 'length-stratified-term-presence-shuffle' ? 'تبديل داخل فئات طول الآية' : 'هوامش ثابتة') + ' · المفردات: ' + primaryResult.candidateTermCount +
          ' · الأزواج المختبرة: ' + primaryResult.testedPairCount + ' · التبديلات لكل سلسلة: ' + primaryResult.parameters.permutations +
          ' · البذرة الأساسية: ' + esc(String(multiChain ? lastPermutationPlan.seed : primaryResult.parameters.seed)) + '.</p>' + chainSummary +
          '<p>التبديلات المقبولة: ' + (primaryResult.diagnostics.acceptedSwaps == null ? 'غير منطبق' : primaryResult.diagnostics.acceptedSwaps) + ' من ' + (primaryResult.diagnostics.attemptedSwaps == null ? 'غير منطبق' : primaryResult.diagnostics.attemptedSwaps) +
          (primaryResult.diagnostics.minEffectiveSampleSize == null ? '' : ' · أقل حجم عينة فعّال أحادي السلسلة: ' + primaryResult.diagnostics.minEffectiveSampleSize + ' · وسيط حجم العينة الفعّال: ' + primaryResult.diagnostics.medianEffectiveSampleSize + ' · أعلى ارتباط ذاتي عند الإزاحة الأولى: ' + primaryResult.diagnostics.maxLag1Autocorrelation) +
          ' · حفظ هوامش الآيات: ' + (primaryResult.diagnostics.rowMarginsPreserved == null ? 'غير محفوظة في هذا النموذج' : primaryResult.diagnostics.rowMarginsPreserved) + ' · حفظ هوامش المفردات: ' + (primaryResult.diagnostics.columnMarginsPreserved == null ? primaryResult.diagnostics.termFrequenciesWithinLengthStrata : primaryResult.diagnostics.columnMarginsPreserved) + ' · اتساق العدادات: ' + (primaryResult.diagnostics.pairCountsConsistent == null ? 'غير منطبق' : primaryResult.diagnostics.pairCountsConsistent) + '.</p>' +
          (primaryResult.diagnostics.mixingWarning ? '<p class="mf-warn">تحذير: حركة سلسلة التبديل محدودة في هذه الجولة؛ زد عدد الخطوات وأعد التجربة ببذرة مستقلة.</p>' : '') +
          '<div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>المفردة الأولى</th><th>الثانية</th><th>المشترك المرصود</th><th>متوسط الصفر</th><th>حجم الأثر</th><th>فاصل الأثر 95%</th><th>p تجريبية</th><th>q مصححة</th>' +
          (multiChain ? '<th>p وq لكل سلسلة</th><th>R-hat</th><th>ESS أساسي</th><th>ESS طرفي</th>' : '') +
          '</tr></thead><tbody>' +
          primaryResults.map(function (x, index) {
            var diagnostic = multiChain ? result.pairDiagnostics[index].diagnostics : null;
            var perChain = multiChain ? result.chains.map(function (chain, chainIndex) {
              var pair = chain.results[index];
              return 'س' + (chainIndex + 1) + ': ' + pair.empiricalPValue.toExponential(2) + ' / ' + pair.qValue.toExponential(2);
            }).join(' · ') : '';
            return '<tr><td>' + esc(x.left) + '</td><td>' + esc(x.right) + '</td><td>' + x.observedSharedAyahs +
              '</td><td>' + x.nullMean + '</td><td>' + x.effect + '</td><td>' + x.effectInterval95[0] + ' إلى ' + x.effectInterval95[1] +
              '</td><td>' + x.empiricalPValue.toExponential(3) + '</td><td>' + x.qValue.toExponential(3) + '</td>' +
              (multiChain ? '<td>' + perChain + '</td><td>' + (diagnostic.rHat == null ? 'غير متاح' : diagnostic.rHat) +
                '</td><td>' + (diagnostic.bulkEffectiveSampleSize == null ? 'غير متاح' : diagnostic.bulkEffectiveSampleSize) +
                '</td><td>' + (diagnostic.tailEffectiveSampleSize == null ? 'غير متاح' : diagnostic.tailEffectiveSampleSize) + '</td>' : '') +
              '</tr>';
          }).join('') +
          '</tbody></table></div><p class="mf-muted">' + esc(primaryResult.note) + '</p>';
        if (permutationRuns.fixed && permutationRuns.length) {
          var fixedPlan = permutationRuns.fixed.plan, lengthPlan = permutationRuns.length.plan;
          var samePlan = fixedPlan.hypothesis === lengthPlan.hypothesis &&
            fixedPlan.permutations === lengthPlan.permutations && String(fixedPlan.seed) === String(lengthPlan.seed) &&
            JSON.stringify(fixedPlan.selectedTerms) === JSON.stringify(lengthPlan.selectedTerms);
          if (!samePlan) {
            out.innerHTML += '<p class="mf-warn">تم تشغيل النموذجين بخطط مختلفة؛ لا تعرض مقارنة مباشرة. أعد تشغيلهما بالمفردات والفرضية والبذرة وعدد التبديلات نفسها.</p>';
          } else {
            var fixedMap = Object.create(null), lengthMap = Object.create(null);
            var fixedResult = permutationRuns.fixed.result.multiChain ? permutationRuns.fixed.result.chains[0] : permutationRuns.fixed.result;
            var lengthResult = permutationRuns.length.result;
            fixedResult.results.forEach(function (x) { fixedMap[x.left + '\\u0000' + x.right] = x; });
            lengthResult.results.forEach(function (x) { lengthMap[x.left + '\\u0000' + x.right] = x; });
            var comparisonKeys = Object.keys(fixedMap).filter(function (key) { return !!lengthMap[key]; });
            out.innerHTML += '<h4>مقارنة النموذجين الصفريين</h4><div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>الزوج</th><th>أثر الهوامش الثابتة</th><th>q الهوامش الثابتة</th><th>أثر فئات الطول</th><th>q فئات الطول</th></tr></thead><tbody>' +
              comparisonKeys.map(function (key) { var a = fixedMap[key], b = lengthMap[key]; return '<tr><td>' + esc(a.left + ' × ' + a.right) + '</td><td>' + a.effect + '</td><td>' + a.qValue.toExponential(3) + '</td><td>' + b.effect + '</td><td>' + b.qValue.toExponential(3) + '</td></tr>'; }).join('') +
              '</tbody></table></div><p class="mf-muted">هذه مقارنة بين نموذجين صفريين مختلفين؛ لا تجمع قيمهما أو تختَر النتيجة الأصغر بوصفها النتيجة النهائية.</p>';
          }
        }
        notify();
      } catch (error) { out.textContent = 'تعذر تشغيل اختبار التبديل: ' + (error.message || String(error)); }
      finally { button.disabled = false; }
    });
    host.querySelector('#obsStructuralRun').addEventListener('click', function () {
      var button = host.querySelector('#obsStructuralRun'), out = host.querySelector('#obsStructuralOut');
      button.disabled = true; out.textContent = 'جارٍ فحص مواضع العبارات المتكررة…';
      try {
        lastStructural = O.structuralPatterns(corpus, { minWords: 2, maxWords: 3,
          minAyahs: Number(host.querySelector('#obsStructuralAyahs').value) || 3,
          minSurahs: Number(host.querySelector('#obsStructuralSurahs').value) || 2,
          edgeRatio: 0.2, limit: 50 });
        if (typeof callbacks.onExperiment === 'function') callbacks.onExperiment({ kind: 'structural-patterns', plan: { hypothesis: 'توجد عبارات متكررة ذات توزيع موضعي غير متجانس بين افتتاح السور ووسطها وختامها.', nullHypothesis: 'التوزيع الموضعي وصف للورود ولا يفترض بنية خاصة.', alternativeHypothesis: 'تظهر فروق وصفية في توزيع مواضع الورود وفق الحدود المحددة.', parameters: { minWords: 2, maxWords: 3, minAyahs: Number(host.querySelector('#obsStructuralAyahs').value) || 3, minSurahs: Number(host.querySelector('#obsStructuralSurahs').value) || 2, edgeRatio: 0.2, limit: 50 }, selection: { candidateCount: lastStructural.candidateCount }, normalization: { algorithm: lastStructural.algorithm }, multiplicity: { method: 'not_applicable', family: 'descriptive' }, unitOfAnalysis: 'ayah-position-within-surah' }, result: lastStructural });
        out.innerHTML = '<p>العبارات المرشحة: ' + lastStructural.candidateCount + ' · حد الافتتاح والختام: ' + (lastStructural.edgeRatio * 100) + '% من طول السورة.</p>' +
          '<div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>العبارة</th><th>التكرار</th><th>الآيات</th><th>السور</th><th>افتتاح</th><th>وسط</th><th>ختام</th><th>استكشاف</th></tr></thead><tbody>' +
          (lastStructural.candidates.map(function (x) { return '<tr><td>' + esc(x.phrase) + '</td><td>' + x.occurrences + '</td><td>' + x.ayahCount + '</td><td>' + x.surahCount + '</td><td>' + x.positionCounts.opening + '</td><td>' + x.positionCounts.middle + '</td><td>' + x.positionCounts.closing + '</td><td>' + candidateDetails(x.phrase) + '</td></tr>'; }).join('') || '<tr><td colspan="8">لا توجد عبارات تحقق الحدود الحالية.</td></tr>') +
          '</tbody></table></div><p class="mf-muted">' + esc(lastStructural.note) + '</p>';
        notify();
      } catch (error) { out.textContent = 'تعذر تحليل المواضع: ' + (error.message || String(error)); }
      finally { button.disabled = false; }
    });
    host.querySelector('#obsStructuralTest').addEventListener('click', async function () {
      var button = host.querySelector('#obsStructuralTest'), out = host.querySelector('#obsStructuralTestOut');
      var permutations = Number(host.querySelector('#obsStructuralPermutations').value);
      var seed = host.querySelector('#obsStructuralSeed').value.trim();
      if (!Number.isInteger(permutations) || permutations < 99 || permutations > 5000) {
        out.textContent = 'عدد التبديلات يجب أن يكون بين 99 و5000.'; return;
      }
      if (!seed) { out.textContent = 'أدخل بذرة ثابتة لإعادة التجربة.'; return; }
      button.disabled = true; out.textContent = 'جارٍ تحميل محرك الاختبار الموضعي…';
      try {
        if (typeof callbacks.loadStructuralTest !== 'function') throw new Error('محمل اختبار التوزيع الموضعي غير متاح.');
        var StructuralTest = await callbacks.loadStructuralTest();
        if (!StructuralTest || typeof StructuralTest.run !== 'function') throw new Error('محرك الاختبار الموضعي غير متاح.');
        var parameters = { minWords: 2, maxWords: 3,
          minAyahs: Number(host.querySelector('#obsStructuralAyahs').value) || 3,
          minSurahs: Number(host.querySelector('#obsStructuralSurahs').value) || 2,
          edgeRatio: 0.2, permutations: permutations, seed: seed, maxTests: 250, limit: 50 };
        lastStructuralTest = StructuralTest.run(corpus, parameters);
        if (!lastStructuralTest.ok) throw new Error('تعذر اختبار corpus الحالي.');
        notify();
        if (typeof callbacks.onExperiment === 'function') callbacks.onExperiment({
          kind: 'structural-position-test',
          plan: { hypothesis: lastStructuralTest.hypothesis,
            nullHypothesis: 'تتبادل مواضع آيات ورود كل عبارة داخل كل سورة مع تثبيت عدد آيات ورودها في السورة.',
            alternativeHypothesis: lastStructuralTest.alternative,
            parameters: parameters,
            selection: { candidatePhraseCount: lastStructuralTest.candidatePhraseCount, testedPhraseCount: lastStructuralTest.testedPhraseCount },
            normalization: { algorithm: lastStructuralTest.observatoryAlgorithm },
            multiplicity: { method: 'Benjamini-Hochberg', family: 'all-tested-phrases-selected-by-ayah-and-surah-frequency' },
            unitOfAnalysis: lastStructuralTest.unit, seed: seed, repetitions: permutations
          }, result: lastStructuralTest
        });
        out.innerHTML = '<p>العبارات المرشحة: ' + lastStructuralTest.candidatePhraseCount +
          ' · العبارات المختبرة: ' + lastStructuralTest.testedPhraseCount +
          (lastStructuralTest.truncated ? ' · تم تحديد عائلة الاختبار بأعلى 250 عبارة حسب عدد آيات الورود وعدد السور ثم ترتيب العبارة.' : '') +
          ' · التبديلات: ' + permutations + ' · البذرة: ' + esc(seed) + '.</p>' +
          '<div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>العبارة</th><th>الآيات</th><th>السور</th><th>المواضع المرصودة</th><th>المتوقع</th><th>فرق حصة الحواف</th><th>إحصاء الاختبار</th><th>حد 95% للصفر</th><th>p</th><th>q</th><th>مواضع</th></tr></thead><tbody>' +
          (lastStructuralTest.results.map(function (x) {
            return '<tr><td>' + esc(x.phrase) + '</td><td>' + x.ayahCount + '</td><td>' + x.surahCount +
              '</td><td>' + x.observedPositionCounts.opening + ' / ' + x.observedPositionCounts.middle + ' / ' + x.observedPositionCounts.closing +
              '</td><td>' + x.expectedPositionCounts.opening + ' / ' + x.expectedPositionCounts.middle + ' / ' + x.expectedPositionCounts.closing +
              '</td><td>' + x.edgeShareDifference + '</td><td>' + x.observedStatistic + '</td><td>' + x.null95Statistic +
              '</td><td>' + x.pValue.toExponential(3) + '</td><td>' + x.qValue.toExponential(3) +
              '</td><td>' + candidateDetails(x.phrase) + '</td></tr>';
          }).join('') || '<tr><td colspan="11">لا توجد عبارات تحقق حدود الاختبار.</td></tr>') +
          '</tbody></table></div><p class="mf-muted">' + esc(lastStructuralTest.note) + '</p>';
      } catch (error) { out.textContent = 'تعذر اختبار التوزيع الموضعي: ' + (error.message || String(error)); }
      finally { button.disabled = false; }
    });
    notify();
    return { get termRelations() { return lastRelations; }, get structuralPatterns() { return lastStructural; }, get structuralPositionTest() { return lastStructuralTest; } };
  }
  return { render: render };
}));
