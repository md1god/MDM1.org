/* Site-check form: one POST to the shift agent. No inline handlers, no storage. */
(function () {
  'use strict';
  var ENDPOINT = 'https://shift-agent.dido599999.workers.dev/sitecheck/subscribe';
  var form = document.getElementById('checkForm');
  var out = document.getElementById('checkOut');
  var submit = document.getElementById('checkSubmit');
  var urlInput = document.getElementById('siteUrl');
  var mailInput = document.getElementById('siteEmail');
  var consent = document.getElementById('siteConsent');
  if (!form || !out || !submit || !urlInput || !mailInput || !consent) return;

  function say(text, cls) {
    out.textContent = text;
    out.className = 'out ' + (cls || 'muted');
  }

  function hostOf(value) {
    try {
      var u = new URL(value);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      if (!u.hostname || u.hostname.indexOf('.') < 0) return null;
      if (/^(localhost|127\.|0\.0\.0\.0|\[)/i.test(u.hostname)) return null;
      return u.hostname;
    } catch (e) {
      return null;
    }
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var url = String(urlInput.value || '').trim();
    var email = String(mailInput.value || '').trim();
    var host = hostOf(url);
    if (!host) { say('رابط الموقع غير صالح. اكتبه بالشكل https://example.com', 'bad'); urlInput.focus(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { say('البريد الإلكتروني غير صالح.', 'bad'); mailInput.focus(); return; }
    if (!consent.checked) { say('يلزم تأكيد الموافقة على الفحص والتنبيهات.', 'bad'); consent.focus(); return; }

    submit.disabled = true;
    say('جارٍ إرسال الطلب…', '');
    fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: url, email: email, consent: true })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        return { status: res.status, data: data };
      });
    }).then(function (r) {
      if (r.status === 201 && r.data && r.data.ok) {
        if (r.data.emailSent) {
          say('تم التسجيل. افتح رسالة التأكيد في بريدك لبدء الفحص كل ساعة.', 'ok');
        } else if (r.data.emailConfigured === false) {
          say('تم حفظ الطلب، لكن إرسال البريد غير مفعّل بعد. سنرسل رابط التأكيد يدويًا إلى ' + email + '.', 'ok');
        } else {
          say('تم حفظ الطلب، لكن تعذّر إرسال بريد التأكيد. راسلنا على info@mdm1.org لتأكيد ' + host + '.', 'bad');
        }
        form.reset();
      } else if (r.status === 409) {
        say('هذا البريد مسجّل بالفعل لهذا النطاق. تحقق من بريدك أو راسلنا.', 'bad');
      } else if (r.status === 429) {
        say('طلبات كثيرة من نفس الشبكة. جرّب بعد قليل.', 'bad');
      } else {
        var reason = (r.data && r.data.error) ? String(r.data.error).slice(0, 120) : 'http ' + r.status;
        say('لم يُقبل الطلب: ' + reason, 'bad');
      }
    }).catch(function () {
      say('تعذّر الوصول إلى خدمة الفحص. تحقق من اتصالك أو راسلنا على info@mdm1.org.', 'bad');
    }).then(function () {
      submit.disabled = false;
    });
  });
}());
