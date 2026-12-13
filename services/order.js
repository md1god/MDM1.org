'use strict';
/* Prepares a plain-text order email. Nothing is sent or stored automatically. */
(function () {
  var EMAIL = 'info@mdm1.org';
  var form = document.getElementById('orderForm');
  var out = document.getElementById('orderOut');
  if (!form || !out) return;
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var val = function (id) { var el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; };
    var name = val('name'), contact = val('contact'), site = val('site'), notes = val('notes');
    if (!name || !contact || !site) { out.textContent = 'اكتب الاسم ووسيلة التواصل ورابط الموقع أولًا.'; return; }
    if (!/^https?:\/\//i.test(site)) { out.textContent = 'رابط الموقع يجب أن يبدأ بـ http:// أو https://'; return; }
    var subject = 'طلب خدمة: تشخيص وإصلاح موقع - ' + site;
    var body = [
      'طلب خدمة MDM1',
      'الاسم: ' + name,
      'وسيلة التواصل: ' + contact,
      'رابط الموقع: ' + site,
      'المشكلة: ' + (notes || 'لم تُذكر'),
      '',
      'أوافق على مراجعة الموقع وتلقي عرض سعر قبل أي دفع أو عمل.'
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
