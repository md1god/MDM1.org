/* Lazy UI for Explorer's local Hadith Observatory. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirHadithUI = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
async function render(content, context) {
    var state = context.state, loadResearchModule = context.loadResearchModule, on = context.on;
    var H = window.MufassirHadithObservatory;
    if (!H) {
      content.innerHTML = '<h2>📜 مرصد الحديث</h2><p class="mf-note">يحمّل المحرك المحلي…</p>';
      try { H = await loadResearchModule('MufassirHadithObservatory', 'research/hadith-observatory.js?v=20261219pwa249'); }
      catch (error) { content.textContent = 'تعذّر تحميل محرك الحديث المحلي: ' + (error.message || error); return; }
    }
    content.innerHTML =
      '<h2>📜 مرصد الحديث</h2>' +
      '<p class="mf-note">استيراد محلي لمجموعات الأحاديث بصيغة JSON. يبحث المحرك في المتن عند توفره، وإلا في النص العربي الكامل؛ ويحفظ الإسناد والراوي والمصدر والدرجة كما وردت. لا يُستنتج تصحيح من اسم الكتاب ولا تُرفع الملفات إلى خادم.</p>' +
      '<div class="mf-card"><h3>مصدر البيانات</h3><p>Open Hadith Data — <a href="https://github.com/Jaguar16/open-hadith-data/releases" target="_blank" rel="noopener noreferrer">تنزيل ملفات البيانات</a> · <a href="https://github.com/Jaguar16/open-hadith-data/blob/main/docs/SCHEMA.md" target="_blank" rel="noopener noreferrer">بنية JSON</a> · <a href="https://github.com/Jaguar16/open-hadith-data/blob/main/DATA_LICENSE.md" target="_blank" rel="noopener noreferrer">ترخيص البيانات</a></p><p class="mf-muted">البيانات المهيكلة CC0 1.0 بحسب الناشر، والنص العربي معلن كملك عام من ناشر المجموعة؛ استُخرجت البيانات آلياً من Sunnah.com وقد تحتوي نقصاً أو أخطاء. لا نستورد الترجمات الإنجليزية.</p><label>اختر ملفاً أو عدة ملفات JSON بعد فك ضغطها<input id="hadithJsonFiles" type="file" accept=".json,application/json" multiple /></label><div id="hadithImportStatus" class="mf-muted" aria-live="polite">لم يتم استيراد أي مجموعة بعد. الحد الأقصى 50 MB للملف و150 MB للإجمالي.</div></div>' +
      '<div id="hadithCorpusPanel" class="mf-card"><h3>بصمة المجموعة المستوردة</h3><pre id="hadithStats" class="mf-muted">استورد ملفات JSON لعرض الإحصاءات.</pre></div>' +
      '<div class="mf-card"><h3>البحث في المتون</h3><label>كلمة أو عبارة<input id="hadithQuery" type="search" maxlength="160" placeholder="مثال: إنما الأعمال بالنيات" /></label><div class="mf-row"><label>المصنّف<select id="hadithCollectionFilter"><option value="">كل المصنّفات</option></select></label><label>التصنيف المنظم من المصدر<select id="hadithGradeFilter"><option value="">كل الدرجات</option><option value="sahih">صحيح — بحسب الحقل المصدر</option><option value="hasan">حسن — بحسب الحقل المصدر</option><option value="daif">ضعيف — بحسب الحقل المصدر</option><option value="maudu">موضوع — بحسب الحقل المصدر</option><option value="ungraded">غير متاح في الحقل المنظم</option><option value="other">قيمة أخرى في المصدر</option></select></label></div><button class="mf-btn primary" id="hadithSearchRun" type="button">ابحث في الأحاديث</button><div id="hadithSearchResults" aria-live="polite" class="mf-muted">لا توجد نتائج بعد.</div></div>' +
      '<div class="mf-card"><h3>اختبار التصادمات العددية داخل المتون</h3><p class="mf-muted">يستخدم جدول أبجد المشرقي نفسه المعلن في مرصد الحروف. تساوي المجموع لا يثبت علاقة لغوية أو شرعية أو قصدية.</p><button class="mf-btn" id="hadithAbjadRun" type="button">احسب نظائر الكلمة العددية</button><pre id="hadithAbjadResults" class="mf-muted">اكتب كلمة في حقل البحث أولاً.</pre></div>';
    var importStatus = document.getElementById('hadithImportStatus');
    var statsOut = document.getElementById('hadithStats');
    var resultsOut = document.getElementById('hadithSearchResults');
    var abjadOut = document.getElementById('hadithAbjadResults');
    function renderStats() {
      if (!state.hadithCorpus) { statsOut.textContent = 'استورد ملفات JSON لعرض الإحصاءات.'; return; }
      statsOut.textContent = JSON.stringify(H.summarize(state.hadithCorpus), null, 2);
    }
    function renderResults(result) {
      resultsOut.replaceChildren();
      var summary = document.createElement('p');
      summary.textContent = 'عدد النتائج: ' + result.totalMatches + (result.truncated ? ' · عُرضت عينة محدودة' : '');
      resultsOut.appendChild(summary);
      result.matches.forEach(function (r) {
        var card = document.createElement('article');
        card.className = 'mf-card';
        var heading = document.createElement('h4');
        heading.textContent = (r.collectionNameAr || r.collectionNameEn || r.collectionId) + ' · ' + r.reference;
        card.appendChild(heading);
        var grade = document.createElement('p');
        grade.textContent = 'الراوي: ' + (r.narrator || 'غير مذكور') + ' · حكم المصدر النصي: ' + (r.gradeAr || 'غير مذكور') + ' · التصنيف المنظم: ' + (r.sourceGrade || 'غير متاح') + ' · مرجع الإحالة: ' + (r.sourceReference || 'غير مذكور');
        card.appendChild(grade);
        var text = document.createElement('p');
        text.textContent = r.matnAr || r.textAr;
        card.appendChild(text);
        if (r.isnadAr) { var isnad = document.createElement('details'); var sum = document.createElement('summary'); sum.textContent = 'عرض الإسناد'; var chain = document.createElement('p'); chain.textContent = r.isnadAr; isnad.appendChild(sum); isnad.appendChild(chain); card.appendChild(isnad); }
        if (r.urlSource) {
          try {
            var u = new URL(r.urlSource);
            if (u.protocol === 'https:' && (u.hostname === 'sunnah.com' || u.hostname.endsWith('.sunnah.com'))) {
              var link = document.createElement('a'); link.href = u.href; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = 'فتح المصدر الأصلي'; card.appendChild(link);
            }
          } catch (e) {}
        }
        resultsOut.appendChild(card);
      });
      if (!result.matches.length) { var empty = document.createElement('p'); empty.textContent = 'لا توجد نتائج مطابقة.'; resultsOut.appendChild(empty); }
      var note = document.createElement('p'); note.className = 'mf-muted'; note.textContent = result.note || ''; resultsOut.appendChild(note);
    }
    on('hadithJsonFiles', 'change', async function (event) {
      var files = Array.from(event.target.files || []);
      if (!files.length) return;
      var totalBytes = files.reduce(function (sum, file) { return sum + file.size; }, 0);
      if (files.some(function (file) { return !/\.json$/i.test(file.name) || file.size > 50 * 1024 * 1024; }) || totalBytes > 150 * 1024 * 1024) {
        importStatus.textContent = 'ملفات غير مقبولة: اختر JSON فقط، بحد 50 MB للملف و150 MB للإجمالي.';
        return;
      }
      importStatus.textContent = 'جارٍ فحص الملفات محلياً…';
      try {
        var parsed = [];
        for (var i = 0; i < files.length; i++) {
          var json = JSON.parse(await files[i].text());
          parsed.push(H.parseCollection(json));
        }
        state.hadithImports = parsed;
        state.hadithCorpus = H.combineCollections(parsed);
        renderStats();
        var names = parsed.map(function (x) { return x.collection.nameAr || x.collection.nameEn || x.collection.id; });
        var collectionFilter = document.getElementById('hadithCollectionFilter');
        collectionFilter.replaceChildren();
        var all = document.createElement('option'); all.value = ''; all.textContent = 'كل المصنّفات'; collectionFilter.appendChild(all);
        parsed.forEach(function (x) { var option = document.createElement('option'); option.value = x.collection.id; option.textContent = x.collection.nameAr || x.collection.nameEn || x.collection.id; collectionFilter.appendChild(option); });
        importStatus.textContent = 'تم استيراد ' + state.hadithCorpus.count + ' حديثاً من ' + parsed.length + ' مصنّفاً: ' + names.join('، ') + ' · المكرر المستبعد: ' + state.hadithCorpus.duplicateRecordsSkipped + '. البيانات باقية في ذاكرة الصفحة الحالية فقط.';
      } catch (error) {
        state.hadithCorpus = null; state.hadithImports = []; renderStats();
        importStatus.textContent = 'فشل الاستيراد: ' + (error.message || error);
      }
    });
    on('hadithSearchRun', 'click', function () {
      if (!state.hadithCorpus) { resultsOut.textContent = 'استورد مجموعة حديثية أولاً.'; return; }
      var query = document.getElementById('hadithQuery').value;
      var collectionId = document.getElementById('hadithCollectionFilter').value;
      var grade = document.getElementById('hadithGradeFilter').value;
      renderResults(H.search(state.hadithCorpus, query, { collectionId: collectionId, grade: grade, limit: 40 }));
    });
    on('hadithAbjadRun', 'click', async function () {
      if (!state.hadithCorpus) { abjadOut.textContent = 'استورد مجموعة حديثية أولاً.'; return; }
      var term = document.getElementById('hadithQuery').value.trim();
      if (!term) { abjadOut.textContent = 'اكتب كلمة في حقل البحث أولاً.'; return; }
      try {
        var L = window.MufassirLetterSystems || await loadResearchModule('MufassirLetterSystems', 'research/letter-systems.js?v=20261219pwa249');
        abjadOut.textContent = JSON.stringify(H.findAbjadMatches(state.hadithCorpus, term, L, { limit: 30 }), null, 2);
      } catch (error) { abjadOut.textContent = 'تعذّر حساب النظائر: ' + (error.message || error); }
    });
    renderStats();
  }
  return { render: render };
}));
