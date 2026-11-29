'use strict';
/* Pairing is initiated only from https://mdm1.org/office/ via
   externally_connectable. This popup does not send codes anywhere. */
document.getElementById('pair').addEventListener('click', function () {
  document.getElementById('status').textContent = 'ابدأ الاقتران من تبويب «🌐 وكلاء المتصفح» في https://mdm1.org/office/';
});
document.getElementById('stop').addEventListener('click', function () {
  chrome.runtime.sendMessage({ type: 'stop' });
  document.getElementById('status').textContent = 'تم إيقاف الجلسة.';
});
