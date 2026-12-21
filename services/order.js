'use strict';
/* Prepares a plain-text, qualified order email. Nothing is sent or stored automatically. */
(function () {
  var EMAIL = 'info@mdm1.org';
  var form = document.getElementById('orderForm');
  var out = document.getElementById('orderOut');
  if (!form || !out) return;
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var val = function (id) { var el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; };
    var name = val('name'), contact = val('contact'), site = val('site'), notes = val('notes');
    var issueType = val('issueType') || 'غير محدد';
    var timeline = val('timeline') || 'مرن';
    var authorization = document.getElementById('authorization');
    if (!name || !contact || !site) { out.textContent = 'اكتب الاسم والبريد الإلكتروني ورابط الموقع أولًا.'; return; }
    if (!authorization || !authorization.checked) { out.textContent = 'أكد أنك مالك الموقع أو مخوّل بطلب مراجعته.'; return; }
    var parsed;
    try { parsed = new URL(site); } catch (err) { parsed = null; }
    if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname || parsed.hostname.indexOf('.') < 0) {
      out.textContent = 'رابط الموقع غير صالح. استخدم رابطًا عامًا يبدأ بـ https://';
      return;
    }
    var subject = 'طلب خدمة: تشخيص وإصلاح موقع - ' + parsed.hostname;
    var body = [
      'طلب خدمة MDM1 — تشخيص وإصلاح موقع',
      'الاسم: ' + name,
      'البريد الإلكتروني: ' + contact,
      'رابط الموقع: ' + parsed.href,
      'نوع المساعدة: ' + issueType,
      'موعد التسليم المطلوب: ' + timeline,
      'المشكلة / النتيجة المطلوبة: ' + (notes || 'لم تُذكر'),
      '',
      'تأكيد الصلاحية: العميل يؤكد أنه مالك الموقع أو مخوّل بطلب مراجعته.',
      'الموافقة: مراجعة المعلومات العامة وإرسال عرض نطاق وسعر قبل أي دفع أو عمل.',
      'ملاحظة أمنية: لا توجد كلمات مرور أو مفاتيح API مطلوبة في الطلب.'
    ].join('\n');
    var link = 'mailto:' + EMAIL + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
    out.textContent = '';
    var a = document.createElement('a');
    a.href = link;
    a.textContent = 'افتح رسالة الطلب الجاهزة (' + EMAIL + ')';
    a.style.color = 'var(--cyan)';
    out.appendChild(a);
  });
})();
