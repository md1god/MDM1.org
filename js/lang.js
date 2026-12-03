/* MDM1 - world-language picker for every page.
   - Pages without their own selector get a floating globe button with a searchable list of ~110 languages.
   - Pages that ship their own translated copy (a #lang-select) keep it, and get every other language added
     to the same select (machine translation via the browser-side widget, loaded only after a choice).
   The page's source language ("ar") loads nothing extra. */
(function () {
  "use strict";
  if (document.getElementById("mdm1-lang-btn")) return;

  // [widget code, native name, English name] - most used first, then A-Z by English name
  var LANGS = [
    ["en", "English", "English"], ["iw", "עברית", "Hebrew"], ["ar", "العربية", "Arabic"], ["es", "Español", "Spanish"],
    ["fr", "Français", "French"], ["de", "Deutsch", "German"], ["pt", "Português", "Portuguese"], ["ru", "Русский", "Russian"],
    ["zh-CN", "简体中文", "Chinese (Simplified)"], ["zh-TW", "繁體中文", "Chinese (Traditional)"], ["hi", "हिन्दी", "Hindi"],
    ["tr", "Türkçe", "Turkish"], ["ja", "日本語", "Japanese"], ["ko", "한국어", "Korean"], ["it", "Italiano", "Italian"],
    ["id", "Bahasa Indonesia", "Indonesian"], ["nl", "Nederlands", "Dutch"], ["pl", "Polski", "Polish"],
    ["uk", "Українська", "Ukrainian"], ["fa", "فارسی", "Persian"], ["ur", "اردو", "Urdu"], ["bn", "বাংলা", "Bengali"],
    ["vi", "Tiếng Việt", "Vietnamese"], ["th", "ไทย", "Thai"],
    ["af", "Afrikaans", "Afrikaans"], ["sq", "Shqip", "Albanian"], ["am", "አማርኛ", "Amharic"], ["hy", "Հայերեն", "Armenian"],
    ["az", "Azərbaycanca", "Azerbaijani"], ["eu", "Euskara", "Basque"], ["be", "Беларуская", "Belarusian"],
    ["bs", "Bosanski", "Bosnian"], ["bg", "Български", "Bulgarian"], ["my", "မြန်မာ", "Burmese"], ["ca", "Català", "Catalan"],
    ["ceb", "Cebuano", "Cebuano"], ["ny", "Chichewa", "Chichewa"], ["co", "Corsu", "Corsican"], ["hr", "Hrvatski", "Croatian"],
    ["cs", "Čeština", "Czech"], ["da", "Dansk", "Danish"], ["eo", "Esperanto", "Esperanto"], ["et", "Eesti", "Estonian"],
    ["tl", "Filipino", "Filipino"], ["fi", "Suomi", "Finnish"], ["fy", "Frysk", "Frisian"], ["gl", "Galego", "Galician"],
    ["ka", "ქართული", "Georgian"], ["el", "Ελληνικά", "Greek"], ["gu", "ગુજરાતી", "Gujarati"],
    ["ht", "Kreyòl ayisyen", "Haitian Creole"], ["ha", "Hausa", "Hausa"], ["haw", "ʻŌlelo Hawaiʻi", "Hawaiian"],
    ["hmn", "Hmong", "Hmong"], ["hu", "Magyar", "Hungarian"], ["is", "Íslenska", "Icelandic"], ["ig", "Igbo", "Igbo"],
    ["ga", "Gaeilge", "Irish"], ["jw", "Basa Jawa", "Javanese"], ["kn", "ಕನ್ನಡ", "Kannada"], ["kk", "Қазақша", "Kazakh"],
    ["km", "ខ្មែរ", "Khmer"], ["rw", "Kinyarwanda", "Kinyarwanda"], ["ku", "Kurdî", "Kurdish"], ["ky", "Кыргызча", "Kyrgyz"],
    ["lo", "ລາວ", "Lao"], ["la", "Latina", "Latin"], ["lv", "Latviešu", "Latvian"], ["lt", "Lietuvių", "Lithuanian"],
    ["lb", "Lëtzebuergesch", "Luxembourgish"], ["mk", "Македонски", "Macedonian"], ["mg", "Malagasy", "Malagasy"],
    ["ms", "Bahasa Melayu", "Malay"], ["ml", "മലയാളം", "Malayalam"], ["mt", "Malti", "Maltese"], ["mi", "Māori", "Maori"],
    ["mr", "मराठी", "Marathi"], ["mn", "Монгол", "Mongolian"], ["ne", "नेपाली", "Nepali"], ["no", "Norsk", "Norwegian"],
    ["or", "ଓଡ଼ିଆ", "Odia"], ["ps", "پښتو", "Pashto"], ["pa", "ਪੰਜਾਬੀ", "Punjabi"], ["ro", "Română", "Romanian"],
    ["sm", "Gagana Samoa", "Samoan"], ["gd", "Gàidhlig", "Scots Gaelic"], ["sr", "Српски", "Serbian"],
    ["st", "Sesotho", "Sesotho"], ["sn", "Shona", "Shona"], ["sd", "سنڌي", "Sindhi"], ["si", "සිංහල", "Sinhala"],
    ["sk", "Slovenčina", "Slovak"], ["sl", "Slovenščina", "Slovenian"], ["so", "Soomaali", "Somali"],
    ["su", "Basa Sunda", "Sundanese"], ["sw", "Kiswahili", "Swahili"], ["sv", "Svenska", "Swedish"],
    ["tg", "Тоҷикӣ", "Tajik"], ["ta", "தமிழ்", "Tamil"], ["tt", "Татарча", "Tatar"], ["te", "తెలుగు", "Telugu"],
    ["tk", "Türkmençe", "Turkmen"], ["ug", "ئۇيغۇرچە", "Uyghur"], ["uz", "Oʻzbekcha", "Uzbek"], ["cy", "Cymraeg", "Welsh"],
    ["xh", "isiXhosa", "Xhosa"], ["yi", "ייִדיש", "Yiddish"], ["yo", "Yorùbá", "Yoruba"], ["zu", "isiZulu", "Zulu"]
  ];
  var SOURCE = "ar";
  var KEY = "mdm1_lang";
  var OFFICE = location.pathname === '/office' || location.pathname.indexOf('/office/') === 0;
  var OFFICE_CHOICE = 'mdm1_office_lang_choice';
  var OFFICE_DEFAULT = 'ar';   // private workspace stays in its source language (no Google Translate)
  var ALIAS = { he: "iw", nb: "no", nn: "no", fil: "tl", jv: "jw", "zh-hk": "zh-TW", "zh-tw": "zh-TW", "zh-hant": "zh-TW" };
  function norm(code) {
    var c = String(code || "").toLowerCase();
    if (ALIAS[c]) return ALIAS[c];
    var hit = find(c);
    return hit ? hit[0] : c;
  }
  var PAGE_LANG = norm(document.documentElement.getAttribute("lang") || SOURCE);

  function cookieTarget() {                      // language the leftover Google cookie translates into
    var m = (document.cookie || "").match(/(?:^|;\s*)googtrans=\/([^\/;]*)\/([^;]*)/);
    return m ? norm(m[2]) : "";
  }
  function clearCookie() {
    var host = location.hostname, end = ";expires=Thu, 01 Jan 1970 00:00:00 GMT";
    document.cookie = "googtrans=;path=/" + end;
    document.cookie = "googtrans=;path=/;domain=" + host + end;
    document.cookie = "googtrans=;path=/;domain=." + host + end;
  }

  /* Google Translate is a third party: it receives the visitor's IP, user agent and the text of
     the page. Nothing is loaded from Google until the visitor presses the consent button. */
  var CONSENT = "mdm1_translate_consent";
  function consented() { try { return localStorage.getItem(CONSENT) === "1"; } catch (e) { return false; } }
  function grantConsent() { try { localStorage.setItem(CONSENT, "1"); } catch (e) {} }
  function showConsent(target, accept) {
    if (document.getElementById("mdm1-translate-consent")) return;
    var hit = find(target), name = hit ? (hit[1] + " — " + hit[2]) : target;
    var box = document.createElement("div");
    box.id = "mdm1-translate-consent";
    box.setAttribute("translate", "no");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.style.cssText = "position:fixed;inset:auto 12px 12px 12px;z-index:1002;max-width:560px;margin:0 auto;background:#151109;color:#f0dfb8;border:1px solid rgba(201,168,76,.65);border-radius:14px;padding:16px 18px;box-shadow:0 18px 50px rgba(0,0,0,.6);font:14px/1.75 system-ui,sans-serif;direction:rtl;text-align:start";
    box.innerHTML = '<strong style="display:block;margin-bottom:6px;color:#f5d070">الترجمة عبر Google</strong>' +
      '<p style="margin:0 0 10px">لترجمة الصفحة إلى <b id="mdm1-translate-name"></b> ستُحمَّل خدمة Google Translate، وسيصل إلى Google <b>نص هذه الصفحة وعنوان IP ومعلومات المتصفح</b>. لا نحمّل أي شيء من Google قبل موافقتك.</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button type="button" id="mdm1-translate-yes" style="border:0;border-radius:9px;padding:9px 14px;background:#c9a84c;color:#181206;font:inherit;font-weight:700;cursor:pointer">موافق، ترجم الصفحة</button>' +
      '<button type="button" id="mdm1-translate-no" style="border:1px solid rgba(201,168,76,.5);border-radius:9px;padding:9px 14px;background:transparent;color:#f0dfb8;font:inherit;cursor:pointer">إلغاء</button>' +
      '<a href="/privacy.html" style="align-self:center;color:#c9a84c;font-size:12px">سياسة الخصوصية</a>' +
      '</div>';
    document.body.appendChild(box);
    var targetName = document.getElementById("mdm1-translate-name");
    if (targetName) targetName.textContent = name;
    var yes = document.getElementById("mdm1-translate-yes");
    var no = document.getElementById("mdm1-translate-no");
    if (yes) yes.onclick = function () { grantConsent(); box.remove(); accept(); };
    if (no) no.onclick = function () { box.remove(); };
    if (yes) yes.focus();
  }
  function requestTranslation(target, accept) {
    if (consented()) { accept(); return; }
    showConsent(target, accept);
  }
  function seenChoice() { try { return localStorage.getItem(KEY + "_seen") === "1"; } catch (e) { return false; } }
  function get() {                               // only an explicit visitor choice counts; ignore auto-set values
    try {
      if (!seenChoice()) return "";
      var v = localStorage.getItem(KEY) || "";
      return v === SOURCE ? "" : v;
    } catch (e) { return ""; }
  }
  function officeLanguageChoice() {             // prefer an explicit site-wide choice before the Office default
    try {
      var office = localStorage.getItem(OFFICE_CHOICE) || "";
      if (office) return office;
      if (seenChoice()) return localStorage.getItem(KEY) || SOURCE;
    } catch (e) {}
    return OFFICE_DEFAULT;
  }
  function choose(v) {                          // persist one authoritative choice for the whole site and Office
    var choice = v || SOURCE;
    try {
      localStorage.setItem(KEY, choice);
      localStorage.setItem(KEY + "_seen", "1");
      if (OFFICE) localStorage.setItem(OFFICE_CHOICE, choice);
    } catch (e) {}
  }
  function set(v) { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch (e) {} }
  function cookie(v) {
    if (!v) { clearCookie(); return; }
    var host = location.hostname, val = "/" + SOURCE + "/" + v;
    document.cookie = "googtrans=" + val + ";path=/";
    document.cookie = "googtrans=" + val + ";path=/;domain=" + host;
  }
  function translating() { return /(?:^|;\s*)googtrans=\/[^;]+/.test(document.cookie || ""); }
  function find(code) {
    for (var i = 0; i < LANGS.length; i++) if (LANGS[i][0].toLowerCase() === String(code).toLowerCase()) return LANGS[i];
    return null;
  }
  function fromDevice() {                       // first supported language in the browser's preference list
    var prefs = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || ""];
    for (var i = 0; i < prefs.length; i++) {
      var tag = String(prefs[i]).toLowerCase(), base = tag.split("-")[0];
      var hit = find(ALIAS[tag] || (tag.indexOf("zh") === 0 ? "zh-CN" : "") || ALIAS[base] || base);
      if (hit) return hit[0];
    }
    return "";
  }
  function load(want) {
    if (OFFICE) {                       // private workspace: never send page text to Google
      clearCookie();
      note("الترجمة الخارجية معطّلة داخل مساحة العمل الخاصة لحماية بياناتك.");
      return;
    }
    if (!consented()) { clearCookie(); return; }
    var target = want || get();
    if (!target) return;
    if (target === SOURCE || target === PAGE_LANG) { clearCookie(); return; }
    if (window.__mdm1TranslateTarget === target && window.__mdm1Translate) { kick(target); return; }
    window.__mdm1Translate = true;
    window.__mdm1TranslateTarget = target;
    window.googleTranslateElementInit = function () {
      try { new google.translate.TranslateElement({ pageLanguage: SOURCE, autoDisplay: false }, "mdm1-gt"); } catch (e) {}
      kick(target);
    };
    function apply(c, code) {
      c.value = code;
      c.dispatchEvent(new Event("change", { bubbles: true }));
      try { c.dispatchEvent(new Event("input", { bubbles: true })); } catch (e) {}
    }
    function kick(tgt) {
      var code = ALIAS[String(tgt).toLowerCase()] || tgt, tries = 0;
      var t = setInterval(function () {
        var c = document.querySelector("select.goog-te-combo");
        if (++tries > 80) { clearInterval(t); return; }
        if (!c || !c.options || c.options.length < 2) return;
        var has = Array.prototype.some.call(c.options, function (o) { return o.value === code; });
        if (!has) { clearInterval(t); note("اللغة المختارة غير متاحة في أداة الترجمة."); return; }
        if (!/translated-(ltr|rtl)/.test(document.documentElement.className || "")) apply(c, code);
        else clearInterval(t);
      }, 300);
    }
    var existing = document.querySelector('script[src*="translate_a/element.js"]');
    if (existing && window.google && window.google.translate) {
      kick(target);
    } else {
      if (existing) try { existing.remove(); } catch (e) {}
      window.googleTranslateElementInit = function () {
        try { new google.translate.TranslateElement({ pageLanguage: SOURCE, autoDisplay: false }, "mdm1-gt"); } catch (e) {}
        kick(target);
      };
      var s = document.createElement("script");
      s.src = "https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit";
      s.onerror = function () { note("تعذّر تحميل أداة ترجمة Google (الشبكة أو الإضافة تمنعها)."); };
      document.head.appendChild(s);
    }
    setTimeout(function () {
      var h = document.documentElement.className || "";
      if (/translated-(ltr|rtl)/.test(h)) return;
      var c = document.querySelector("select.goog-te-combo");
      if (c) kick(target);   // retry silently; no on-screen notice
    }, 12000);
  }
  function note(msg) {                           // small dismissible notice, never blocks the page
    if (document.getElementById("mdm1-lang-note")) return;
    var n = document.createElement("div"); n.id = "mdm1-lang-note"; n.setAttribute("translate", "no");
    n.style.cssText = "position:fixed;left:14px;right:14px;bottom:calc(150px + env(safe-area-inset-bottom));z-index:1001;background:#1a1408;color:#e8d5a3;border:1px solid rgba(201,168,76,.5);border-radius:10px;padding:.6rem .8rem;font:14px/1.5 system-ui,sans-serif;direction:rtl;text-align:center";
    n.textContent = msg + " (اضغط للإغلاق)"; n.onclick = function () { n.remove(); };
    document.body.appendChild(n);
  }
  function mount() {                            // hidden host element the widget needs
    if (document.getElementById("mdm1-gt")) return;
    var gt = document.createElement("div"); gt.id = "mdm1-gt"; document.body.appendChild(gt);
  }
  var css = document.createElement("style");
  css.textContent = ".goog-tooltip,.goog-tooltip:hover,.goog-te-balloon-frame,#goog-gt-tt{display:none!important}.goog-text-highlight{background:none!important;box-shadow:none!important}.goog-te-banner-frame,.skiptranslate>iframe{display:none!important}body{top:0!important}#mdm1-gt{display:none}" +
    "#music-btn{bottom:5.5rem!important;left:1.5rem!important}" +
    "#mdm1-lang-btn{position:fixed;bottom:1.5rem;left:1.5rem;z-index:998;width:48px;height:48px;border-radius:50%;border:1px solid rgba(201,168,76,.5);background:rgba(0,0,0,.75);color:#c9a84c;font-size:1.3rem;cursor:pointer;display:flex;align-items:center;justify-content:center}" +
    "#mdm1-lang-panel{position:fixed;bottom:1.5rem;left:5.2rem;z-index:1000;width:min(86vw,280px);max-height:70vh;display:none;flex-direction:column;background:rgba(5,4,3,.97);border:1px solid rgba(201,168,76,.35);border-radius:12px;padding:.5rem}" +
    "#mdm1-lang-panel.open{display:flex}" +
    "#mdm1-lang-q{flex:none;width:100%;box-sizing:border-box;margin:0 0 .4rem;padding:.5rem .6rem;border-radius:8px;border:1px solid rgba(201,168,76,.35);background:rgba(255,255,255,.06);color:#e8d5a3;font:inherit;font-size:.9rem}" +
    "#mdm1-lang-list{overflow:auto;flex:1 1 auto}" +
    "#mdm1-lang-list button{display:flex;justify-content:space-between;gap:.6rem;width:100%;text-align:start;background:none;border:0;color:#e8d5a3;padding:.45rem .6rem;border-radius:6px;cursor:pointer;font:inherit;font-size:.9rem}" +
    "#mdm1-lang-list button small{opacity:.55;font-size:.75rem;align-self:center}" +
    "#mdm1-lang-list button:hover,#mdm1-lang-list button[aria-current=true]{background:rgba(201,168,76,.14)}";
  document.head.appendChild(css);

  /* Google Translate leaves a `googtrans` cookie behind (and previous deploys force-set it to
     English). If it translates the page into the language the page is already written in, the
     Arabic copy gets machine-translated into itself and turns into nonsense ("com.international",
     "هاف", "البيل"...). Clear it unless the visitor explicitly picked a language on this site. */
  var explicit = get();
  if (OFFICE) {
    try {
      var oc0 = officeLanguageChoice();
      explicit = oc0 === SOURCE ? "" : oc0;
    } catch (e) {}
  }
  var officeArabicLocked = false;
  if (OFFICE) {
    try { officeArabicLocked = localStorage.getItem(OFFICE_CHOICE) === SOURCE; } catch (e) {}
  }
  if (officeArabicLocked) {
    document.documentElement.setAttribute("translate", "no");
    if (document.body) document.body.setAttribute("translate", "no");
    clearCookie();
    if (/translated-(ltr|rtl)/.test(document.documentElement.className || "")) {
      location.reload();
      return;
    }
  } else if (OFFICE && document.documentElement.getAttribute("translate") === "no") {
    document.documentElement.removeAttribute("translate");
    if (document.body) document.body.removeAttribute("translate");
  }
  if (OFFICE || !consented()) explicit = "";
  var wantsTranslation = !OFFICE && !officeArabicLocked && !!explicit && explicit !== SOURCE && explicit !== PAGE_LANG;
  if (wantsTranslation && cookieTarget() !== explicit) {
    // The cookie points at the wrong language (or none): make it match the visitor's choice.
    cookie(explicit);
    if (/translated-(ltr|rtl)/.test(document.documentElement.className || "")) { location.reload(); return; }
  }
  if ((!wantsTranslation || !consented()) && cookieTarget()) {
    clearCookie();
    if (/translated-(ltr|rtl)/.test(document.documentElement.className || "")) {
      try {
        if (!sessionStorage.getItem("mdm1_untranslated")) {
          sessionStorage.setItem("mdm1_untranslated", "1");
          location.reload();
          return;
        }
      } catch (e) {
        location.reload();
        return;
      }
    }
  }

  var sel = document.getElementById("lang-select");
  var cur = get();
  var officeChoice = '';
  if (OFFICE) {
    officeChoice = officeLanguageChoice();
    cur = officeChoice === SOURCE ? '' : officeChoice;
  }

  if (sel) {
    /* ---- page with its own translated copy: keep it, add every other language to the same select ---- */
    var own = {};
    for (var i = 0; i < sel.options.length; i++) own[sel.options[i].value] = 1;
    var grp = document.createElement("optgroup"); grp.label = "More languages";
    LANGS.forEach(function (l) {
      if (own[l[0]] || l[0] === SOURCE) return;
      var o = document.createElement("option"); o.value = l[0]; o.textContent = l[1] + " · " + l[2]; grp.appendChild(o);
    });
    sel.appendChild(grp);
    mount();
    var forcing = false;
    sel.addEventListener("change", function () {
      if (forcing) return;
      var v = sel.value;
      if (own[v]) {
        choose(v === SOURCE ? "" : v);
        // Static translated copies are navigated by the page's inline language handler.
        // Reloading here cancels that navigation and traps visitors on the old language.
        return;
      }
      if (OFFICE) {
        note("الترجمة الخارجية معطّلة داخل مساحة العمل الخاصة لحماية بياناتك.");
        sel.value = cur || SOURCE;
        return;
      }
      if (!v || v === SOURCE) { set(""); choose(""); cookie(""); location.reload(); return; }
      var previous = cur || SOURCE;
      requestTranslation(v, function () { set(v); choose(v); cookie(v); location.reload(); });
      if (!consented()) sel.value = previous;   // cancelled: keep the page in its current language
    });
    var urlSel = Object.keys(own).some(function (k) { return /[\/.]/.test(k); });   // select whose values are page URLs (static translated copies)
    if (cur && !own[cur] && find(cur) && urlSel) {
      // static translated copy: never dispatch "change" (its inline handler would navigate to an empty URL = reload loop)
      set(cur); load();
    } else if (cur && !own[cur] && find(cur)) {
      // render the source-language copy first so the widget translates from the right text
      forcing = true; sel.value = SOURCE; sel.dispatchEvent(new Event("change")); forcing = false;
      set(cur); sel.value = cur; load();
    } else if (!cur) {
      // Never auto-translate on a first visit: the site is already written in its source language.
    }
    return;
  }

  /* ---- page without a selector: floating globe + searchable list ---- */
  mount();
  var btn = document.createElement("button"); btn.id = "mdm1-lang-btn"; btn.type = "button";
  btn.setAttribute("aria-label", "Language"); btn.setAttribute("aria-expanded", "false"); btn.textContent = "🌐"; btn.translate = false;
  var panel = document.createElement("div"); panel.id = "mdm1-lang-panel"; panel.setAttribute("translate", "no");
  var q = document.createElement("input"); q.id = "mdm1-lang-q"; q.type = "search"; q.placeholder = "Search language…";
  q.setAttribute("aria-label", "Search language"); q.autocomplete = "off";
  /* Browsers (Chrome autofill / password managers) may inject a saved value such as a URL into this box and hide the
     whole list. Make it a plain unnamed text field, ignore any value that did not come from typing, and clear it on open. */
  q.type = "text"; q.name = "mdm1-lang-filter-" + Math.random().toString(36).slice(2, 7); q.setAttribute("autocapitalize", "off");
  q.setAttribute("autocorrect", "off"); q.setAttribute("spellcheck", "false"); q.setAttribute("data-lpignore", "true"); q.setAttribute("data-1p-ignore", "true");
  var list = document.createElement("div"); list.id = "mdm1-lang-list";
  var items = [];
  LANGS.forEach(function (l) {
    var b = document.createElement("button"); b.type = "button";
    var name = document.createElement("span"); name.textContent = l[1];
    var en = document.createElement("small"); en.textContent = l[2] === l[1] ? "" : l[2];
    b.appendChild(name); b.appendChild(en);
    if ((cur || SOURCE) === l[0]) b.setAttribute("aria-current", "true");
    b.onclick = function () {
      var v = l[0] === SOURCE ? "" : l[0];
      if (OFFICE) {
        if (!v) { set(""); choose(""); clearCookie(); location.reload(); return; }
        note("الترجمة الخارجية معطّلة داخل مساحة العمل الخاصة لحماية بياناتك.");
        return;
      }
      if (!v) { set(""); choose(""); clearCookie(); location.reload(); return; }
      requestTranslation(v, function () { set(v); choose(v); cookie(v); location.reload(); });
    };
    list.appendChild(b); items.push([b, (l[1] + " " + l[2] + " " + l[0]).toLowerCase()]);
  });
  function applyFilter() {
    var t = q.value.trim().toLowerCase();
    items.forEach(function (it) { it[0].style.display = !t || it[1].indexOf(t) >= 0 ? "" : "none"; });
  }
  q.addEventListener("focus", function () { if (q.value && !q.dataset.typed) { q.value = ""; applyFilter(); } });
  q.addEventListener("keydown", function () { q.dataset.typed = "1"; });
  q.addEventListener("input", function (e) {
    if (!e.inputType) { q.value = ""; }          // autofill / programmatic fill: not something the user typed
    applyFilter();
  });
  panel.appendChild(q); panel.appendChild(list);
  function toggle(open) {
    panel.classList[open ? "add" : "remove"]("open"); btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) { q.value = ""; applyFilter(); q.readOnly = true; setTimeout(function () { q.readOnly = false; }, 350); }
  }
  btn.onclick = function (e) { e.stopPropagation(); toggle(!panel.classList.contains("open")); };
  document.addEventListener("click", function (e) { if (!panel.contains(e.target)) toggle(false); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") toggle(false); });
  document.body.appendChild(btn); document.body.appendChild(panel);

  /* Office uses the global searchable language picker only. The duplicate
     fixed Arabic/English toggle is intentionally not mounted here. */

  if (!OFFICE && cur && consented()) {
    // Translate only after the visitor explicitly agreed on this device; never auto-load Google.
    cookie(cur); load();
  }
})();
