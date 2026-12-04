/* MDM1 Office — Security Auditor employee
 * Runs in the private Office UI on open and every six hours. It only reads
 * response headers from the page that is actually open (not the site root);
 * it never handles API secrets.
 *
 * Why this file changed:
 *  - The old code audited location.origin + '/' with HEAD. The Office lives at
 *    /office/, and main-page headers can differ from Office headers, so the
 *    report was about the wrong document.
 *  - HEAD is often stripped or answered differently by CDNs/edge workers. We
 *    use the same GET the browser used for the page, with cache: 'no-store',
 *    so stale browser/SW responses are not reported as fresh truth.
 *  - A network failure used to mark every header "missing", which is wrong and
 *    hid the difference between "header absent", "HTTP error", "unreachable",
 *    "body/header read failed" and "showing the saved previous result".
 *  - CSP can also be delivered with <meta http-equiv>. We report it separately
 *    so a meta-only CSP is never silently counted as a missing HTTP header or
 *    as a present response header.
 */
(function () {
  'use strict';
  var ACTOR = 'security-officer';
  var INTERVAL_MS = 6 * 60 * 60 * 1000;
  var STORAGE_KEY = 'office.securityHeaderAudit.v2';
  var LEGACY_KEY = 'office.securityHeaderAudit.v1';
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
    try {
      var value = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (value && typeof value === 'object') return value;
      return JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
    } catch (_) { return null; }
  }
  function writeStored(value) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch (_) {}
  }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c];
    });
  }
  function nowIso() { return new Date().toISOString(); }
  function pageUrl() {
    try {
      /* Audit the real document path (keep /office/), never the bare origin. */
      return location.origin + location.pathname;
    } catch (_) { return String(location.href || '').split('#')[0].split('?')[0]; }
  }
  function originUrl() {
    try { return location.origin + '/'; } catch (_) { return null; }
  }
  function attr(tag, name) {
    var re = new RegExp(name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i');
    var m = tag.match(re);
    if (!m) return null;
    return m[1] != null ? m[1] : (m[2] != null ? m[2] : m[3]);
  }
  function findMetaCsp(html) {
    if (!html || typeof html !== 'string') return null;
    var tags = html.match(/<meta\b[^>]*>/gi) || [];
    for (var i = 0; i < tags.length; i += 1) {
      var equiv = attr(tags[i], 'http-equiv');
      if (equiv && equiv.toLowerCase() === 'content-security-policy') {
        return attr(tags[i], 'content') || '';
      }
    }
    return null;
  }
  function headerMap(response) {
    var out = {};
    try {
      if (response.headers && typeof response.headers.forEach === 'function') {
        response.headers.forEach(function (value, key) { out[String(key).toLowerCase()] = value; });
      }
    } catch (_) {}
    return out;
  }
  function summarize(result) {
    return {
      url: result.url,
      method: result.method,
      httpStatus: result.httpStatus,
      reachable: result.reachable,
      status: result.status,
      missing: result.missing.slice(),
      error: result.error || ''
    };
  }

  /* Audit one absolute URL. Returns a plain object; never throws. */
  async function auditUrl(url, reason) {
    var startedAt = Date.now();
    var result = {
      actor: ACTOR, reason: reason || 'manual', checkedAt: nowIso(), durationMs: 0,
      url: url, method: 'GET', httpStatus: null, ok: false, reachable: false,
      networkError: '', readError: '', headers: {}, missing: [],
      metaCsp: null, cspSource: 'none', status: 'review', stale: false, compare: null
    };
    var response;
    try {
      response = await fetch(url, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        redirect: 'follow',
        headers: { 'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8' }
      });
      result.reachable = true;
      result.httpStatus = response.status;
      result.ok = response.ok === true;
      result.headers = headerMap(response);
    } catch (error) {
      result.reachable = false;
      result.networkError = String(error && error.message || error);
      result.status = 'unreachable';
      result.error = 'unreachable: ' + result.networkError;
      result.durationMs = Date.now() - startedAt;
      return result;
    }

    REQUIRED.forEach(function (pair) {
      if (!result.headers[pair[0]]) result.missing.push(pair[1]);
    });

    try {
      var html = await response.text();
      result.metaCsp = findMetaCsp(html);
    } catch (error) {
      result.readError = String(error && error.message || error);
    }

    if (result.headers['content-security-policy']) result.cspSource = 'header';
    else if (result.metaCsp != null) result.cspSource = 'meta';

    if (!result.ok) {
      result.status = 'http-error';
      result.error = 'HTTP ' + result.httpStatus;
    } else if (result.readError) {
      result.status = 'read-error';
      result.error = 'read: ' + result.readError;
    } else if (result.missing.length) {
      result.status = 'review';
    } else {
      result.status = 'passed';
    }
    result.durationMs = Date.now() - startedAt;
    return result;
  }

  function badge(result, stale) {
    var el = document.getElementById('securityAuditBadge');
    if (!el) return;
    var missing = result.missing ? result.missing.length : 0;
    var cls, text;
    if (result.status === 'unreachable') {
      cls = 'warn'; text = '🔴 تعذر الوصول للصفحة';
    } else if (result.status === 'http-error') {
      cls = 'warn'; text = '🟠 فحص الرؤوس: HTTP ' + result.httpStatus;
    } else if (result.status === 'read-error') {
      cls = 'warn'; text = '🟠 تعذر قراءة جسم الصفحة';
    } else if (missing) {
      cls = 'warn'; text = '🟠 رؤوس HTTP ناقصة: ' + missing;
    } else if (result.cspSource === 'meta') {
      cls = 'live'; text = '🟢 الرؤوس سليمة (CSP عبر meta)';
    } else {
      cls = 'live'; text = '🟢 الرؤوس الأمنية سليمة';
    }
    el.className = 'provider-badge ' + cls;
    el.textContent = text;
    el.title = 'موظف الأمان · ' + (stale ? 'نتيجة محفوظة · ' : '') +
      'آخر فحص: ' + new Date(result.checkedAt).toLocaleString('ar') +
      '\nالصفحة: ' + String(result.url || '') + ' · ' + String(result.method || 'GET') +
      (result.httpStatus ? ' · HTTP ' + result.httpStatus : '') +
      (result.error ? '\n' + result.error : '') +
      (stale ? '\nيجري فحص جديد الآن…' : '');
  }

  function stateFor(result, key, label) {
    if (result.status === 'unreachable') return ['تعذر الفحص', 'unreachable'];
    if (result.status === 'http-error') {
      return result.headers[key] ? ['موجود', 'ok'] : ['غير معروف (HTTP ' + result.httpStatus + ')', 'missing'];
    }
    if (result.headers[key]) return ['موجود', 'ok'];
    if (key === 'content-security-policy' && result.metaCsp != null) return ['موجود عبر meta', 'meta'];
    if (result.status === 'read-error') return ['غير معروف (تعذر القراءة)', 'missing'];
    return ['ناقص', 'missing'];
  }

  function render(result, stale) {
    var panel = document.getElementById('securityAuditSummary');
    if (!panel) return;
    var rows = REQUIRED.map(function (pair) {
      var key = pair[0], label = pair[1], value = result.headers[key];
      var state = stateFor(result, key, label);
      if (key === 'content-security-policy' && !value && result.metaCsp != null) value = result.metaCsp;
      return '<tr><td>' + esc(label) + '</td><td class="security-audit-' + state[1] + '">' + esc(state[0]) + '</td><td>' + esc(value || '—') + '</td></tr>';
    }).join('');
    var compare = '';
    if (result.compare) {
      compare = '<p style="font-size:12px;color:var(--muted);margin:5px 0 0">مقارنة الصفحة الرئيسية (' +
        esc(result.compare.url) + '): ' + (result.compare.reachable
          ? ('HTTP ' + esc(result.compare.httpStatus) + ' · ناقص: ' + (result.compare.missing.length ? esc(result.compare.missing.join(', ')) : 'لا شيء'))
          : 'تعذر الوصول') + '</p>';
    }
    var note = result.status === 'unreachable'
      ? 'تعذر الوصول إلى الصفحة، لذلك لا يمكن الحكم على الرؤوس. آخر نتيجة ناجحة محفوظة تظهر أدناه عند توفرها.'
      : (result.status === 'http-error'
        ? 'أعادت الصفحة حالة HTTP غير ناجحة؛ قيم الرؤوس أدناه من تلك الاستجابة وليست حكماً نهائياً.'
        : 'الفحص عند فتح التطبيق وكل 6 ساعات. غياب الرأس يعني مراجعة إعدادات الاستضافة، وليس ثغرة مؤكدة تلقائياً.');
    panel.innerHTML = '<div class="card-box" style="margin:12px 0"><h3>🛡️ موظف الأمان — فحص HTTP Security Headers</h3>' +
      '<p style="font-size:12px;color:var(--muted);margin:5px 0 9px">' + esc(note) + '</p>' +
      '<p style="font-size:12px;color:var(--muted);margin:5px 0 9px">الصفحة المفحوصة: <bdi>' + esc(result.url || '') + '</bdi> · الطريقة: ' + esc(result.method || 'GET') +
      ' · الحالة: ' + esc(result.httpStatus == null ? '—' : ('HTTP ' + result.httpStatus)) +
      ' · المدة: ' + esc(result.durationMs == null ? '—' : (result.durationMs + 'ms')) + '</p>' +
      '<div style="overflow:auto"><table style="width:100%;font-size:12px"><thead><tr><th>الرأس</th><th>الحالة</th><th>القيمة</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      compare +
      (result.lastGood ? '<p style="font-size:12px;color:var(--muted);margin:5px 0">آخر فحص ناجح (نتيجة محفوظة وليست حية) ' +
        esc(new Date(result.lastGood.checkedAt).toLocaleString('ar')) + ' · ناقص: ' +
        esc(result.lastGood.missing.length ? result.lastGood.missing.join(', ') : 'لا شيء') + '</p>' : '') +
      '<small style="color:var(--muted)">الموظف: security-officer · ' + (stale ? 'نتيجة محفوظة · ' : '') +
      'آخر فحص: ' + esc(new Date(result.checkedAt).toLocaleString('ar')) + '</small></div>';
  }

  /* Audit the current page; optionally compare with the site root. */
  async function run(reason) {
    var primary = await auditUrl(pageUrl(), reason || 'office');
    var root = originUrl();
    if (root && root !== primary.url) {
      var rootResult = await auditUrl(root, 'root-compare');
      primary.compare = summarize(rootResult);
    }
    primary.status = primary.status || 'review';
    /* A failed check must not erase the last successful one. */
    if (primary.status !== 'passed' && primary.status !== 'review') {
      var before = readStored();
      var good = before && (before.status === 'passed' || before.status === 'review') ? before : before && before.lastGood;
      if (good && good.url === primary.url) {
        primary.lastGood = { url: good.url, status: good.status, checkedAt: good.checkedAt, httpStatus: good.httpStatus, missing: good.missing || [] };
      }
    }
    writeStored(primary);
    badge(primary, false);
    render(primary, false);
    window.dispatchEvent(new CustomEvent('mdm1-security-audit', { detail: primary }));
    return primary;
  }

  /* Exposed before boot so tests and diagnostics can call it directly. */
  window.MDM1SecurityAuditor = {
    run: run, auditUrl: auditUrl, last: readStored, actor: ACTOR,
    intervalMs: INTERVAL_MS, required: REQUIRED.map(function (p) { return p[0]; })
  };
  function boot() {
    var previous = readStored();
    if (previous && previous.url) { badge(previous, true); render(previous, true); }
    run('office-open').catch(function () {});
    window.setInterval(function () { run('office-periodic').catch(function () {}); }, INTERVAL_MS);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}());
