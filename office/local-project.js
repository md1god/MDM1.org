/* MDM1 Office — link a project folder on this computer (read-only RAG source).
 * File contents stay in memory only. Only the folder handle is remembered
 * (IndexedDB). Matching snippets join the knowledge search for a question,
 * so with a cloud model those snippets are sent to that provider. */
(function () {
  'use strict';
  var DB = 'mdm1-office-local-project', STORE = 'handles', KEY = 'folder';
  var MAX_FILES = 300, MAX_FILE_BYTES = 200 * 1024, MAX_TOTAL_CHARS = 1500000, MAX_DEPTH = 6;
  var TEXT_RX = /\.(?:txt|md|markdown|json|csv|tsv|html?|css|js|mjs|ts|tsx|jsx|py|rs|go|java|kt|cs|php|rb|sql|sol|ya?ml|toml|xml)$/i;
  var SKIP_DIR_RX = /^(?:\..*|node_modules|dist|build|target|vendor|venv|__pycache__)$/i;
  var SECRET_NAME_RX = /^\.|secret|credential|password|passwd|private[-_.]?key|service[-_.]?account|id_rsa|\.(?:pem|key|p12|pfx)$/i;
  var SECRET_TEXT_RX = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9_-]{20,}|gsk_[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AIza[A-Za-z0-9_-]{30,}|sb_secret_[A-Za-z0-9_-]{10,})/;

  var files = [], handle = null, enabled = true, busy = false, message = '', generation = 0;

  function supported() { return typeof window.showDirectoryPicker === 'function'; }

  function store(mode, run) {
    return new Promise(function (resolve) {
      try {
        var open = indexedDB.open(DB, 1);
        open.onupgradeneeded = function () { open.result.createObjectStore(STORE); };
        open.onerror = function () { resolve(null); };
        open.onsuccess = function () {
          var db = open.result, tx = db.transaction(STORE, mode), req = run(tx.objectStore(STORE));
          tx.oncomplete = function () { db.close(); resolve(req ? req.result : null); };
          tx.onerror = tx.onabort = function () { db.close(); resolve(null); };
        };
      } catch (e) { resolve(null); }
    });
  }

  async function walk(dir, prefix, depth, out) {
    for await (var entry of dir.values()) {
      if (out.files.length >= MAX_FILES || out.chars >= MAX_TOTAL_CHARS) { out.truncated = true; return; }
      if (entry.kind === 'directory') {
        if (depth < MAX_DEPTH && !SKIP_DIR_RX.test(entry.name)) await walk(entry, prefix + entry.name + '/', depth + 1, out);
        else out.skipped++;
        continue;
      }
      if (SECRET_NAME_RX.test(entry.name)) { out.secrets++; continue; }
      if (!TEXT_RX.test(entry.name)) { out.skipped++; continue; }
      try {
        var file = await entry.getFile();
        if (file.size > MAX_FILE_BYTES) { out.skipped++; continue; }
        var text = await file.text();
        if (SECRET_TEXT_RX.test(text)) { out.secrets++; continue; }
        if (out.chars + text.length > MAX_TOTAL_CHARS) { out.truncated = true; continue; }
        out.chars += text.length;
        out.files.push({ filename: '📂 ' + prefix + entry.name, content: text });
      } catch (e) { out.skipped++; }
    }
  }

  async function read() {
    if (!handle) return;
    var run = ++generation, target = handle;
    busy = true; message = 'جاري قراءة الملفات…'; render();
    var out = { files: [], chars: 0, skipped: 0, secrets: 0, truncated: false };
    try {
      await walk(target, '', 0, out);
      if (run !== generation) return;
      files = out.files;
      message = 'تمت قراءة ' + files.length + ' ملف من «' + target.name + '».' +
        (out.skipped ? ' تم تخطي ' + out.skipped + ' (نوع غير مدعوم أو حجم كبير).' : '') +
        (out.secrets ? ' تم استبعاد ' + out.secrets + ' قد تحتوي مفاتيح أو أسرار.' : '') +
        (out.truncated ? ' المشروع أكبر من الحد، فلم تُقرأ كل الملفات.' : '');
    } catch (e) {
      if (run !== generation) return;
      files = []; message = 'تعذرت قراءة المجلد. اختره من جديد.';
    }
    busy = false; render();
  }

  async function pick() {
    try { handle = await window.showDirectoryPicker({ id: 'mdm1-project', mode: 'read' }); }
    catch (e) { if (e && e.name !== 'AbortError') { message = 'تعذر فتح المجلد: ' + e.message; render(); } return; }
    files = []; enabled = true;
    await store('readwrite', function (s) { return s.put(handle, KEY); });
    await read();
  }

  async function reconnect() {
    if (!handle) return;
    try {
      if (await handle.requestPermission({ mode: 'read' }) !== 'granted') { message = 'لم يتم السماح بقراءة المجلد.'; render(); return; }
    } catch (e) { message = 'تعذر طلب الإذن. اختر المجلد من جديد.'; render(); return; }
    await read();
  }

  async function unlink() {
    generation++; handle = null; files = []; busy = false; message = 'تم فصل المجلد. ملفاتك على الجهاز لم تتغير.';
    await store('readwrite', function (s) { return s.delete(KEY); });
    render();
  }

  function button(label, primary, action) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'btn ' + (primary ? 'btn-primary' : 'btn-secondary');
    b.textContent = label; b.disabled = busy && label !== 'فصل المجلد'; b.onclick = action;
    return b;
  }

  function render() {
    var box = document.getElementById('localProjectPanel');
    if (!box) return;
    box.textContent = '';
    var note = document.createElement('p');
    note.style.cssText = 'font-size:12px;color:var(--muted);margin:6px 0 10px;line-height:1.8';
    if (!supported()) {
      note.textContent = 'ربط المجلدات يعمل على الكمبيوتر في Chrome أو Edge. متصفحك الحالي لا يدعمه.';
      box.appendChild(note); return;
    }
    note.textContent = 'قراءة فقط. عند سؤال موظف، تُضاف المقاطع الأقرب لسؤالك إلى الطلب، ومع نموذج سحابي (مثل Groq) تُرسل هذه المقاطع إلى مزوده. النماذج المحلية داخل المتصفح لا تستقبلها حالياً.';
    box.appendChild(note);
    var row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center';
    row.appendChild(button(handle ? 'تغيير المجلد' : 'اختيار مجلد المشروع', !handle, pick));
    if (handle) {
      row.appendChild(button(files.length ? 'تحديث الملفات' : 'إعادة ربط «' + handle.name + '»', true, reconnect));
      row.appendChild(button('فصل المجلد', false, unlink));
      var label = document.createElement('label'), check = document.createElement('input');
      label.className = 'checkbox-row'; check.type = 'checkbox'; check.checked = enabled;
      check.onchange = function () { enabled = check.checked; };
      label.appendChild(check); label.appendChild(document.createTextNode(' استخدام الملفات في الردود'));
      row.appendChild(label);
    }
    box.appendChild(row);
    var status = document.createElement('p');
    status.setAttribute('role', 'status'); status.style.cssText = 'font-size:12px;margin-top:8px';
    status.textContent = message; box.appendChild(status);
    if (files.length) {
      var details = document.createElement('details'), summary = document.createElement('summary'), list = document.createElement('div');
      summary.textContent = 'الملفات المقروءة';
      list.style.cssText = 'max-height:180px;overflow:auto;font-size:12px;direction:ltr;text-align:left;white-space:pre;';
      list.textContent = files.map(function (f) { return f.filename; }).join('\n');
      details.appendChild(summary); details.appendChild(list); box.appendChild(details);
    }
  }

  window.MDM1LocalProject = { files: function () { return enabled ? files.slice() : []; }, render: render };

  async function boot() {
    render();
    if (!supported()) return;
    var saved = await store('readonly', function (s) { return s.get(KEY); });
    if (!saved || handle) return;
    handle = saved;
    var state = '';
    try { state = await saved.queryPermission({ mode: 'read' }); } catch (e) {}
    if (state === 'granted') await read();
    else { message = 'اضغط «إعادة ربط» للسماح بقراءة المجلد.'; render(); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}());
