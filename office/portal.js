(function () {
      var out = document.getElementById('content');
      var token = new URLSearchParams(location.search).get('t') || '';
      var cfg = window.OFFICE_CONFIG || {};
      var url = String((cfg.messaging && cfg.messaging.relayUrl) || '').replace(/\/+$/, '');
      /* Pre-separation default pointed at the deleted office-relay function. */
      if (url === 'https://fksjltytevcmpjxzamhp.supabase.co/functions/v1/office-relay') url = '';
      function esc(s) { if (window.MDM1Sanitize && window.MDM1Sanitize.esc) return window.MDM1Sanitize.esc(s); return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
      function num(n) { return Number(n || 0).toFixed(2); }
      function fail(title, msg) {
        out.innerHTML = '<div class="card"><h2>🔒 ' + esc(title) + '</h2><div class="sub">' + esc(msg) + '</div><p><a href="index.html">← العودة</a></p></div>';
      }
      if (!token || !url || !fetch) { fail('رابط غير صالح', 'افتح بوابة العميل من داخل MDM1 Office.'); return; }
      fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          apikey: String((cfg.auth && cfg.auth.publishableKey) || (cfg.messaging && cfg.messaging.anonKey) || '')
        },
        body: JSON.stringify({ action: 'portal_get', token: token })
      }).then(function (r) { return r.text().then(function (t) { return { ok: r.ok, status: r.status, data: JSON.parse(t || '{}') }; }); })
        .then(function (r) {
          if (!r.ok || !r.data.ok) return fail('رابط غير صالح أو منتهي', (r.data.error || 'انتهت صلاحية هذا الرابط أو تم إلغاؤه.'));
          var c = r.data.summary || {};
          var pct = c.totalValueUsd > 0 ? Math.min(100, Math.round(c.paidUsd / c.totalValueUsd * 100)) : 0;
          var tasks = Array.isArray(c.tasks) ? c.tasks.slice(0, 10) : [];
          out.innerHTML =
            '<div class="card">' +
              '<h2>' + esc(c.name) + ' <span class="tag">' + esc(c.stage) + '</span></h2>' +
              '<div class="sub">المشروع: <strong>' + esc(c.projectTitle) + '</strong></div>' +
              '<div class="grid">' +
                '<div class="kpi"><span>قيمة العقد</span><strong>$' + num(c.totalValueUsd) + '</strong></div>' +
                '<div class="kpi"><span>المحصّل</span><strong>$' + num(c.paidUsd) + '</strong></div>' +
                '<div class="kpi"><span>المتبقي</span><strong>$' + num(c.totalValueUsd - c.paidUsd) + '</strong></div>' +
              '</div>' +
              '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
              '<div class="sub">نسبة الإنجاز المالي: ' + pct + '%</div>' +
            '</div>' +
            '<div class="card"><h2>📋 المهام المرتبطة</h2>' +
              (tasks.length ? '<table><tr><th>المهمة</th><th>الحالة</th></tr>' + tasks.map(function (t) {
                return '<tr><td>' + esc(t.title) + '</td><td>' + esc(t.status) + '</td></tr>';
              }).join('') + '</table>' : '<div class="sub">لا توجد مهام مرتبطة حالياً.</div>') +
            '</div>' +
            '<p><a href="index.html">← العودة إلى المكتب</a></p>';
        }).catch(function (e) { fail('تعذّر قراءة البوابة', e.message); });
    })();
