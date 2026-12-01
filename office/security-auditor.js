/* MDM1 Office — Security Auditor employee
 * Runs in the private Office UI on open and every six hours. It only reads
 * response headers from the current origin; it never handles API secrets.
 */
(function () {
  'use strict';
  var ACTOR = 'security-officer';
  var INTERVAL_MS = 6 * 60 * 60 * 1000;
  var STORAGE_KEY = 'office.securityHeaderAudit.v1';
  var REQUIRED = [
    ['strict-transport-security', 'HSTS'],
    ['content-security-policy', 'CSP'],
    ['x-content-type-options', 'X-Content-Type-Options'],
    ['x-frame-options', 'X-Frame-Options'],
    ['referrer-policy', 'Referrer-Policy'],
    ['permissions-policy', 'Permissions-Policy'],
    ['cross-origin-opener-policy', 'COOP']
  ];

  function readStored() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (_) { return null; }
  }
  function writeStored(value) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch (_) {}
  }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c];
    });
  }
  function badge(result) {
    var el = document.getElementById('securityAuditBadge');
    if (!el) return;
    var missing = result.missing.length;
    el.className = 'provider-badge ' + (result.error ? 'warn' : (missing ? 'warn' : 'live'));
    el.textContent = result.error ? '🛡️ تعذر فحص الرؤوس' : (missing ? '🟠 رؤوس ناقصة: ' + missing : '🟢 الرؤوس الأمنية سليمة');
    el.title = 'موظف الأمان · آخر فحص: ' + new Date(result.checkedAt).toLocaleString('ar') + (result.error ? '\n' + result.error : '');
  }
  function render(result) {
    var panel = document.getElementById('securityAuditSummary');
    if (!panel) return;
    var rows = REQUIRED.map(function (pair) {
      var key = pair[0], label = pair[1], value = result.headers[key];
      var state = value ? 'موجود' : 'يحتاج مراجعة';
      return '<tr><td>' + esc(label) + '</td><td class="security-audit-' + (value ? 'ok' : 'missing') + '">' + state + '</td><td>' + esc(value || '—') + '</td></tr>';
    }).join('');
    panel.innerHTML = '<div class="card-box" style="margin:12px 0"><h3>🛡️ موظف الأمان — فحص HTTP Security Headers</h3>' +
      '<p style="font-size:12px;color:var(--muted);margin:5px 0 9px">الفحص عند فتح التطبيق وكل 6 ساعات. الغياب يحتاج مراجعة بنية الاستضافة، وليس ثغرة مؤكدة تلقائياً.</p>' +
      '<div style="overflow:auto"><table style="width:100%;font-size:12px"><thead><tr><th>الرأس</th><th>الحالة</th><th>القيمة</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<small style="color:var(--muted)">الموظف: security-officer · آخر فحص: ' + esc(new Date(result.checkedAt).toLocaleString('ar')) + '</small></div>';
  }
  async function run(reason) {
    var checkedAt = new Date().toISOString(), result = { actor: ACTOR, reason: reason, checkedAt: checkedAt, headers: {}, missing: [], error: '' };
    try {
      var response = await fetch(location.origin + '/', { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' });
      REQUIRED.forEach(function (pair) {
        var value = response.headers.get(pair[0]);
        if (value) result.headers[pair[0]] = value;
        else result.missing.push(pair[1]);
      });
      if (!response.ok) result.error = 'HTTP ' + response.status;
    } catch (error) {
      result.error = String(error && error.message || error);
      result.missing = REQUIRED.map(function (pair) { return pair[1]; });
    }
    result.status = result.error ? 'error' : (result.missing.length ? 'review' : 'passed');
    writeStored(result);
    badge(result);
    render(result);
    window.dispatchEvent(new CustomEvent('mdm1-security-audit', { detail: result }));
    return result;
  }
  function boot() {
    var previous = readStored();
    if (previous) { badge(previous); render(previous); }
    run('office-open').catch(function () {});
    window.setInterval(function () { run('office-periodic').catch(function () {}); }, INTERVAL_MS);
    window.MDM1SecurityAuditor = { run: run, last: readStored, actor: ACTOR, intervalMs: INTERVAL_MS };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}());
