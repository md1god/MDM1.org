/* المفسّر — research report model + export (MD / TXT / DOCX / PDF), Arabic RTL preserved. */
(function (root, factory) {
  'use strict';
  var util = root.MufassirUtil || (typeof require === 'function' ? require('./util.js') : null);
  var Docx = root.MufassirDocx || (typeof require === 'function' ? require('./mufassir-docx.js') : null);
  var Pdf = root.MufassirPdf || (typeof require === 'function' ? require('./mufassir-pdf.js') : null);
  var api = factory(util, Docx, Pdf, root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirReport = api;
}(typeof self !== 'undefined' ? self : this, function (util, Docx, Pdf, root) {
  'use strict';
  util = util || {};

  /* PDF/DOCX exporters load lazily on first export in the browser (they are
     not part of initial boot); in Node they were already required above. */
  var exporterPromises = {};
  function loadExporterScript(kind) {
    return new Promise(function (resolve, reject) {
      var el = document.createElement('script');
      el.src = new URL('research/mufassir-' + kind + '.js', document.baseURI).href;
      el.onload = resolve;
      el.onerror = function () { delete exporterPromises[kind]; reject(new Error('تعذر تحميل مصدّر ' + kind.toUpperCase())); };
      document.head.appendChild(el);
    });
  }
  async function ensureExporter(kind) {
    var current = kind === 'docx' ? Docx : Pdf;
    if (current) return current;
    if (typeof document === 'undefined') throw new Error('مصدّر ' + kind.toUpperCase() + ' غير محمّل');
    if (!exporterPromises[kind]) exporterPromises[kind] = loadExporterScript(kind).then(function () { return kind === 'docx' ? root.MufassirDocx : root.MufassirPdf; });
    var mod = await exporterPromises[kind];
    if (!mod) throw new Error('مصدّر ' + kind.toUpperCase() + ' غير محمّل');
    if (kind === 'docx') Docx = mod; else Pdf = mod;
    return mod;
  }

  /* Build a full research report from a research result + extras. */
  function buildReport(result, extra) {
    extra = extra || {};
    return {
      id: (util.uuid ? util.uuid() : String(Date.now())), projectId: result.projectId,
      title: extra.title || ('تقرير بحثي: ' + truncate(result.question, 80)),
      question: result.question,                                   // سؤال البحث
      researchQuestion: result.question,
      methodology: extra.methodology || defaultMethodology(result),
      approvedSources: extra.approvedSources || sourcesList(result),
      evidence: result.evidence || [],                             // الأدلة والنقول
      lenses: result.lenses || [],                                 // عدسات الاستكشاف المطبقة
      quranVerses: extra.quranVerses || result.quranVerses || [],
      quotes: (result.claims || []).filter(function (c) { return c.verbatim; }).map(function (c) { return { text: c.verbatim, category: c.category, citation: (c.citations || [])[0] }; }),
      analysis: extra.analysis || (result.modelAnalysis && result.modelAnalysis.status === 'validated' && result.modelAnalysis.displayable === true ? result.modelAnalysis.text : ''),  // التحليل
      findings: result.finalAnswer || result.answerDraft || '',    // النتائج
      objections: result.conflicts || [],                          // الاعتراضات
      limitations: result.limitations || [],                       // القيود
      confidence: result.confidence,                               // درجة الثقة
      references: referencesList(result),                          // المراجع
      created: util.now ? util.now() : new Date().toISOString(),
      reviewLog: result.review ? [result.review] : [],                                  // سجل المراجعة
      categoryNote: 'يُفصل بين النص الأصلي والنقل عن كتب التفسير والأحاديث والتحليل اللغوي والادعاءات التاريخية والفرضيات والنتائج والتحليل المُولَّد من النموذج.',
      approved: !!(result.approved && result.verified), verified: !!result.verified, language: extra.language || 'ar', dir: 'rtl'
    };
  }

  function defaultMethodology(result) {
    result = result || {};
    var scopeQ = String((result.scope && result.scope.question) || result.question || '(غير محدد)').replace(/[\r\n\u2028\u2029]+/g, ' ');
    return ['نطاق السؤال: ' + scopeQ, 'نوع البحث: ' + (result.type || '(غير محدد)'), 'وضع البحث: ' + (result.mode || '(غير محدد)'),
      'المصادر: المكتبة المحلية للمشروع (RAG) — لا إرسال لأطراف خارجية دون موافقة.',
      'تقسيم السؤال إلى مسائل فرعية، جمع الأدلة، مقارنة الآراء، تحقق من الاستشهادات، مراجعة نقدية مستقلة.',
      'لا يُختلق مصدر أو صفحة أو حديث أو درجة حديث. النص الأصلي محفوظ.'].join('\n');
  }
  function sourcesList(result) { var names = {}; (result.evidence || []).forEach(function (e) { names[e.file] = 1; }); return Object.keys(names); }
  function referencesList(result) { var seen = {}; var refs = []; (result.evidence || []).forEach(function (e) { var k = e.file + '|' + (e.page != null ? e.page : '') + '|' + (e.section || ''); if (seen[k]) return; seen[k] = 1; refs.push({ file: e.file, page: e.page != null ? e.page : null, section: e.section || null, location: e.location || null, snippet: e.snippet }); }); return refs; }
  function truncate(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n) + '…' : s; }

  function renderMarkdown(r) {
    var L = [];
    L.push('# ' + oneLine(r.title)); L.push('');
    L.push('- **المشروع:** ' + (r.projectId || ''));
    L.push('- **تاريخ الإعداد:** ' + r.created);
    L.push('- **سؤال البحث:** ' + oneLine(r.researchQuestion));
    L.push('- **درجة الثقة:** ' + (r.confidence != null ? Math.round(r.confidence * 100) + '%' : 'غير محددة'));
    L.push('- **حالة التحقق:** ' + (r.verified ? 'تم التحقق من الاستشهادات والمصادر فعلياً' : 'لم يكتمل التحقق'));
    L.push(''); L.push('> ' + r.categoryNote); L.push('');
    L.push('## المنهجية'); L.push(r.methodology); L.push('');
    if (r.lenses && r.lenses.length) {
      L.push('## عدسات الاستكشاف المطبقة');
      r.lenses.forEach(function (lens) {
        L.push('### ' + (lens.title || lens.key));
        if (lens.agent) L.push('الوكيل: ' + lens.agent);
        if (lens.rule) L.push(lens.rule);
        if (lens.query) L.push('استعلام العدسة: ' + lens.query);
        var lensStatus = lens.status === 'applied' ? 'استُرجعت أدلة (' + (lens.evidenceCount || 0) + ')'
          : (lens.status === 'failed' ? 'تعذر التنفيذ' : (lens.status === 'reflection-only' ? 'عدسة تأملية لضبط حدود اليقين' : (lens.status === 'hypothesis-only' ? 'فرضيات فقط وليست نتائج' : 'لم تظهر أدلة إضافية')));
        L.push('الحالة: ' + lensStatus);
        (lens.evidence || []).forEach(function (item) { L.push('- ' + cite(item) + (item.snippet ? ': ' + oneLine(item.snippet) : '')); });
        L.push('');
      });
    }
    L.push('## المصادر المعتمدة'); (r.approvedSources.length ? r.approvedSources : ['—']).forEach(function (s) { L.push('- ' + oneLine(s)); }); L.push('');
    if (r.quranVerses && r.quranVerses.length) {
      L.push('## آيات مسترجعة من المصحف المحلي');
      r.quranVerses.forEach(function (v) {
        L.push('> ' + String(v.text || '').replace(/\n/g, ' '));
        L.push('> — ' + (v.surah_name || ('سورة ' + v.surah_number)) + ' (' + v.surah_number + ':' + v.ayah_number + ')');
        L.push('');
      });
    }
    L.push('## الأدلة والنقول');
    (r.quotes.length ? r.quotes : [{ text: '—' }]).forEach(function (q) { L.push('> ' + String(q.text || '').replace(/\n/g, ' ')); if (q.citation) L.push('> — [' + cite(q.citation) + ']'); L.push(''); });
    if (r.analysis) { L.push('## التحليل (مُولَّد من النموذج — مفصول عن النص الأصلي)'); L.push(r.analysis); L.push(''); }
    L.push('## النتائج'); L.push(typeof r.findings === 'string' ? r.findings : renderFindings(r.findings)); L.push('');
    L.push('## الاعتراضات والقيود');
    if (!r.objections.length && !r.limitations.length) L.push('- —');
    r.objections.forEach(function (o) { L.push('- ' + (o.note || o.claim || JSON.stringify(o))); });
    r.limitations.forEach(function (x) { L.push('- ' + x); }); L.push('');
    L.push('## المراجع');
    (r.references.length ? r.references : [{ file: '—' }]).forEach(function (ref, i) { L.push((i + 1) + '. ' + cite(ref)); }); L.push('');
    L.push('## سجل المراجعة');
    r.reviewLog.forEach(function (rev) { if (!rev) return; L.push('- نجح: ' + rev.passed + ' | محاولات: ' + (rev.attempts || 1) + ' | فحوص: ' + (rev.checksRun || []).join('، ')); if (rev.issues && rev.issues.length) rev.issues.slice(0, 10).forEach(function (iss) { L.push('  - ' + iss.type + (iss.issues ? ': ' + iss.issues.join(',') : '')); }); });
    return L.join('\n');
  }
  function renderFindings(f) { if (Array.isArray(f)) return f.map(function (x) { return '- ' + x; }).join('\n'); return String(f || ''); }
  function oneLine(v) { return String(v == null ? '' : v).replace(/[\r\n\u2028\u2029]+/g, ' ').trim(); }   // keeps untrusted text from starting new markdown blocks
  function cite(ref) { var loc = ref.page != null ? ('ص ' + ref.page) : (ref.section || ref.location || ''); return oneLine(ref.file || 'مصدر') + (loc ? ' — ' + oneLine(loc) : ''); }

  function renderTxt(r) {
    // plain text version of markdown: strip leading markers only, not markers inside text
    return renderMarkdown(r).replace(/^[ \t]*[#>*_`~-]+[ \t]*/gm, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/\n{3,}/g, '\n\n');
  }

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    // Neutralize spreadsheet formulas; quoting alone does not stop Excel/LibreOffice.
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(?:\.\d+)?$/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function renderCsv(r) {
    var rows = [['title', 'question', 'created', 'verified', 'confidence', 'projectId'], [r.title || '', r.researchQuestion || r.question || '', r.created || '', r.verified ? 'true' : 'false', r.confidence != null ? Math.round(Number(r.confidence) * 100) + '%' : '', r.projectId || ''], [], ['file', 'page', 'section', 'location', 'snippet']];
    (r.references || []).forEach(function (ref) { rows.push([ref.file || '', ref.page != null ? ref.page : '', ref.section || '', ref.location || '', oneLine(ref.snippet || '')]); });
    return '\uFEFF' + rows.map(function (row) { return row.map(csvCell).join(','); }).join('\r\n') + '\r\n';
  }

  /* Export. format: 'md'|'txt'|'csv'|'docx'|'pdf'. Returns {blob-less Uint8Array/string, mime, filename}. */
  async function exportReport(report, format, options) {
    options = options || {}; var base = safeName(report.title) || 'mufassir-report'; var md = renderMarkdown(report);
    if (format === 'md') return { data: md, mime: 'text/markdown; charset=utf-8', filename: base + '.md', text: true };
    if (format === 'txt') return { data: renderTxt(report), mime: 'text/plain; charset=utf-8', filename: base + '.txt', text: true };
    if (format === 'csv') return { data: renderCsv(report), mime: 'text/csv; charset=utf-8', filename: base + '.csv', text: true };
    if (format === 'docx') { var docxMod = await ensureExporter('docx'); var docx = await docxMod.docxFromMarkdown(md, { title: report.title }); return { data: docx, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', filename: base + '.docx', text: false }; }
    if (format === 'pdf') {
      var fontTtf = options.fontTtf || (root.MufassirFontTtf || null);
      if (!fontTtf) throw new Error('لتصدير PDF يلزم تحميل خط Cairo (fonts/Cairo-Arabic.ttf)');
      var pdfMod = await ensureExporter('pdf'); var pdf = await pdfMod.pdfFromMarkdown(md, { title: report.title, fontTtf: fontTtf, fontkit: options.fontkit });
      return { data: pdf, mime: 'application/pdf', filename: base + '.pdf', text: false };
    }
    throw new Error('صيغة تصدير غير معروفة: ' + format);
  }

  /* Save into project workspace (Reports/) via a ScopedFS, download in web otherwise. */
  async function saveLocal(fs, report, format, options) {
    var out = await exportReport(report, format, options || {});
    var bytes = out.text ? new TextEncoder().encode(out.data) : out.data;
    var dir = safeDir((options && options.dir) || 'Reports');
    try { await fs.mkdir(dir); } catch (e) {}
    var path = dir + '/' + out.filename;
    var res = await fs.writeBytes(path, bytes, { overwrite: !!(options && options.overwrite), confirm: !!(options && options.confirm) });
    return Object.assign({}, out, { savedPath: path, result: res });
  }

  /* Directory path inside the workspace: sanitize each segment, never allow .. or absolute paths. */
  function safeDir(dir) {
    var parts = String(dir || 'Reports').split(/[\/\\]+/).map(function (p) { return safeName(p); }).filter(function (p) { return p && p !== '.' && p !== '..'; });
    return parts.length ? parts.join('/') : 'Reports';
  }

  function safeName(s) {
    var n = String(s || '').replace(/[\/\\:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, '-').slice(0, 80).replace(/[. ]+$/, '');
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(n)) n = '_' + n;   // Windows reserved device names
    return n === '.' || n === '..' ? 'report' : (n || 'report');
  }

  return { buildReport: buildReport, renderMarkdown: renderMarkdown, renderTxt: renderTxt, exportReport: exportReport, saveLocal: saveLocal, safeName: safeName };
}));
