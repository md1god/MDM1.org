/* Explorer experiment ledger UI — loaded only when the Text Observatory opens. */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirExperimentUI = api;
}(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  async function replay(Registry, record, corpusSnapshot, executor, metadata, cryptoApi) {
    var integrity = await Registry.validateRecord(record, cryptoApi);
    if (!integrity.valid) throw new Error('Experiment replay rejected: ' + integrity.reason);
    var corpusCheck = await Registry.verifyCorpus(record, corpusSnapshot, cryptoApi);
    if (!corpusCheck.matches) throw new Error('Experiment replay rejected: corpus fingerprint mismatch');
    if (typeof executor !== 'function') throw new TypeError('A replay executor is required');
    metadata = metadata || {};
    if (typeof metadata.appVersion !== 'string' || !metadata.appVersion.trim()) {
      throw new TypeError('metadata.appVersion is required');
    }
    var plan = JSON.parse(Registry.canonical(record.plan));
    var result = await executor(plan, record);
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new TypeError('replay result must be an object');
    return Registry.createRecord({
      corpusId: record.corpus.id,
      corpusVersion: record.corpus.version,
      corpusSnapshot: corpusSnapshot,
      plan: plan,
      result: result,
      parentRecordId: record.id,
      appVersion: metadata.appVersion,
      source: metadata.source || 'replay',
      createdAt: metadata.createdAt
    }, cryptoApi);
  }

  function mount(options) {
    options = options || {};
    var host = options.host, Registry = options.Registry, O = options.O, corpus = options.corpus, metrics = options.metrics;
    var loadPermutation = options.loadPermutation, loadStructuralTest = options.loadStructuralTest, download = options.download, toast = options.toast || function () {};
    if (!host || !Registry || !O || !corpus || !metrics || typeof download !== 'function') {
      throw new Error('Experiment UI needs host, registry, engine, corpus, metrics and download callback.');
    }
    var experimentStore = Registry.createStore(root.localStorage);
    var experimentSnapshot = {
      algorithm: metrics.algorithm, normalization: metrics.normalization, sourceSha256: metrics.sourceSha256 || null,
      surahCount: metrics.surahCount, ayahCount: metrics.ayahCount, tokenCount: metrics.tokenCount
    };
    var experimentCorpusId = metrics.sourceSha256 || ('local-' + metrics.surahCount + '-' + metrics.ayahCount + '-' + metrics.tokenCount);
    var experimentSaving = Promise.resolve();

    async function saveExperiment(item) {
      if (!item || !item.plan || !item.result) return;
      experimentSaving = experimentSaving.then(async function () {
        var plan = {
          engineId: 'text-observatory-' + item.kind, engineVersion: O.ALGORITHM, testId: item.kind,
          hypothesis: item.plan.hypothesis, nullHypothesis: item.plan.nullHypothesis, alternativeHypothesis: item.plan.alternativeHypothesis,
          parameters: item.plan.parameters || {}, seed: item.plan.seed === undefined ? null : item.plan.seed,
          repetitions: item.plan.repetitions || 1, selection: item.plan.selection || {}, normalization: item.plan.normalization || {},
          multiplicity: item.plan.multiplicity || { method: 'not_applicable', family: 'descriptive' },
          unitOfAnalysis: item.plan.unitOfAnalysis || 'ayah'
        };
        var record = await Registry.createRecord({
          corpusId: experimentCorpusId, corpusVersion: metrics.algorithm, corpusSnapshot: experimentSnapshot,
          appVersion: (root.MufassirPWA && root.MufassirPWA.version) || 'unknown',
          source: 'local', plan: plan, result: item.result
        });
        var existing = experimentStore.list();
        for (var i = 0; i < existing.length; i++) {
          var previous = await experimentStore.get(existing[i].id);
          if (previous && previous.corpus.fingerprint === record.corpus.fingerprint &&
              previous.planFingerprint === record.planFingerprint && previous.resultFingerprint === record.resultFingerprint) {
            refreshExperimentPanel();
            return previous.id;
          }
        }
        await experimentStore.save(record);
        refreshExperimentPanel();
        return record.id;
      }).catch(function (error) {
        var status = host.querySelector('#obsExperimentStatus');
        if (status) status.textContent = 'تعذر حفظ التجربة محلياً: ' + (error.message || String(error));
        return null;
      });
      return experimentSaving;
    }

    async function replayExperiment(id) {
      var status = host.querySelector('#obsExperimentStatus');
      if (status) status.textContent = 'جار التحقق من السجل ومصدر البيانات قبل إعادة التشغيل…';
      var record = await experimentStore.get(id);
      if (!record) throw new Error('التجربة غير موجودة');
      if (!metrics.sourceSha256) throw new Error('لا تتوفر بصمة ملف مصدر موثوقة في هذه الجلسة؛ أعد استيراد المصدر الأصلي قبل إعادة التشغيل.');
      if (record.plan.engineVersion !== O.ALGORITHM) throw new Error('إصدار محرك التجربة لا يطابق الإصدار الحالي؛ لا يمكن إعادة تشغيلها بأمان.');
      var replayed = await replay(Registry, record, experimentSnapshot, async function (plan) {
        if (plan.testId === 'term-relations') return O.termRelations(corpus, plan.parameters || {});
        if (plan.testId === 'structural-patterns') return O.structuralPatterns(corpus, plan.parameters || {});
        if (plan.testId === 'structural-position-test') {
          if (typeof loadStructuralTest !== 'function') throw new Error('محمل اختبار التوزيع الموضعي غير متاح.');
          var StructuralTest = await loadStructuralTest();
          var positionalResult = StructuralTest.run(corpus, plan.parameters || {});
          if (!positionalResult || !positionalResult.ok) throw new Error('تعذر إعادة اختبار التوزيع الموضعي.');
          return positionalResult;
        }
        if (plan.testId === 'permutation-fixed' || plan.testId === 'permutation-length') {
          if (typeof loadPermutation !== 'function') throw new Error('محمل محرك التبديل غير متاح.');
          var P = await loadPermutation();
          var terms = plan.selection && plan.selection.terms;
          if (!Array.isArray(terms) || terms.length < 2) throw new Error('قائمة المفردات الأصلية غير مكتملة في السجل.');
          var runTest = plan.testId === 'permutation-length' ? P.runLengthStratified : P.run;
          if (typeof runTest !== 'function') throw new Error('محرك النموذج الصفري المطلوب غير متاح.');
          var replayOptions = {
            selectedTerms: terms, hypothesis: plan.hypothesis,
            permutations: plan.parameters.permutations, seed: plan.parameters.seed,
            minLength: 1, maxTerms: terms.length
          };
          var result = plan.testId === 'permutation-fixed' && Number(plan.parameters.chainCount) > 1
            ? P.runMultiChain(corpus, Object.assign({}, replayOptions, { chainCount: plan.parameters.chainCount }))
            : runTest(corpus, replayOptions);
          if (!result || !result.ok) throw new Error('تعذر إعادة الاختبار: ' + (result && result.reason || 'نتيجة غير صالحة'));
          return result;
        }
        throw new Error('نوع التجربة غير مدعوم لإعادة التشغيل: ' + plan.testId);
      }, { appVersion: (root.MufassirPWA && root.MufassirPWA.version) || 'unknown' });
      await experimentStore.save(replayed);
      var comparison = Registry.compareRecords(record, replayed);
      /* Refresh first: it rewrites the status line, so the outcome must be set afterwards or it is never shown. */
      refreshExperimentPanel();
      status = host.querySelector('#obsExperimentStatus');
      if (status) status.textContent = 'اكتملت إعادة التشغيل. ' +
        (comparison.resultChanged ? 'النتيجة الجديدة تختلف عن النتيجة المسجلة.' : 'النتيجة الجديدة مطابقة للنتيجة المسجلة.') +
        ' أُنشئ سجل جديد مرتبط بالأصل: ' + replayed.id + '.';
      return replayed;
    }

    function refreshExperimentPanel() {
      var status = host.querySelector('#obsExperimentStatus'), list = host.querySelector('#obsExperimentList');
      if (!status || !list) return;
      var entries = experimentStore.list();
      status.textContent = 'عدد التجارب المحفوظة على هذا المتصفح: ' + entries.length + ' · السجل محلي وغير متزامن بين الأجهزة حالياً.';
      list.innerHTML = entries.slice(0, 30).map(function (entry) {
        return '<li><strong>' + esc(entry.hypothesis || entry.id) + '</strong> · ' + esc(entry.engineVersion || '') + ' · ' +
          esc(entry.createdAt || '') + ' <button class="mf-btn" type="button" data-exp-replay="' + esc(entry.id) + '">أعد التشغيل وقارن</button> ' +
          '<button class="mf-btn" type="button" data-exp-export="' + esc(entry.id) + '">تصدير</button></li>';
      }).join('') || '<li>لم تُحفظ تجارب بعد. احسب العلاقات أو الأنماط أو شغّل اختبار التبديل.</li>';
      Array.prototype.forEach.call(list.querySelectorAll('[data-exp-export]'), function (button) {
        button.addEventListener('click', async function () {
          try {
            var record = await experimentStore.get(button.getAttribute('data-exp-export'));
            if (!record) throw new Error('التجربة غير موجودة');
            download({ text: true, data: Registry.serialize(record), mime: 'application/json;charset=utf-8', filename: 'explorer-experiment-' + record.id + '.json' });
          } catch (error) { toast('تعذر تصدير التجربة: ' + (error.message || String(error))); }
        });
      });
      Array.prototype.forEach.call(list.querySelectorAll('[data-exp-replay]'), function (button) {
        button.addEventListener('click', async function () {
          button.disabled = true;
          try { await replayExperiment(button.getAttribute('data-exp-replay')); }
          catch (error) { if (status) status.textContent = 'تعذرت إعادة التشغيل: ' + (error.message || String(error)); }
          finally { button.disabled = false; }
        });
      });
    }

    host.insertAdjacentHTML('beforeend',
      '<div class="mf-card"><h3>سجل التجارب القابل للتحقق</h3>' +
      '<p class="mf-muted">يحفظ الخطط والنتائج وبصمات البيانات محلياً دون رفعها. يمكن تصدير السجلات واستيرادها والتحقق منها وإعادة تشغيلها ومقارنة النتائج؛ يلزم تطابق بصمة ملف المصدر وإصدار المحرك، وتُحفظ كل إعادة تشغيل كسجل جديد مرتبط بالأصل. السجل لا يرفع إلى السحابة ولا يتزامن بين الأجهزة.</p>' +
      '<p id="obsExperimentStatus" class="mf-muted" aria-live="polite"></p><ul id="obsExperimentList"></ul>' +
      '<label>استيراد سجل تجربة JSON<input id="obsExperimentImport" type="file" accept=".json,application/json" /></label></div>');
    refreshExperimentPanel();
    var importInput = host.querySelector('#obsExperimentImport');
    importInput.addEventListener('change', async function (event) {
      var file = event.target.files && event.target.files[0];
      if (!file) return;
      try {
        var record = await Registry.importRecord(await file.text());
        await experimentStore.save(record);
        refreshExperimentPanel();
        toast('تم التحقق من سجل التجربة واستيراده محلياً.');
      } catch (error) { toast('رُفض استيراد التجربة: ' + (error.message || String(error))); }
      finally { event.target.value = ''; }
    });
    return { onExperiment: saveExperiment, refresh: refreshExperimentPanel };
  }

  return { replay: replay, mount: mount };
}));
