/* MDM1 - machine translation was removed: no Google Translate, no third party ever receives page text.
   Pages that ship their own translated copies keep working through their own language selector.
   This file only clears what the old translator left in returning visitors' browsers. */
(function () {
  "use strict";
  var host = location.hostname, end = ";expires=Thu, 01 Jan 1970 00:00:00 GMT";
  document.cookie = "googtrans=;path=/" + end;
  document.cookie = "googtrans=;path=/;domain=" + host + end;
  document.cookie = "googtrans=;path=/;domain=." + host + end;
  try {
    localStorage.removeItem("mdm1_translate_consent");
    localStorage.removeItem("mdm1_office_lang_choice");
  } catch (e) {}
})();
