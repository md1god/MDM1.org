  function b64urlToBytes(s) {
    s = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function decodeTokenPayload(token) {
    var parts = String(token || '').trim().split('.');
    if (parts.length !== 2) return null;
    return safeJson(new TextDecoder().decode(b64urlToBytes(parts[0])), null);
  }
  function verifyToken(token) {
    if (!CFG.publicKeyJwk) return Promise.resolve(false);
    var parts = String(token || '').trim().split('.');
    if (parts.length !== 2) return Promise.resolve(false);
    var payloadBytes = b64urlToBytes(parts[0]);
    var sig = b64urlToBytes(parts[1]);
    if (sig.length !== 64) return Promise.resolve(false); // raw IEEE-P1363 r||s
    var p = decodeTokenPayload(token);
    if (!p || p.sub !== 'mdm1-office') return Promise.resolve(false);
    var chat = Number(p.chat);
    var iat = Number(p.iat), exp = Number(p.exp);
    if (!isFinite(chat) || chat <= 0) return Promise.resolve(false);
    if (!isFinite(iat) || !isFinite(exp) || exp <= iat) return Promise.resolve(false);
    var maxTtl = num(CFG.maxTokenTtlHours, 6) * 3600 * 1000;
    if (exp - iat > maxTtl) return Promise.resolve(false);
    var now = Date.now();
    if (now > exp + 60000 || now + 60000 < iat) return Promise.resolve(false);
    return crypto.subtle.importKey('jwk', CFG.publicKeyJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
      .then(function (key) { return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, payloadBytes); })
      .catch(function () { return false; });
  }
  function sha256Hex(text) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
      return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
    });
  }
  /* Signed tokens are short-lived but still replayable until `exp`. Remember
     their hashes in this browser so one leaked token cannot unlock twice. */
  var LS_USED_TOKENS = LS_UNLOCK + '_used';
  function usedTokenList() {
    var list = readLS(LS_USED_TOKENS, []);
    if (!Array.isArray(list)) list = [];
    return list.filter(function (x) { return x && Number(x.exp) > Date.now(); });
  }
  function consumeToken(token, exp) {
    return sha256Hex(token).then(function (h) {
      var list = usedTokenList();
      if (list.some(function (x) { return x.h === h; })) return false;
      list.push({ h: h, exp: Number(exp) || (Date.now() + 3600000) });
      writeLS(LS_USED_TOKENS, list.slice(-200));
      return true;
    });
  }
  /* A stored timestamp is editable from DevTools, so it is not a lock.
     The unlocked state lives only in this page's memory and is cleared on
     reload. Every /api/* call is gated on it (see standalone-api.part.js). */
  /* Practical requireUnlock: a timed in-memory unlock (never persisted), with
     automatic re-lock. Only effective when CFG.requireUnlock is true. */
  var unlockedUntil = 0;
  function isUnlocked() {
    if (!CFG.requireUnlock) return true;
    return Date.now() < unlockedUntil;
  }
  var unlockWaiters = [];
  function waitUnlock() {
    if (isUnlocked()) return Promise.resolve();
    return new Promise(function (resolve) { unlockWaiters.push(resolve); });
  }
  function unlockFor(hours) {
    var h = Math.max(0, Number(hours) || 0);
    unlockedUntil = Date.now() + (h > 0 ? h * 3600000 : 3600000);
    var waiters = unlockWaiters.splice(0);
    waiters.forEach(function (resolve) { resolve(); });
  }
  function lockNow() { unlockedUntil = 0; }

  /* A verified Google session IS the unlock. The lock itself lives only in this
     page's memory (a full-page redirect to Google resets it), so after coming
     back from Google we open the page as soon as the server-verified session
     (/auth/v1/user) is known. Errors from the return trip are shown on the lock. */
  function autoUnlockForGoogle() {
    var A = window.MDM1Auth;
    if (!CFG.requireUnlock || !A || typeof A.status !== 'function') return;
    function check(s) {
      s = s || A.status();
      var overlay = document.getElementById('officeLock');
      if (isUnlocked()) { if (overlay) overlay.remove(); return; }
      if (s.googleReady) {
        unlockFor(24);
        if (overlay) overlay.remove();
        return;
      }
      var msg = overlay && overlay.querySelector('#officeLockMsg');
      if (msg && s.error) { msg.textContent = s.error; msg.className = 'office-lock-msg error'; }
      else if (msg && s.loading) { msg.textContent = 'جارٍ التحقق من حساب Google...'; msg.className = 'office-lock-msg'; }
    }
    if (typeof A.onChange === 'function') A.onChange(check);
    if (A.ready && typeof A.ready.then === 'function') A.ready.then(function () { check(); });
    check();
  }

  function buildLockScreen() {
    if (!CFG.requireUnlock || isUnlocked()) return;
    var overlay = document.createElement('div');
    overlay.id = 'officeLock';
    overlay.innerHTML =
      '<div class="office-lock-card">' +
      (CFG.brandImage ? '<img class="office-brand-logo" src="' + esc(CFG.brandImage) + '" alt="MD1&#117;sd Company" />' : '<div class="office-lock-logo">🏢</div>') +
      '<h1>MD1&#117;sd Company — دخول خاص</h1>' +
      '<p class="office-lock-sub">هذه الصفحة غير مرتبطة بالقائمة. الدخول بكلمة السر الخاصة بك أو بحساب Google؛ لا تُستخدم مفاتيح مشتركة.</p>' +
      '<label>كلمة السر</label><input id="officePassInput" type="password" placeholder="كلمة سر المكتب..." autocomplete="current-password" />' +
      '<button id="officePassBtn" class="office-btn primary">دخول</button>' +
      '<button id="officeGoogleBtn" class="office-btn" type="button">🔵 متابعة عبر Google</button>' +
      '<button id="officeInstallBtn" class="office-btn install-app-btn" type="button">💻 تثبيت التطبيق على الجهاز</button>' +
      '<div id="officeLockMsg" class="office-lock-msg"></div>' +
      '<div class="office-lock-links"><a href="https://mdm1.org/" target="_blank" rel="noopener">mdm1.org</a></div>' +
      '</div>';
    document.body.appendChild(overlay);
    var msg = overlay.querySelector('#officeLockMsg');
    function fail(t) { msg.textContent = t; msg.className = 'office-lock-msg error'; }
    function ok() { msg.textContent = 'تم الدخول...'; msg.className = 'office-lock-msg ok'; setTimeout(function () { overlay.remove(); }, 400); }
    overlay.querySelector('#officePassBtn').onclick = function () {
      var v = overlay.querySelector('#officePassInput').value;
      sha256Hex(v + '|' + (CFG.passphraseSalt || '')).then(function (h) {
        if (h === CFG.passphraseHash) { unlockFor(24); ok(); } else fail('كلمة السر غير صحيحة.');
      });
    };
    var lockGoogle = overlay.querySelector('#officeGoogleBtn');
    if (lockGoogle) lockGoogle.onclick = function () {
      if (!window.MDM1Auth || !window.MDM1Auth.signInWithGoogle) { fail('وحدة الحساب غير محمّلة في هذه الصفحة.'); return; }
      Promise.resolve(window.MDM1Auth.signInWithGoogle()).catch(function (e) {
        fail('تعذر فتح Google: ' + e.message);
      });
    };
    var input = overlay.querySelector('#officePassInput');
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') overlay.querySelector('#officePassBtn').click(); });
  }

  /* ── encrypted vault gate (after the office passphrase) ───────────────── */
  var vaultWaiters = [];
  function waitVaultUnlock() {
    var v = vaultStatus();
    if (!v.exists && !v.pendingMigration && !v.hasKeys) return Promise.resolve();
    if (!v.needsUnlock && !v.pendingMigration) return Promise.resolve();
    return new Promise(function (resolve) { vaultWaiters.push(resolve); });
  }
  function resolveVaultWaiters() {
    var list = vaultWaiters.splice(0);
    list.forEach(function (resolve) { resolve(); });
  }
  function buildVaultGate() {
    var v = vaultStatus();
    if (!v.exists && !v.pendingMigration && !v.hasKeys) return;
    if (!v.needsUnlock && !v.pendingMigration) return;
    if (document.getElementById('officeVaultGate')) return;
    var creating = !v.exists;
    var overlay = document.createElement('div');
    overlay.id = 'officeVaultGate';
    overlay.className = 'office-vault-gate';
    overlay.innerHTML =
      '<div class="office-lock-card">' +
      '<div class="office-lock-logo">🔐</div>' +
      '<h1>' + (creating ? 'أنشئ خزنة مفاتيحك' : 'الخزنة مقفلة') + '</h1>' +
      '<p class="office-lock-sub">' + (creating
        ? 'وجدنا مفاتيح تحتاج حماية. اختر كلمة مرور للخزنة — لا تُحفظ ولا تُرسل لأي خادم. ستحتاجها بعد كل إعادة تحميل.'
        : (settings.vaultRemember ? 'تعذّر استعادة الخزنة تلقائياً على هذا الجهاز. أدخل كلمة المرور مرة واحدة وستُتذكر بعدها.' : 'مفاتيحك محفوظة مشفّرة على هذا الجهاز. أدخل كلمة مرور الخزنة لفتحها في ذاكرة هذه الجلسة.')) + '</p>' +
      '<label>كلمة مرور الخزنة</label><input id="officeVaultPass" type="password" placeholder="كلمة مرور الخزنة..." autocomplete="current-password" />' +
      (creating ? '<label>تأكيد كلمة المرور</label><input id="officeVaultPass2" type="password" placeholder="أعد كتابتها..." autocomplete="new-password" />' : '') +
      '<button id="officeVaultBtn" class="office-btn primary">' + (creating ? '🔒 إنشاء الخزنة وحفظ المفاتيح' : '🔓 فتح الخزنة') + '</button>' +
      '<button id="officeVaultDisconnect" class="office-btn" type="button">🗑️ فصل كل المفاتيح وحذف الخزنة</button>' +
      '<div id="officeVaultMsg" class="office-lock-msg"></div>' +
      '</div>';
    document.body.appendChild(overlay);
    var msg = overlay.querySelector('#officeVaultMsg');
    function fail(t) { msg.textContent = t; msg.className = 'office-lock-msg error'; }
    function done() { msg.textContent = 'تم...'; msg.className = 'office-lock-msg ok'; setTimeout(function () { overlay.remove(); resolveVaultWaiters(); }, 350); }
    overlay.querySelector('#officeVaultBtn').onclick = function () {
      var pass = overlay.querySelector('#officeVaultPass').value;
      if (!pass) { fail('أدخل كلمة مرور الخزنة.'); return; }
      if (creating) {
        var pass2 = overlay.querySelector('#officeVaultPass2').value;
        if (pass !== pass2) { fail('كلمتا المرور غير متطابقتين.'); return; }
        encryptSecrets(pass).then(function (r) { r.ok ? done() : fail('❌ ' + r.error); });
      } else {
        unlockVault(pass, true).then(function (r) { r.ok ? done() : fail('❌ ' + r.error); });
      }
    };
    overlay.querySelector('#officeVaultDisconnect').onclick = function () {
      if (!window.confirm('سيُحذف كل المفاتيح والخزنة من هذا الجهاز. هل أنت متأكد؟')) return;
      disconnectProvider('all').then(function () { done(); });
    };
    overlay.querySelector('#officeVaultPass').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') overlay.querySelector('#officeVaultBtn').click();
    });
  }
  function showVaultGate() { buildVaultGate(); }

  /* ── connection panel ─────────────────────────────────────────────────── */
  function injectStyles() { /* runtime CSS lives in styles.css (pwa21) */ }

  function providerConnectionLabel(mode, catalogAvailable, keyCheck, health) {
    var recent = health && Date.now() - Number(health.at || 0) < 15 * 60 * 1000;
    if (mode === 'openrouter' && keyCheck && keyCheck.status === 'rejected') return '🔴 OpenRouter رفض المفتاح (HTTP ' + keyCheck.httpStatus + ').';
    if (recent && health.ok === false && health.blocked === true) return '🔴 آخر طلب توليد حي فشل بسبب رفض المفتاح أو تعذر الوصول للمزود.';
    if (recent && health.ok === false) return '⚠️ فشل نموذج الاختبار المحدد؛ لم يتم فصل بقية نماذج المزود.';
    if (recent && health.ok === true) return '✅ سُجّل رد حي ناجح خلال آخر 15 دقيقة.';
    if (mode === 'openrouter' && keyCheck && keyCheck.status === 'accepted' && !catalogAvailable) return '🔐 المفتاح مقبول، لكن تعذر تحميل الكتالوج؛ الرد الحي غير مختبر.';
    if (!catalogAvailable) return '🔴 تعذر تحميل قائمة نماذج هذا المزود.';
    if (mode === 'openrouter') {
      if (keyCheck && keyCheck.status === 'accepted') return '🔐 مفتاح OpenRouter مقبول؛ لم يرسل هذا الفحص طلب توليد.';
      if (keyCheck && keyCheck.status === 'missing') return '🟡 كتالوج OpenRouter عام؛ لا يوجد مفتاح محفوظ.';
      if (keyCheck && keyCheck.status === 'insecure_endpoint') return '🔴 عنوان OpenRouter غير آمن؛ يلزم HTTPS.';
      return '⚠️ كتالوج OpenRouter ظاهر؛ تعذر إثبات صلاحية المفتاح أو الرد الحي.';
    }
    if (mode === 'local') return '🟡 النموذج المحلي متاح؛ لم يُختبر رد حي في هذا الفحص.';
    return providerConfigured(mode)
      ? '🟡 المفتاح قُبل لتعداد النماذج؛ الرد الحي غير مختبر.'
      : '🟡 القائمة متاحة؛ صلاحية المفتاح والرد الحي غير مثبتين.';
  }

  function openConnectionPanel(options) {
    if (document.getElementById('officeConnModal')) {
      applyConnectionFocus(options);
      return;
    }
    var modal = document.createElement('div');
    modal.id = 'officeConnModal';
    modal.className = 'office-modal';
    var agentOptions = allAgents().map(function (a) {
      return '<div class="office-model-row" data-agent="' + escAttr(a.id) + '"><span>' + esc(a.avatar) + ' ' + esc(a.name) + '</span><select data-model-for="' + escAttr(a.id) + '"></select></div>';
    }).join('');
    modal.innerHTML =
      '<div class="office-modal-card">' +
      '<h2>🔌 مركز الموصلات والحسابات</h2>' +
      '<p>اختر الخدمة لبدء الربط. الحالة توضّح ما يعمل داخل Office فعلياً؛ الروابط الخارجية تفتح صفحات الخدمة الرسمية ولا تعني أن الحساب أصبح متصلاً.</p>' +
      '<section class="office-status quota" style="margin:12px 0;padding:12px;">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;"><strong>🔗 حساباتك المرتبطة فعلياً</strong><div style="display:flex;gap:8px;flex-wrap:wrap;"><button class="office-btn tiny" id="ocHubGoogle" type="button">ربط Google</button><button class="office-btn tiny" id="ocHubMeta" type="button">ربط Facebook / Instagram</button><button class="office-btn tiny" id="ocHubTelegram" type="button">إعداد Telegram</button><button class="office-btn tiny" id="ocHubGithub" type="button">ربط GitHub</button><button class="office-btn tiny" id="ocHubRefresh" type="button">تحديث الحسابات</button></div></div>' +
      '<div id="ocHubAccounts" style="white-space:pre-wrap;margin-top:8px;">جارٍ التحقق من الحسابات المرتبطة...</div>' +
      '</section>' +
      '<div class="office-connector-hub" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin:14px 0;">' +
      '<a class="office-status quota" href="https://accounts.google.com/" target="_blank" rel="noopener" style="text-decoration:none;"><strong>🔵 Google</strong><br>مسار تسجيل الدخول موجود · اختيار الحساب متاح</a>' +
      '<a class="office-status quota" href="https://developers.facebook.com/apps/" target="_blank" rel="noopener" style="text-decoration:none;"><strong>📘 Facebook وInstagram</strong><br>مسار Meta OAuth موجود · يحتاج إعداد التطبيق والصلاحيات</a>' +
      '<a class="office-status quota" href="https://t.me/BotFather" target="_blank" rel="noopener" style="text-decoration:none;"><strong>✈️ Telegram</strong><br>ربط بوت/قناة موجود · يحتاج إعداد البوت ومعرّف القناة</a>' +
      '<a class="office-status quota" href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noopener" style="text-decoration:none;"><strong>🐙 GitHub</strong><br>مسار API من جهة Relay موجود · يحتاج Fine-grained PAT بصلاحيات القراءة</a>' +
      '<a class="office-status quota" href="https://www.canva.com/developers/" target="_blank" rel="noopener" style="text-decoration:none;"><strong>🎨 Canva</strong><br>يتطلب OAuth وتطبيق مطوّر؛ غير متصل حالياً</a>' +
      '<a class="office-status quota" href="https://www.notion.so/my-integrations" target="_blank" rel="noopener" style="text-decoration:none;"><strong>📝 Notion</strong><br>يتطلب تكامل Notion وصلاحية لمساحة العمل</a>' +
      '<a class="office-status quota" href="https://supabase.com/dashboard/project/_/settings/api" target="_blank" rel="noopener" style="text-decoration:none;"><strong>⚡ Supabase</strong><br>Relay والمزامنة مدعومان بإعدادات المشروع؛ ليس ربط حساب تلقائياً</a>' +
      '<a class="office-status quota" href="https://www.shopify.com/partners" target="_blank" rel="noopener" style="text-decoration:none;"><strong>🛍️ Shopify</strong><br>يتطلب تطبيق Shopify OAuth وصلاحيات المتجر</a>' +
      '<a class="office-status quota" href="https://developers.google.com/calendar/api" target="_blank" rel="noopener" style="text-decoration:none;"><strong>📅 Google Calendar</strong><br>قراءة فقط عبر OAuth من Relay · يتطلب عميل Google وصلاحيات Calendar</a>' +
      '<a class="office-status quota" href="https://developers.google.com/gmail/api" target="_blank" rel="noopener" style="text-decoration:none;"><strong>✉️ Gmail</strong><br>قراءة فقط عبر OAuth من Relay · يتطلب عميل Google وصلاحيات Gmail</a>' +
      '<a class="office-status quota" href="https://developers.google.com/sheets/api" target="_blank" rel="noopener" style="text-decoration:none;"><strong>📊 Google Sheets</strong><br>قراءة فقط عبر OAuth من Relay · يتطلب عميل Google وصلاحيات Sheets</a>' +
      '<a class="office-status quota" href="https://developers.tiktok.com/" target="_blank" rel="noopener" style="text-decoration:none;"><strong>🎵 TikTok</strong><br>غير موصول · يتطلب تطبيق OAuth ومراجعة صلاحيات</a>' +
      '<a class="office-status quota" href="https://developers.facebook.com/docs/whatsapp/" target="_blank" rel="noopener" style="text-decoration:none;"><strong>💬 WhatsApp Business</strong><br>إرسال محدود عبر Relay؛ استقبال/إدارة الحساب يتطلب Meta Cloud API</a>' +
      '<a class="office-status quota" href="https://developers.google.com/youtube/v3" target="_blank" rel="noopener" style="text-decoration:none;"><strong>▶️ YouTube</strong><br>غير موصول · يتطلب Google OAuth بنطاقات YouTube</a>' +
      '<a class="office-status quota" href="https://learn.microsoft.com/graph/" target="_blank" rel="noopener" style="text-decoration:none;"><strong>🟦 Outlook وSharePoint</strong><br>غير موصولين · يتطلب Microsoft Graph OAuth</a>' +
      '<a class="office-status quota" href="https://api.slack.com/apps" target="_blank" rel="noopener" style="text-decoration:none;"><strong>💼 Slack</strong><br>غير موصول · يتطلب Slack OAuth وتطبيقاً</a>' +
      '<a class="office-status quota" href="https://developers.dropbox.com/" target="_blank" rel="noopener" style="text-decoration:none;"><strong>📦 Dropbox</strong><br>غير موصول · يتطلب Dropbox OAuth</a>' +
      '<a class="office-status quota" href="https://vercel.com/account/tokens" target="_blank" rel="noopener" style="text-decoration:none;"><strong>▲ Vercel</strong><br>يتطلب Token آمن وموصل API</a>' +
      '<a class="office-status quota" href="https://firecrawl.dev/" target="_blank" rel="noopener" style="text-decoration:none;"><strong>🔥 Firecrawl</strong><br>يتطلب API key وموصل استخراج ويب</a>' +
      '<a class="office-status quota" href="https://windsurf.com/" target="_blank" rel="noopener" style="text-decoration:none;"><strong>🌬️ Windsurf</strong><br>لا يوجد موصل حساب جاهز حالياً</a>' +
      '<a class="office-status quota" href="https://metricool.com/" target="_blank" rel="noopener" style="text-decoration:none;"><strong>📈 Metricool</strong><br>لا يوجد موصل حساب جاهز حالياً</a>' +
      '<a class="office-status quota" href="https://tinyfish.ai/" target="_blank" rel="noopener" style="text-decoration:none;"><strong>🐟 TinyFish</strong><br>يتطلب تكامل API مستقل</a>' +
      '<a class="office-status quota" href="https://www.remote-desktop-commander.com/" target="_blank" rel="noopener" style="text-decoration:none;"><strong>🖥️ Remote Desktop Commander</strong><br>خدمة منفصلة؛ لا تستورد جلسات الهاتف تلقائياً</a>' +
      '</div>' +
      '<h3>🤖 مزودو النماذج ومفاتيح API</h3>' +
      '<div class="office-connector-hub" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin:10px 0 18px;">' +
      '<a class="office-status quota" href="https://opencode.ai/zen" target="_blank" rel="noopener" style="text-decoration:none;"><strong>OpenCode Zen</strong><br>مدعوم في مسار النماذج الحالي · الأولوية الأولى</a>' +
      '<a class="office-status quota" href="https://console.groq.com/keys" target="_blank" rel="noopener" style="text-decoration:none;"><strong>Groq</strong><br>مدعوم في مسار النماذج الحالي · الأولوية الثانية</a>' +
      '<a class="office-status quota" href="https://openrouter.ai/keys" target="_blank" rel="noopener" style="text-decoration:none;"><strong>OpenRouter</strong><br>مدعوم في مسار النماذج الحالي · الأولوية الثالثة</a>' +
      '<a class="office-status quota" href="https://platform.openai.com/api-keys" target="_blank" rel="noopener" style="text-decoration:none;"><strong>OpenAI</strong><br>مدعوم · مزود مدفوع بالاستخدام ويحتاج سقف ميزانية</a>' +
      '<a class="office-status quota" href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener" style="text-decoration:none;"><strong>Anthropic Claude</strong><br>صفحة إنشاء المفتاح فقط؛ غير موصول بمحرك Office حالياً</a>' +
      '<a class="office-status quota" href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener" style="text-decoration:none;"><strong>Google Gemini</strong><br>مزود حقيقي عبر Gemini API؛ ضع المفتاح من الإعدادات. تصنيف «مجاني» تقديري بالاسم وقد يُحاسَب عليه مشروع مفعّل بالفوترة</a>' +
      '<a class="office-status quota" href="https://huggingface.co/settings/tokens" target="_blank" rel="noopener" style="text-decoration:none;"><strong>Hugging Face</strong><br>صفحة إنشاء Token فقط؛ غير موصول بمحرك Office حالياً</a>' +
      '<div class="office-status quota"><strong>النموذج المحلي WebGPU</strong><br>مدعوم داخل المتصفح إذا كان الجهاز والمتصفح يدعمان WebGPU والذاكرة كافية.</div>' +
      '</div>' +
      '<h2>🔌 الاتصال بالنماذج وبوت تيليجرام</h2>' +
      (CFG.brandImage ? '<div class="office-brand-card"><img src="' + esc(CFG.brandImage) + '" alt="MD1&#117;sd Company" /><div><strong>Core CEO — MD1&#117;sd Company</strong><span>صفحة خاصة لا تظهر في قائمة الموقع. كل البيانات والمفاتيح تبقى في متصفحك.</span></div></div>' : '') +
      '<p>مفاتيحك أنت فقط هي التي تُستخدم، وتُحفظ في خزنة مشفّرة تبقى بعد إعادة التحميل ولا تُحذف إلا عند «الفصل». النموذج المحلي يعمل داخل متصفحك عبر WebGPU مثل مساعد MDM1 في /assistant/. قد تكون قائمة النماذج عامة؛ اختبار الاتصال يتحقق من المفتاح ولا يرسل طلب توليد.</p>' +
      '<hr /><h3>👤 ربط الحساب السريع</h3>' +
      '<p>اربط هويتك بحساب Google، ثم امسح رمز QR بتطبيق المصادقة لتفعيل الحماية الثنائية. لا تُدخل أي كلمة سر مشتركة، ولا تُرسل رموزك إلى أي خادم.</p>' +
      '<div id="ocQuickAuthStatus" class="office-status">جارٍ قراءة حالة الحساب...</div>' +
      '<div class="office-actions"><button class="office-btn primary" id="ocQuickGoogle" type="button">🔵 ربط الحساب عبر Google</button><button class="office-btn" id="ocQuickTotp" type="button">📱 رمز QR للمصادقة</button><button class="office-btn" id="ocQuickAuthOpen" type="button">👤 لوحة الحساب</button></div>' +
      '<div id="ocQuickQr" class="office-status quota" style="display:none;text-align:center;"></div>' +
      '<div class="office-grid2"><div><label>رمز التطبيق (6 أرقام)</label><input id="ocQuickTotpCode" dir="ltr" inputmode="numeric" maxlength="6" placeholder="000000" /></div>' +
      '<div><label>تذكّر الخزنة على هذا الجهاز</label><select id="ocVaultRemember"><option value="true">نعم — بلا كلمة سر بعد التحديث</option><option value="false">لا — اطلب كلمة المرور كل جلسة</option></select></div></div>' +
      '<div class="office-actions"><button class="office-btn" id="ocQuickTotpVerify" type="button">✅ تأكيد الرمز وتفعيل المصادقة</button></div>' +
      '<div class="office-grid2">' +
      '<div><label>الوضع</label><select id="ocMode"><option value="auto">تلقائي (أفضل المتاح)</option><option value="local">محلي - على جهازك (WebGPU أو CPU)</option><option value="zen">OpenCode Zen (مفتاحك)</option><option value="groq">Groq (مفتاحك)</option><option value="openrouter">OpenRouter (مفتاحك)</option><option value="openai">OpenAI (مدفوع - مفتاحك)</option><option value="gemini">Google Gemini (Flash افتراضيًا - مفتاحك)</option><option value="demo">وضع العرض فقط</option></select></div>' +
      '<div><label>تفضيل النماذج المجانية</label><select id="ocFree"><option value="true">نعم — مجاني حيث عُرف</option><option value="false">اعرض كل النماذج المتاحة</option></select></div>' +
      '</div>' +
      '<div id="ocBrowserBox" class="office-browser-box">' +
      '<div class="office-grid2"><div><label>ملف النموذج المحلي</label><select id="ocBrowserProfile"><option value="auto">تلقائي حسب الجهاز واللغة</option><option value="quick">الوضع السريع الآمن</option><option value="multilingual">Qwen متعدد اللغات · خفيف</option><option value="balanced">Qwen3 · متوازن</option><option value="coding">Qwen Coder · برمجة</option></select></div>' +
      '<div><label class="office-check"><input id="ocBrowserAutoLoad" type="checkbox" checked /> حمّل النموذج المحلي عند الحاجة</label></div></div>' +
      '<div id="ocEngineName" class="office-status">جارٍ تحديد المحرك…</div>' +
      '<div id="ocCpuBox" style="display:none"><label>نموذج المعالج (CPU)</label><select id="ocCpuModel"><option value="">تلقائي حسب ذاكرة الجهاز</option><option value="qwen">Qwen2.5 0.5B · عربي (~520MB)</option><option value="smol">SmolLM2 135M · إنجليزي فقط (~140MB)</option></select>' +
      '<div class="office-actions"><button class="office-btn" id="ocCpuUnload" type="button">⏏️ تفريغ من الذاكرة</button> <button class="office-btn" id="ocCpuDelete" type="button">🗑️ حذف النموذج المنزّل</button></div></div>' +
      '<div class="office-actions"><button class="office-btn" id="ocBrowserLoad" type="button">🧠 تحميل النموذج المحلي</button> <button class="office-btn" id="ocBrowserForce" type="button" title="يتجاوز تحذير الجهاز الضعيف فقط؛ لا يتجاوز منع غياب WebGPU">⚠️ جرّب على أي حال (جهاز ضعيف)</button></div>' +
      '<div id="ocBrowserStatus" class="office-status">لم يُحمّل النموذج المحلي بعد.</div>' +
      '<progress id="ocBrowserProgress" max="100" value="0" class="office-progress"></progress>' +
      '</div>' +
      '<div class="office-grid2">' +
      '<div><label>مفتاح OpenCode Zen</label><input id="ocZenKey" type="password" placeholder="اتركه فارغاً للإبقاء على المفتاح المحفوظ" /><button class="office-btn tiny" data-disconnect="zen" type="button">فصل Zen</button></div>' +
      '<div><label>عنوان Zen</label><input id="ocZenBase" type="text" /></div>' +
      '</div>' +
      '<div class="office-grid2">' +
      '<div><label>مفتاح Groq</label><input id="ocGroqKey" type="password" placeholder="اتركه فارغاً للإبقاء على المفتاح المحفوظ" /><button class="office-btn tiny" data-disconnect="groq" type="button">فصل Groq</button></div>' +
      '<div><label>عنوان Groq</label><input id="ocGroqBase" type="text" /><label>النموذج من القائمة الحية</label><select id="ocGroqModel"><option value="">اختبر الاتصال أولاً</option></select></div>' +
      '</div>' +
      '<div class="office-grid2">' +
      '<div><label>مفتاح OpenRouter</label><input id="ocOrKey" type="password" placeholder="اتركه فارغاً للإبقاء على المفتاح المحفوظ" /><button class="office-btn tiny" data-disconnect="openrouter" type="button">فصل OpenRouter</button></div>' +
      '<div><label>النموذج من القائمة الحية</label><select id="ocOrModel"><option value="">اختبر الاتصال أولاً</option></select></div>' +
      '</div>' +
      '<div class="office-grid2">' +
      '<div><label>مفتاح OpenAI (مدفوع بالاستخدام)</label><input id="ocOpenaiKey" type="password" placeholder="اتركه فارغاً للإبقاء على المفتاح المحفوظ" /><button class="office-btn tiny" data-disconnect="openai" type="button">فصل OpenAI</button></div>' +
      '<div><label>عنوان OpenAI</label><input id="ocOpenaiBase" type="text" /><label>النموذج من القائمة الحية</label><select id="ocOpenaiModel"><option value="">اختبر الاتصال أولاً</option></select></div>' +
          '<div><label>مفتاح Google Gemini</label><input id="ocGeminiKey" type="password" placeholder="الصق مفتاح Gemini (AIza... أو AQ...) وسيُحفظ محليًا مشفّرًا" /><button class="office-btn tiny" data-disconnect="gemini" type="button">فصل Gemini</button></div>' +
          '<div><label>رابط Gemini API</label><input id="ocGeminiBase" type="text" /><label>نموذج Gemini في الوضع التلقائي</label><select id="ocGeminiModel"><option value="">اكتشاف النماذج أولًا</option></select><p class="mini-note" style="margin:6px 0 0;">ملاحظة: تصنيف "مجاني" هنا تقدير بالاسم (Flash). مفتاح من مشروع Google مفعّل عليه الفوترة قد يُحاسَب حتى على هذه النماذج.</p></div>' +
      '</div>' +
      '<div class="office-grid2">' +
      '<div><label>سقف الإنفاق الشهري على النماذج (USD — 0 = بلا سقف)</label><input id="ocBudgetUsd" type="number" min="0" step="0.5" inputmode="decimal" /></div>' +
      '<div><label>سقف الإنفاق اليومي على النماذج (USD — 0 = بلا سقف)</label><input id="ocDailyBudgetUsd" type="number" min="0" step="0.5" inputmode="decimal" /></div>' +
      '<div><label>حد طول الطلب (حرف)</label><input id="ocMaxChars" type="number" min="2000" max="200000" step="1000" inputmode="numeric" /></div>' +
      '</div>' +
      '<div id="ocBudgetStatus" class="office-status quota">لم يُضبط سقف إنفاق بعد.</div>' +
      '<label>اسم بوت تيليجرام (بدون @)</label><input id="ocBot" type="text" placeholder="MD1_Office_bot" />' +
      '<div class="office-grid2">' +
      '<div><label>Supabase Relay URL (اختياري للإرسال التلقائي)</label><input id="ocRelay" type="text" placeholder="https://...supabase.co/functions/v1/office-relay" /></div>' +
      '<div><label>هوية الإرسال</label><div class="office-status">تسجيل الدخول بحساب Google يفعّل الإرسال والمزامنة؛ لا تُدخل أي سر مشترك.</div></div>' +
      '</div>' +
      '<div class="office-grid2">' +
      '<div><label>Supabase Sync URL (اختياري — حالة مشفّرة)</label><input id="ocSyncUrl" type="text" placeholder="https://...supabase.co/functions/v1/office-sync" /></div>' +
      '<div><label>سر المزامنة (يُحفظ في متصفحك فقط)</label><input id="ocSyncSecret" type="password" /></div>' +
      '</div>' +
      '<label>تفعيل المزامنة السحابية</label><select id="ocSyncEnabled"><option value="false">معطّلة — هذا الجهاز فقط</option><option value="true">مفعّلة — تشفير AES-256-GCM قبل الإرسال</option></select>' +
      '<div id="ocSyncState" class="office-status quota">جارٍ فحص حالة المزامنة…</div>' +
      '<div id="ocStatus" class="office-status">هذا الفحص يقرأ كتالوج النماذج فقط؛ لا يثبت أن النموذج قادر على الرد. استخدم «اختبار الكفاءة» في مختبر النماذج لطلب رد فعلي.</div>' +
      '<div id="ocQuota" class="office-status quota">📊 لم تُسجّل طلبات بعد.</div>' +
      '<label style="margin-top:16px;">🧪 مختبر النماذج — اختبار وتدريب قبل التعيين</label>' +
      '<p>اختبر النموذج على مهمة الدور، ثم درّبه بـ 3 تمارين ضبط توجيه (prompt calibration). النماذج التي تجتاز الاختبار فقط هي التي تُعيَّن تلقائياً. هذا لا يغيّر أوزان النموذج، بل يضبط طريقة توجيهه.</p>' +
      '<div class="office-grid2">' +
      '<div><label>المزود المراد اختباره</label><select id="ocLabProvider"><option value="local">محلي — WebGPU</option><option value="zen">OpenCode Zen (مفتاحك)</option><option value="groq">Groq (مفتاحك)</option><option value="openrouter">OpenRouter (مفتاحك)</option><option value="openai">OpenAI (مدفوع — مفتاحك)</option><option value="gemini">Google Gemini (Flash افتراضيًا — مفتاحك)</option></select></div>' +
      '<div><label>الدور</label><select id="ocLabRole">' + allAgents().map(function (a) { return '<option value="' + escAttr(a.id) + '">' + esc(a.avatar) + ' ' + esc(a.name) + '</option>'; }).join('') + '</select></div>' +
      '</div>' +
      '<label>النموذج بالضبط</label><input id="ocLabModel" type="text" placeholder="اختر مزوداً لملء النموذج تلقائياً" />' +
      '<div class="office-actions"><button class="office-btn" id="ocLabTest">🧪 اختبار الكفاءة</button><button class="office-btn" id="ocLabTrain">🎓 تدريب/ضبط</button><button class="office-btn" id="ocLabAssign">✅ تعيين المؤهلين</button><button class="office-btn" id="ocLabReport">📋 النتائج</button></div>' +
      '<div id="ocLabOut" class="office-status quota">لم تُجرَّب أي نماذج بعد.</div>' +
      '<label style="margin-top:16px;">🛡️ باحث الأسرار ومهندس التطوير الآلي</label>' +
      '<p>يفحص الباحث الإعدادات والتخزين المحلي بحثاً عن مفاتيح مكشوفة ويعرضها مُعمّاة، ثم يشفّرها في خزنة AES-256-GCM بكلمة مرور تُدخلها أنت ولا تُحفظ. مهندس التطوير الآلي يقترح إصلاحات آمنة للإعدادات فقط.</p>' +
      '<label>كلمة مرور الخزنة (للتشفير، أو الفتح عند تعطيل «التذكّر على هذا الجهاز»)</label><input id="ocVaultPass" type="password" placeholder="كلمة مرور الخزنة..." />' +
      '<div class="office-actions"><button class="office-btn" id="ocSecScan">🕵️ فحص المفاتيح</button><button class="office-btn" id="ocSecEncrypt">🔒 إنشاء/تحديث الخزنة</button><button class="office-btn" id="ocSecUnlock">🔓 فتح الخزنة</button><button class="office-btn" id="ocSecLock">🔒 قفل الخزنة في الذاكرة</button><button class="office-btn" id="ocSecDisconnectAll">🗑️ فصل كل المفاتيح</button><button class="office-btn" id="ocDevUpdate">🧑‍💻 تحديث تلقائي آمن</button></div>' +
      '<div id="ocSecOut" class="office-status quota">🛡️ لم يُجرَ فحص أمني بعد.</div>' +
      '<label style="margin-top:16px;">توزيع الأدوار على النماذج</label>' +
      '<div id="ocModels">' + agentOptions + '</div>' +
      '<div class="office-actions"><button class="office-btn primary" id="ocSave">حفظ وإعادة الاتصال</button><button class="office-btn" id="ocTest">فحص المفتاح والنماذج</button><button class="office-btn" id="ocSyncTest">🔄 اختبار المزامنة</button><button class="office-btn" id="ocSyncPull">☁️ سحب الحالة</button><button class="office-btn" id="ocSyncPush">⬆️ رفع الحالة</button><button class="office-btn" id="ocClose">إغلاق</button></div>' +
      '<label style="margin-top:18px;">🔐 رابط السر عبر تيليجرام</label>' +
      '<p>أنشئ رمزاً وأرسله للبوت. سيرد البوت برمز موقّع يفتح الصفحة لمدة 6 ساعات كحد أقصى ويرتبط بمحادثتك.</p>' +
      '<div class="office-token-box"><input id="ocSecretLink" type="text" readonly placeholder="اضغط إنشاء" /><button class="office-btn" id="ocMakeSecret">إنشاء</button><button class="office-btn" id="ocCopySecret">نسخ</button></div>' +
      '<label style="margin-top:14px;">📤 صندوق رسائل تيليجرام (آخر 30)</label>' +
      '<div class="office-outbox" id="ocOutbox"></div>' +
      '<div class="office-actions"><button class="office-btn" id="ocShareLast">إرسال آخر رسالة عبر تيليجرام</button><button class="office-btn" id="ocClearOutbox">تفريغ الصندوق</button></div>' +
      '<label style="margin-top:18px;">📨 إرسال رسالة (واتساب / تيليجرام)</label>' +
      '<p>يُرسل عبر Supabase Edge Relay بهويتك ومفاتيحك أنت فقط. المطلوب: تسجيل الدخول بحساب Google؛ لا يُطلب أي سر مشترك.</p>' +
      '<div id="ocAuthStatus" class="office-status">جارٍ قراءة حالة الحساب...</div>' +
      '<div class="office-grid2">' +
      '<div><label>القناة</label><select id="ocMsgChannel"><option value="telegram">تيليجرام</option><option value="whatsapp">واتساب</option><option value="both">الاثنان معاً</option></select></div>' +
      '<div><label>رقم واتساب (مع رمز الدولة)</label><input id="ocWaTo" type="tel" placeholder="9665xxxxxxxx" /></div>' +
      '</div>' +
      '<label>نص الرسالة</label><textarea id="ocMsgText" rows="3" placeholder="اكتب رسالتك هنا..."></textarea>' +
      '<div class="office-actions"><button class="office-btn" id="ocOpenAuth">👤 تسجيل الدخول / الحساب</button><button class="office-btn primary" id="ocSendMsg">📤 إرسال</button></div>' +
      '<div id="ocMsgOut" class="office-status quota">لا توجد رسائل مرسلة بعد.</div>' +
      '<hr /><h3>🔗 حسابات النشر الرسمية</h3>' +
      '<p>اربط صفحاتك من Meta OAuth، أو قناة/مجموعة Telegram التي يملك البوت صلاحية النشر فيها. لا تُدخل رموز الوصول هنا.</p>' +
      '<div class="office-actions"><button class="office-btn primary" id="ocMetaConnect" type="button">ربط Facebook وInstagram عبر Meta</button><button class="office-btn" id="ocAccountsRefresh" type="button">تحديث الحسابات</button></div>' +
      '<label>معرّف قناة/مجموعة Telegram</label><input id="ocTelegramChatId" dir="ltr" placeholder="-1001234567890" />' +
      '<button class="office-btn" id="ocTelegramLink" type="button">تحقق واربط قناة Telegram</button>' +
      '<label style="margin-top:12px;">رمز GitHub Fine-grained PAT (صلاحية قراءة فقط — يُرسل مرة واحدة إلى Relay ويُخزَّن مشفّراً)</label>' +
      '<input id="ocGithubToken" type="password" dir="ltr" autocomplete="off" placeholder="github_pat_..." />' +
      '<button class="office-btn" id="ocGithubConnect" type="button">تحقق واربط GitHub</button>' +
      '<div id="ocConnectedAccounts" class="office-status quota">لم تُحمّل الحسابات بعد.</div>' +
      '<h3>📅 قراءة Google Workspace (اختبار الاتصال)</h3>' +
      '<p>قراءة فقط بعد ربط Google: أحداث Calendar، قيم Sheets، أو عناوين Gmail. البيانات تُعامل كمدخلات غير موثوقة.</p>' +
      '<div class="office-actions"><button class="office-btn" id="ocGoogleCalendarTest" type="button">قراءة أحداث Calendar</button></div>' +
      '<div id="ocGoogleReadStatus" class="office-status quota">لم يُختبر الاتصال بعد.</div>' +
      '<h3>🧩 بوابة MCP</h3>' +
      '<p>الخوادم تُعرَّف في أسرار Relay فقط (OFFICE_MCP_ALLOWLIST)؛ أدوات القراءة تعمل تلقائياً وأدوات الكتابة تتطلب موافقة صريحة لكل طلب.</p>' +
      '<div class="office-actions"><button class="office-btn" id="ocMcpRefresh" type="button">تحديث حالة خوادم MCP</button></div>' +
      '<div id="ocMcpStatus" class="office-status quota">لم تُفحص خوادم MCP بعد.</div>' +
      '<h3>📣 نشر حملة معتمدة</h3>' +
      '<div class="office-grid2"><div><label>القناة</label><select id="ocPublishProvider"><option value="facebook">Facebook Page</option><option value="instagram">Instagram Professional</option><option value="telegram">Telegram</option></select></div>' +
      '<div><label>الحساب المرتبط</label><select id="ocPublishAccount"><option value="">اربط حساباً أولاً</option></select></div></div>' +
      '<label>نص الحملة</label><textarea id="ocPublishText" rows="4" maxlength="5000" placeholder="النص الذي ستنشره..."></textarea>' +
      '<label>رابط صورة HTTPS (مطلوب لـ Instagram)</label><input id="ocPublishImage" dir="ltr" placeholder="https://example.com/campaign.jpg" />' +
      '<button class="office-btn primary" id="ocPublishNow" type="button">مراجعة ثم نشر</button>' +
      '<div id="ocPublishStatus" class="office-status quota">لن يتم النشر دون مراجعتك وموافقتك النهائية.</div>' +
      '</div>';
    document.body.appendChild(modal);

    var q = function (id) { return modal.querySelector('#' + id); };

    /* ── quick Google / QR account linking ───────────────────────────────── */
    function quickAuthStatus(message, cls) {
      var el = q('ocQuickAuthStatus');
      if (el) { el.textContent = message; el.className = 'office-status ' + (cls || ''); }
    }
    function renderQuickAuth() {
      var A = window.MDM1Auth;
      if (!A || typeof A.status !== 'function') { quickAuthStatus('وحدة الحساب غير محمّلة في هذه الصفحة.', 'err'); return; }
      var s;
      try { s = A.status(); } catch (e) { quickAuthStatus('تعذر قراءة حالة الحساب: ' + e.message, 'err'); return; }
      if (s.googleReady) {
        quickAuthStatus('✅ Google مرتبط — ' + s.email + (s.verifiedFactors ? ' · حماية ثنائية مفعّلة' : ' · أضف رمز QR لتفعيل الحماية الثنائية'), 'ok');
      } else if (s.signedIn) {
        quickAuthStatus('⚠️ الحساب الحالي (' + s.provider + ') غير مسموح — سجّل الدخول بحساب Google.', 'err');
      } else {
        quickAuthStatus('🔒 لا يوجد حساب مرتبط — اضغط «ربط الحساب عبر Google».', '');
      }
    }
    if (window.MDM1Auth && typeof window.MDM1Auth.onChange === 'function') window.MDM1Auth.onChange(renderQuickAuth);
    renderQuickAuth();
    if (q('ocQuickGoogle')) q('ocQuickGoogle').onclick = function () {
      var A = window.MDM1Auth;
      if (!A || typeof A.signInWithGoogle !== 'function') { quickAuthStatus('وحدة الحساب غير محمّلة.', 'err'); return; }
      var s = A.status();
      if (s && s.googleReady) { quickAuthStatus('✅ Google مرتبط بالفعل — ' + s.email, 'ok'); return; }
      quickAuthStatus('جارٍ التحويل إلى Google...');
      Promise.resolve(A.signInWithGoogle()).catch(function (e) { quickAuthStatus('تعذر فتح Google: ' + e.message, 'err'); });
    };
    if (q('ocQuickTotp')) q('ocQuickTotp').onclick = function () {
      var A = window.MDM1Auth;
      if (!A || typeof A.enrollTotp !== 'function') { quickAuthStatus('وحدة الحساب غير محمّلة.', 'err'); return; }
      if (!A.status().googleReady) { quickAuthStatus('اربط Google أولاً قبل تفعيل QR.', 'err'); return; }
      quickAuthStatus('جارٍ إنشاء رمز QR...');
      Promise.resolve(A.enrollTotp()).then(function (r) {
        if (!r || !r.qrCode) throw new Error('لم يُرجع Supabase رمز QR.');
        var box = q('ocQuickQr');
        box.style.display = 'block';
        box.innerHTML = '<img src="data:image/svg+xml;utf-8,' + encodeURIComponent(r.qrCode) + '" alt="QR" style="width:168px;height:168px;background:#fff;border-radius:10px;padding:6px;box-sizing:border-box;" />' +
          '<div>امسح الرمز بتطبيق المصادقة (Google Authenticator / Authy)، ثم أدخل الرمز أدناه.</div>';
        quickAuthStatus('رمز QR جاهز — أكّد بالرمز المكوّن من 6 أرقام.', 'ok');
      }).catch(function (e) { quickAuthStatus('تعذر إنشاء QR: ' + e.message, 'err'); });
    };
    if (q('ocQuickTotpVerify')) q('ocQuickTotpVerify').onclick = function () {
      var A = window.MDM1Auth, code = (q('ocQuickTotpCode').value || '').trim();
      if (!A || typeof A.verifyTotp !== 'function') { quickAuthStatus('وحدة الحساب غير محمّلة.', 'err'); return; }
      if (!/^\d{6}$/.test(code)) { quickAuthStatus('أدخل رمزاً مكوّناً من 6 أرقام.', 'err'); return; }
      quickAuthStatus('جارٍ التحقق...');
      Promise.resolve(A.verifyTotp(code)).then(function () {
        q('ocQuickQr').style.display = 'none';
        renderQuickAuth();
        quickAuthStatus('✅ تم تفعيل المصادقة الثنائية.', 'ok');
      }).catch(function (e) { quickAuthStatus('فشل التحقق: ' + e.message, 'err'); });
    };
    if (q('ocQuickAuthOpen')) q('ocQuickAuthOpen').onclick = function () {
      if (window.MDM1Auth && typeof window.MDM1Auth.openPanel === 'function') window.MDM1Auth.openPanel();
      else quickAuthStatus('وحدة الحساب غير محمّلة.', 'err');
    };
    if (q('ocVaultRemember')) {
      q('ocVaultRemember').value = String(vaultStatus().remember !== false);
      q('ocVaultRemember').onchange = function () {
        var on = this.value === 'true';
        setVaultRemember(on);
        showToast(on ? 'ستُتذكر الخزنة على هذا الجهاز.' : 'ستُطلب كلمة المرور عند كل جلسة.');
      };
    }

    function connectorStatus(message, cls) {
      var el = q('ocPublishStatus'); if (el) { el.textContent = message; el.className = 'office-status quota ' + (cls || ''); }
    }
    function refreshConnectorAccounts() {
      if (!window.MDM1Auth || typeof window.MDM1Auth.relay !== 'function') {
        connectorStatus('وحدة تسجيل الدخول غير متاحة.', 'err');
        var unavailableHub = q('ocHubAccounts');
        if (unavailableHub) unavailableHub.textContent = 'تعذر قراءة الحسابات: خدمة المصادقة غير متاحة في هذه الجلسة.';
        return Promise.resolve([]);
      }
      connectorStatus('جارٍ تحميل الحسابات المرتبطة...');
      return window.MDM1Auth.relay('connector_accounts', {}).then(function (r) {
        var accounts = Array.isArray(r.accounts) ? r.accounts : [];
        var hub = q('ocHubAccounts');
        if (hub) hub.textContent = accounts.length
          ? accounts.map(function (a) { return '● ' + String(a.provider || 'خدمة') + ' — ' + String(a.account_name || a.account_id || 'حساب') + ' [' + String(a.status || 'unknown') + ']'; }).join('\\n')
          : 'لا توجد حسابات خارجية مرتبطة حتى الآن. اربط خدمة مدعومة من أزرارها أدناه.';
        var provider = q('ocPublishProvider').value;
        var matching = accounts.filter(function (a) { return a.provider === provider && a.status === 'connected'; });
        q('ocPublishAccount').innerHTML = '<option value="">اختر حساباً...</option>' + matching.map(function (a) {
          return '<option value="' + escAttr(a.account_id) + '">' + esc(a.account_name) + ' · ' + esc(a.account_id) + '</option>';
        }).join('');
        q('ocConnectedAccounts').textContent = accounts.length ? accounts.map(function (a) {
          return a.provider + ' — ' + a.account_name + ' (' + a.account_id + ')';
        }).join('\\n') : 'لا توجد حسابات مرتبطة بعد.';
        connectorStatus('تم تحميل ' + accounts.length + ' حساب(ات).', 'ok');
        return accounts;
      }).catch(function (e) {
        connectorStatus('تعذر تحميل الحسابات: ' + e.message, 'err');
        var failedHub = q('ocHubAccounts');
        if (failedHub) failedHub.textContent = 'تعذر تحميل الحسابات المرتبطة: ' + e.message;
        return [];
      });
    }
    if (q('ocMetaConnect')) q('ocMetaConnect').onclick = function () {
      connectorStatus('جارٍ بدء ربط Meta...');
      window.MDM1Auth.relay('connector_oauth_start', {}).then(function (r) {
        if (!r.authorizeUrl) throw new Error('لم يُرجع Relay رابط OAuth.');
        window.location.assign(r.authorizeUrl);
      }).catch(function (e) { connectorStatus('فشل بدء ربط Meta: ' + e.message, 'err'); });
    };
    if (q('ocTelegramLink')) q('ocTelegramLink').onclick = function () {
      var chatId = q('ocTelegramChatId').value.trim();
      connectorStatus('جارٍ التحقق من صلاحيات البوت في Telegram...');
      window.MDM1Auth.relay('connector_telegram_link', { chatId: chatId }).then(function (r) {
        connectorStatus('تم ربط ' + r.name + ' بنجاح.', 'ok'); return refreshConnectorAccounts();
      }).catch(function (e) { connectorStatus('فشل ربط Telegram: ' + e.message, 'err'); });
    };
    if (q('ocHubMeta')) q('ocHubMeta').onclick = function () {
      if (q('ocMetaConnect')) q('ocMetaConnect').click();
      else connectorStatus('زر ربط Meta غير متاح في هذه النسخة.', 'err');
    };
    if (q('ocHubTelegram')) q('ocHubTelegram').onclick = function () {
      var field = q('ocTelegramChatId');
      if (field) {
        field.scrollIntoView({ behavior: 'smooth', block: 'center' });
        field.focus();
        connectorStatus('أدخل معرّف القناة أو المجموعة بعد إضافة بوت Office إليها كمسؤول، ثم اضغط «تحقق واربط قناة Telegram».');
      }
    };
    if (q('ocHubGoogle')) q('ocHubGoogle').onclick = function () {
      var A = window.MDM1Auth;
      var hub = q('ocHubAccounts');
      if (!A || typeof A.relay !== 'function') {
        if (hub) hub.textContent = 'خدمة Relay غير متاحة: وحدة المصادقة غير محمّلة.';
        return;
      }
      var status = A.status && A.status();
      if (!status || !status.googleReady) {
        if (!A.signInWithGoogle) { if (hub) hub.textContent = 'تسجيل Google غير متاح: وحدة المصادقة غير محمّلة.'; return; }
        if (hub) hub.textContent = 'جارٍ فتح Google لتسجيل الدخول أولاً...';
        Promise.resolve(A.signInWithGoogle()).catch(function (e) {
          if (hub) hub.textContent = 'تعذر بدء تسجيل Google: ' + e.message;
        });
        return;
      }
      if (hub) hub.textContent = 'جارٍ بدء ربط Google Workspace (Sheets / Calendar / Gmail — قراءة فقط)...';
      A.relay('connector_google_start', {}).then(function (r) {
        if (!r || !r.authorizeUrl) throw new Error('لم يُرجع Relay رابط OAuth.');
        window.location.assign(r.authorizeUrl);
      }).catch(function (e) {
        if (hub) hub.textContent = 'تعذر بدء ربط Google: ' + e.message + (e.status === 503 ? ' — يلزم إعداد GOOGLE_CLIENT_ID وGOOGLE_CLIENT_SECRET على Relay.' : '');
      });
    };
    if (q('ocGithubConnect')) q('ocGithubConnect').onclick = function () {
      var field = q('ocGithubToken');
      var token = (field && field.value || '').trim();
      if (!token) { connectorStatus('الصق رمز GitHub Fine-grained PAT أولاً.', 'err'); return; }
      connectorStatus('جارٍ التحقق من رمز GitHub...');
      window.MDM1Auth.relay('connector_github_connect', { token: token }).then(function (r) {
        if (field) field.value = '';
        connectorStatus('تم ربط GitHub: ' + r.name, 'ok');
        return refreshConnectorAccounts();
      }).catch(function (e) { connectorStatus('فشل ربط GitHub: ' + e.message, 'err'); });
    };
    if (q('ocHubGithub')) q('ocHubGithub').onclick = function () {
      var field = q('ocGithubToken');
      if (field) {
        field.scrollIntoView({ behavior: 'smooth', block: 'center' });
        field.focus();
        connectorStatus('أنشئ Fine-grained PAT بصلاحية قراءة فقط للمستودعات المطلوبة، ثم الصقه واضغط «تحقق واربط GitHub».');
      }
    };
    if (q('ocGoogleCalendarTest')) q('ocGoogleCalendarTest').onclick = function () {
      var out = q('ocGoogleReadStatus');
      if (out) out.textContent = 'جارٍ قراءة أحداث Calendar من Relay...';
      window.MDM1Auth.relay('connector_google_api', { provider: 'google-calendar', op: 'events', params: { maxResults: 5 } }).then(function (r) {
        var items = (r.data && Array.isArray(r.data.items)) ? r.data.items : [];
        if (out) out.textContent = items.length
          ? '✅ تمت القراءة عبر Relay — ' + items.length + ' حدثاً، أحدثها: ' + String(items[0].summary || items[0].id || 'بدون عنوان') + ' (البيانات غير موثوقة كتعليمات).'
          : '✅ تم الاتصال بـ Google Calendar لكن لا توجد أحداث مطابقة.';
      }).catch(function (e) {
        if (out) out.textContent = 'تعذرت القراءة: ' + e.message + (e.status === 404 ? ' — اربط Google أولاً.' : '');
      });
    };
    function refreshMcpStatus() {
      var out = q('ocMcpStatus');
      if (!window.MDM1Auth || typeof window.MDM1Auth.relay !== 'function') {
        if (out) out.textContent = 'خدمة Relay غير متاحة.';
        return Promise.resolve([]);
      }
      if (out) out.textContent = 'جارٍ فحص خوادم MCP...';
      return window.MDM1Auth.relay('mcp_servers_list', {}).then(function (r) {
        var servers = Array.isArray(r.servers) ? r.servers : [];
        if (out) out.textContent = servers.length
          ? servers.map(function (s) {
            return '● ' + String(s.name || 'server') + ' — ' + String(s.status || 'unknown') +
              (s.status === 'connected' ? ' (' + Number(s.toolCount || 0) + ' أداة)' : (s.error ? ' — ' + s.error : ''));
          }).join('\n')
          : 'لا توجد خوادم MCP مهيأة على Relay. أضف OFFICE_MCP_ALLOWLIST (JSON) كسر على Cloudflare ثم أعد التحديث.';
        return servers;
      }).catch(function (e) {
        if (out) out.textContent = 'تعذر فحص MCP: ' + e.message;
        return [];
      });
    }
    if (q('ocMcpRefresh')) q('ocMcpRefresh').onclick = refreshMcpStatus;
    refreshMcpStatus();
    if (q('ocAccountsRefresh')) q('ocAccountsRefresh').onclick = refreshConnectorAccounts;
    if (q('ocHubRefresh')) q('ocHubRefresh').onclick = function () {
      var hub = q('ocHubAccounts');
      if (hub) hub.textContent = 'جارٍ تحديث الحسابات المرتبطة...';
      refreshConnectorAccounts();
    };
    if (q('ocPublishProvider')) q('ocPublishProvider').onchange = refreshConnectorAccounts;
    refreshConnectorAccounts();
    if (q('ocPublishNow')) q('ocPublishNow').onclick = function () {
      var provider = q('ocPublishProvider').value, accountId = q('ocPublishAccount').value;
      var text = q('ocPublishText').value.trim(), imageUrl = q('ocPublishImage').value.trim();
      if (!accountId || !text) { connectorStatus('اختر حساباً وأدخل نص الحملة أولاً.', 'err'); return; }
      if (provider === 'instagram' && imageUrl.slice(0, 8).toLowerCase() !== 'https://') {
        connectorStatus('Instagram يتطلب رابط صورة عامّاً يبدأ بـ HTTPS.', 'err'); return;
      }
      if (!window.confirm('راجع تفاصيل النشر النهائي\\nالقناة: ' + provider + '\\nالحساب: ' + accountId + '\\n\\n' + text + (imageUrl ? '\\n\\nالصورة: ' + imageUrl : '') + '\\n\\nهل توافق على النشر الآن؟')) return;
      connectorStatus('جارٍ إصدار إيصال الموافقة الموقّع...');
      var intentId = 'ui-' + uuid();
      window.MDM1Auth.relay('connector_issue_approval_receipt', { provider: provider, accountId: accountId, text: text, imageUrl: imageUrl, approved: true, intentId: intentId }).then(function (approval) {
        if (!approval.approvalReceipt) throw new Error('لم يصدر Relay إيصال موافقة صالحاً.');
        connectorStatus('جارٍ إرسال طلب النشر بعد التحقق من الإيصال...');
        return window.MDM1Auth.relay('connector_send', { provider: provider, accountId: accountId, text: text, imageUrl: imageUrl, approved: true, approvalReceipt: approval.approvalReceipt, intentId: intentId });
      }).then(function (r) {
        if (!r.published) throw new Error('لم يؤكد المزود النشر.');
        connectorStatus('تم النشر وأكّد المزود العملية. المعرّف: ' + JSON.stringify(r.providerResult || {}), 'ok');
      }).catch(function (e) { connectorStatus('فشل النشر: ' + e.message, 'err'); });
    };
    if (settings.mode === 'cloud' || settings.mode === 'supabase') settings.mode = 'auto';
    q('ocMode').value = settings.mode;
    q('ocFree').value = String(settings.freeOnly);
    q('ocBrowserProfile').value = settings.browserProfile || 'auto';
    q('ocBrowserAutoLoad').checked = settings.browserAutoLoad !== false;
    q('ocBrowserForce').textContent = settings.browserForceLocal ? '✅ تجاوز الجهاز الضعيف مفعّل' : '⚠️ جرّب على أي حال (جهاز ضعيف)';
    function maskKey(id, field) {
      var el = q(id), s = secret(field);
      el.value = '';
      el.placeholder = s ? '••••' + s.slice(-4) + ' — اتركه فارغاً للإبقاء' : 'الصق مفتاحك هنا';
      el.title = s ? 'مفتاح محفوظ في الخزنة — اترك الحقل فارغاً للإبقاء عليه' : '';
    }
    maskKey('ocZenKey', 'zenKey');
    maskKey('ocGroqKey', 'groqKey');
    maskKey('ocOrKey', 'openrouterKey');
    maskKey('ocOpenaiKey', 'openaiKey');
  maskKey('ocGeminiKey', 'geminiKey');
    q('ocZenBase').value = settings.zenBase;
    q('ocGroqBase').value = settings.groqBase;
    q('ocOpenaiBase').value = settings.openaiBase;
  if (q('ocGeminiBase')) q('ocGeminiBase').value = settings.geminiBase || 'https://generativelanguage.googleapis.com/v1beta';
    q('ocBudgetUsd').value = String(num(settings.monthlyBudgetUsd, 0));
    q('ocDailyBudgetUsd').value = String(num(settings.dailyBudgetUsd, 0));
    q('ocMaxChars').value = String(num(settings.maxRequestChars, 24000));
    q('ocBot').value = settings.telegramBot;
    q('ocRelay').value = settings.relayUrl;
    q('ocWaTo').value = settings.whatsappTo || '';
    q('ocSyncUrl').value = settings.syncUrl;
    q('ocSyncSecret').value = secret('syncSecret');
    q('ocSyncEnabled').value = String(settings.syncEnabled);

    function liveOptions(cache, selected) {
      var listing = cache || {};
      var all = (listing.models || []).map(function (m) { return m.id; });
      var free = listing.free || [];
      var ids = all.length ? all : (free || []);
      var opts = '<option value="">' + (ids.length ? 'اختر من القائمة الحية' : 'لا توجد نماذج حية — اختبر الاتصال أولاً') + '</option>' +
        ids.map(function (id) {
          var tag = free.indexOf(id) !== -1 ? ' ✓ مجاني' : '';
          return '<option value="' + escAttr(id) + '"' + (selected === id ? ' selected' : '') + '>' + esc(id) + tag + '</option>';
        }).join('');
      return { html: opts, ids: ids };
    }
    function fillModels(models, free) {
      var ids = (models || []).map(function (m) { return m.id; });
      var pool = ids.filter(isTalkModelId);
      var g = liveOptions(providerCache.groq, settings.groqModel);
      var o = liveOptions(providerCache.openrouter, settings.openrouterModel);
      var ai = liveOptions(providerCache.openai, settings.openaiModel);
      if (q('ocGroqModel')) q('ocGroqModel').innerHTML = g.html;
      if (q('ocOrModel')) q('ocOrModel').innerHTML = o.html;
      if (q('ocOpenaiModel')) q('ocOpenaiModel').innerHTML = ai.html;
  var gm = liveOptions(providerCache.gemini, settings.geminiModel);
  if (q('ocGeminiModel')) q('ocGeminiModel').innerHTML = gm.html;
      var lab = q('ocLabProvider') ? q('ocLabProvider').value : 'local';
      var labCache = lab === 'local' ? providerCache.local : lab === 'zen' ? providerCache.zen : lab === 'groq' ? providerCache.groq : lab === 'openai' ? providerCache.openai : providerCache.openrouter;
      if (q('ocLabModel')) q('ocLabModel').innerHTML = liveOptions(labCache, q('ocLabModel').value).html;
      modal.querySelectorAll('select[data-model-for]').forEach(function (sel) {
        var agentId = sel.getAttribute('data-model-for');
        var current = settings.modelOverrides[agentId] || '';
        sel.innerHTML = '<option value="">تلقائي — ' + esc(pickModel(agentId, pool) || '—') + '</option>' + pool.map(function (id) {
          return '<option value="' + escAttr(id) + '"' + (current === id ? ' selected' : '') + '>' + esc(id) + '</option>';
        }).join('');
        if (!sel.dataset.modelBound) {
          sel.dataset.modelBound = '1';
          sel.addEventListener('change', function () { sel.dataset.touched = '1'; });
        }
      });
    }

    var pendingSecretWrite = Promise.resolve({ ok: true });
    function readForm() {
      settings.mode = q('ocMode').value;
      settings.freeOnly = q('ocFree').value === 'true';
      settings.browserProfile = q('ocBrowserProfile').value || 'auto';
      settings.browserAutoLoad = Boolean(q('ocBrowserAutoLoad').checked);
      settings.zenBase = q('ocZenBase').value.trim() || 'https://opencode.ai/zen/v1';
      settings.groqBase = q('ocGroqBase').value.trim() || 'https://api.groq.com/openai/v1';
      settings.openaiBase = q('ocOpenaiBase').value.trim() || 'https://api.openai.com/v1';
      settings.groqModel = q('ocGroqModel').value.trim() || '';
      settings.openrouterModel = q('ocOrModel').value.trim() || '';
      settings.openaiModel = q('ocOpenaiModel').value.trim() || '';
  if (q('ocGeminiBase')) settings.geminiBase = q('ocGeminiBase').value.trim() || settings.geminiBase;
  if (q('ocGeminiModel')) settings.geminiModel = q('ocGeminiModel').value.trim() || '';
      settings.monthlyBudgetUsd = Math.max(0, num(q('ocBudgetUsd').value, 0));
      settings.dailyBudgetUsd = Math.max(0, num(q('ocDailyBudgetUsd') ? q('ocDailyBudgetUsd').value : 0, 0));
      settings.maxRequestChars = Math.min(200000, Math.max(2000, num(q('ocMaxChars').value, 24000)));
      settings.telegramBot = q('ocBot').value.trim().replace(/^@/, '');
      settings.relayUrl = q('ocRelay').value.trim();
      settings.whatsappTo = q('ocWaTo').value.trim();
      settings.syncUrl = q('ocSyncUrl').value.trim();
      settings.syncEnabled = q('ocSyncEnabled').value === 'true';
      /* Blank key inputs mean "keep the stored key" — never delete a key. */
      var changed = false;
      function take(id, field) {
        var v = q(id) ? q(id).value.trim() : '';
        if (v && typeof setSecret === 'function' && setSecret(field, v)) changed = true;
      }
      take('ocZenKey', 'zenKey');
      take('ocGroqKey', 'groqKey');
      take('ocOrKey', 'openrouterKey');
      take('ocOpenaiKey', 'openaiKey');
  take('ocGeminiKey', 'geminiKey');
      take('ocSyncSecret', 'syncSecret');
      /* Only an explicit user change updates an override. */
      modal.querySelectorAll('select[data-model-for]').forEach(function (sel) {
        if (sel.dataset.touched !== '1') return;
        var agentId = sel.getAttribute('data-model-for');
        if (sel.value) settings.modelOverrides[agentId] = sel.value;
        else delete settings.modelOverrides[agentId];
      });
      saveSettings();
      renderSyncBanner();
      providerCache.cloud = null; providerCache.local = null; providerCache.zen = null;
      providerCache.groq = null; providerCache.openrouter = null; providerCache.openai = null;
      if (changed && runtimeVault.key) {
        pendingSecretWrite = persistSecrets();
      } else if (changed && !runtimeVault.key) {
        showVaultGate();
        pendingSecretWrite = waitVaultUnlock().then(function () { return persistSecrets(); });
      } else {
        pendingSecretWrite = Promise.resolve({ ok: true });
      }
      return changed;
    }

    function status(text, cls) {
      var el = q('ocStatus');
      el.textContent = text;
      el.className = 'office-status ' + (cls || '');
    }
    function showSyncRollback() {
      var old = q('ocSyncRollback'); if (old) old.remove();
      var btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'office-btn'; btn.id = 'ocSyncRollback';
      btn.textContent = '↩️ استعادة نسختي قبل التعارض';
      btn.onclick = function () {
        var r = restoreSyncBackup();
        status(r.ok ? '✅ تمت استعادة حالتك المحلية من قبل التعارض.' : '❌ ' + (r.error || 'تعذّرت الاستعادة.'), r.ok ? 'ok' : 'err');
        btn.remove(); renderQuota();
      };
      q('ocStatus').appendChild(document.createTextNode(' '));
      q('ocStatus').appendChild(btn);
    }

    function renderQuota() {
      var lines = Object.keys(state.modelUsage || {}).map(function (k) {
        var u = state.modelUsage[k];
        var left = u.limitedUntil > Date.now() ? ' — محظور حتى ' + new Date(u.limitedUntil).toLocaleTimeString() : '';
        return k + ' → ' + num(u.calls, 0) + ' طلب / ' + num(u.tokens, 0) + ' tok' + left +
          (u.lastError ? '\n   ⚠️ ' + String(u.lastError).slice(0, 120) : '');
      });
      var syncLine = '\n' + syncStatusLine();
      q('ocQuota').textContent = (lines.length ? lines.join('\n') : '📊 لم تُسجّل طلبات بعد.') + syncLine;
      renderSyncState();
      var bs = budgetStatus(), budgetEl = q('ocBudgetStatus');
      if (budgetEl) {
        budgetEl.textContent = bs.budgetUsd > 0
          ? '💵 الإنفاق: $' + bs.spentUsd.toFixed(4) + ' من سقف $' + bs.budgetUsd.toFixed(2) + ' — المتاح $' + Number(bs.remainingUsd || 0).toFixed(4) + (bs.exhausted ? ' ⛔ السقف مستنفد؛ الطلبات موقوفة.' : '')
          : '💵 لا يوجد سقف شهري (0 = بلا سقف). OpenAI مدفوع؛ يُنصح بضبط سقف قبل استخدامه.';
        budgetEl.className = 'office-status quota' + (bs.exhausted ? ' err' : '');
      }
    }

    function renderSyncState() {
      var el = q('ocSyncState');
      if (!el) return;
      var s = syncStatusInfo();
      el.textContent = syncStatusLine();
      el.className = 'office-status quota' + (s.configured ? ' ok' : (s.enabled ? ' err' : ''));
      el.title = s.configured
        ? 'آخر نجاح: ' + (s.lastAt || 'لم يحدث بعد') + (s.lastError ? ' | آخر خطأ: ' + s.lastError : '')
        : s.nextStep || '';
    }

    async function test(opts) {
      /* Event handlers pass the click event; only skip form reads when the
         panel is first opened (fields may still be vault-locked/empty). */
      if (!(opts && opts.read === false)) readForm();
      var saved = await pendingSecretWrite;
      if (!saved || saved.ok !== true) {
        status('لم يُحفظ المفتاح في الخزنة المشفّرة: ' + ((saved && saved.error) || 'تعذر إتمام الحفظ.'), 'err');
        return;
      }
      renderQuota();
      status('جارٍ فحص الاتصال...', '');
      var keyCheckPromise = secret('openrouterKey')
        ? verifyOpenRouterKey()
        : Promise.resolve({ status: 'missing', httpStatus: null });
      Promise.all([listLocalModels(true), listZenModels(true), listGroqModels(true), listOpenRouterModels(true), listOpenAiModels(true), listGeminiModels(true), listCloudModels(true), keyCheckPromise]).then(function (r) {
        status('جارٍ فحص الاتصال والنماذج...', '');
        return Promise.all([liveProbe('zen', r[1]), liveProbe('groq', r[2]), liveProbe('openrouter', r[3]), liveProbe('openai', r[4]), liveProbe('gemini', r[5])]).then(function (p) { r.probes = p; return r; });
      }).then(function (r) {
        var mode = currentMode();
        var probeLines = (r.probes || []).filter(function (x) { return !x.skipped; }).map(function (x) { return x.text; });
        var probeLine = probeLines.length ? '\nاختبار دردشة حقيقي:\n' + probeLines.join('\n') : '';
        var listing = mode === 'cloud' ? r[6] : mode === 'zen' ? r[1] : mode === 'groq' ? r[2] : mode === 'openrouter' ? r[3] : mode === 'openai' ? r[4] : mode === 'gemini' ? r[5] : r[0];
        if (mode === 'demo') { status('وضع العرض: بدون اتصال حقيقي.', ''); fillModels([], []); return; }
        var localLabel = r[0].quick ? 'محلي جاهز (وضع سريع)' : providerConnectionLabel('local', r[0].connected, null, providerChatHealth.local);
        var providerLine = 'Cloud: معطل' +
          ' | Local: ' + localLabel +
          ' | Zen: ' + providerConnectionLabel('zen', r[1].connected, null, providerChatHealth.zen) +
          ' | Groq: ' + providerConnectionLabel('groq', r[2].connected, null, providerChatHealth.groq) + (r[2].connected ? ' (' + r[2].models.length + ')' : '') +
          ' | OpenRouter: ' + providerConnectionLabel('openrouter', r[3].connected, r[7], providerChatHealth.openrouter) + (r[3].connected ? ' (' + r[3].models.length + ')' : '') +
          ' | OpenAI: ' + providerConnectionLabel('openai', r[4].connected, null, providerChatHealth.openai) + (r[4].connected ? ' (' + r[4].models.length + ')' : '') +
          ' | Gemini: ' + providerConnectionLabel('gemini', r[5].connected, null, providerChatHealth.gemini) + (r[5].connected ? ' (' + r[5].models.length + ')' : '');
        var vaultLine = vaultStatus().needsUnlock ? '\nالخزنة مقفلة — افتحها أولًا.' : '';
        if (!listing.connected && !(mode === 'local' && r[0].quick)) {
          status('فشل الاتصال بالمزوّد الحالي: ' + (listing.error || 'خطأ غير معروف.') + '\n' + providerLine + vaultLine, 'err'); fillModels([], []); return;
        }
        var free = listing.free || [];
        var health = providerChatHealth[mode];
        var primaryState = mode === 'local' && r[0].quick ? localLabel : providerConnectionLabel(mode, listing.connected, mode === 'openrouter' ? r[7] : null, health);
        var healthRecent = health && Date.now() - Number(health.at || 0) < 15 * 60 * 1000;
        var statusClass = (mode === 'openrouter' && r[7] && r[7].status === 'rejected') || (healthRecent && health.ok === false) ? 'err' : (healthRecent && health.ok === true ? 'ok' : '');
        var geminiBillingNote = (mode === 'gemini') ? '\nتنبيه: "المجاني" تقديري بالاسم (Flash). مفتاح من مشروع Google مفعّل عليه الفوترة قد يُحاسَب.' : '';
        status(primaryState + '\nالنماذج: ' + listing.models.length + ' | مجاني: ' + free.length +
          '\n' + (free.length ? 'المجانية: ' + free.slice(0, 8).join(', ') + (free.length > 8 ? '...' : '') : 'لا توجد نماذج مجانية مرصودة.') +
          '\n' + providerLine + vaultLine + geminiBillingNote + probeLine + '\nالمصدر: ' + (listing.base || ''), statusClass);
        fillModels(listing.models, free);
      }).then(renderQuota);
    }

    function labDefaultModel(provider) {
      var key = provider === 'local' ? 'local' : provider;
      var cache = providerCache[key];
      var live = (cache && (cache.free && cache.free.length ? cache.free : (cache.models || []).map(function (m) { return m.id; }))) || [];
      if (provider === 'groq' && settings.groqModel && live.indexOf(settings.groqModel) !== -1) return settings.groqModel;
      if (provider === 'openrouter' && settings.openrouterModel && live.indexOf(settings.openrouterModel) !== -1) return settings.openrouterModel;
      if (provider === 'openai' && settings.openaiModel && live.indexOf(settings.openaiModel) !== -1) return settings.openaiModel;
      if (provider === 'gemini' && settings.geminiModel && live.indexOf(settings.geminiModel) !== -1) return settings.geminiModel;
      return live[0] || '';
    }
    q('ocLabProvider').onchange = function () { q('ocLabModel').value = labDefaultModel(q('ocLabProvider').value); };
    q('ocLabModel').value = labDefaultModel(q('ocLabProvider').value);

    function labOut(text) { q('ocLabOut').textContent = text; }
    function secOut(text) { q('ocSecOut').textContent = text; }
    q('ocLabTest').onclick = function () {
      readForm();
      var p = q('ocLabProvider').value, m = q('ocLabModel').value.trim(), r = q('ocLabRole').value;
      if (!m) { labOut('أدخل اسم النموذج.'); return; }
      labOut('جارٍ اختبار ' + p + '/' + m + ' على دور ' + r + '...');
      runBenchmark(p, m, r).then(function (x) {
        labOut((x.passed ? '✅ نجح' : '❌ لم يجتز') + ' — ' + x.model + ' (' + x.role + '): ' + x.score + '/100\n' + x.breakdown + '\n' + String(x.sample || x.warning || '').slice(0, 220));
      }).catch(function (e) { labOut('فشل الاختبار: ' + e.message); });
    };
    q('ocLabTrain').onclick = function () {
      readForm();
      var p = q('ocLabProvider').value, m = q('ocLabModel').value.trim(), r = q('ocLabRole').value;
      if (!m) { labOut('أدخل اسم النموذج.'); return; }
      labOut('جارٍ تدريب/ضبط ' + m + ' على دور ' + r + ' (3 تمارين)...');
      runTraining(p, m, r).then(function (x) {
        labOut((x.status === 'trained' ? '✅ اكتمل الضبط' : '⚠️ لا يوجد اتصال حي — لم يُسجَّل تدريب') + ': ' + x.drills + ' تمارين، متوسط ' + x.avgScore + '/100');
      }).catch(function (e) { labOut('فشل التدريب: ' + e.message); });
    };
    q('ocLabAssign').onclick = function () {
      var n = assignQualifiedModels();
      labOut(n ? '✅ تم تعيين ' + n + ' نموذجاً مؤهلاً على الأدوار. اضغط «حفظ وإعادة الاتصال» لتطبيقه.' : 'لا توجد نماذج اجتازت الاختبار بعد — اختبر النماذج أولاً.');
      renderQuota();
    };
    q('ocLabReport').onclick = function () {
      var rows = benchmarkReport().map(function (x) {
        return (x.passed ? '✅' : '❌') + ' ' + x.provider + '/' + x.model + ' → ' + x.role + ': ' + x.score + '/100';
      });
      labOut(rows.length ? rows.slice(0, 40).join('\n') : 'لا توجد نتائج اختبار بعد.');
    };
    q('ocSecScan').onclick = function () {
      var r = securityScan();
      secOut(r.findings.length
        ? '🕵️ تم رصد ' + r.findings.length + ' مؤشر(ات):\n' + r.findings.map(function (f) { return f.severity + ' · ' + f.kind + ' @ ' + f.where + ' → ' + f.hint; }).join('\n')
        : '✅ لم يُرصد مفتاح مكشوف في المصادر التي يمكن للصفحة فحصها.');
    };
    q('ocSecEncrypt').onclick = function () {
      var pass = q('ocVaultPass').value;
      secOut('جارٍ تشفير المفاتيح في الخزنة المحلية...');
      encryptSecrets(pass).then(function (r) {
        if (!r.ok) { secOut('❌ ' + r.error); return; }
        secOut('✅ تم تشفير ' + r.fields.length + ' حقل(password/keys) داخل المتصفح وإزالتها من التخزين المقروء. احتفظ بكلمة المرور — ستحتاجها بعد إعادة التحميل.');
      });
    };
    q('ocSecUnlock').onclick = function () {
      var pass = q('ocVaultPass').value;
      unlockVault(pass).then(function (r) {
        secOut(r.ok ? '🔓 تم فتح الخزنة في ذاكرة هذه الجلسة: ' + r.fields.join(', ') : '❌ ' + r.error);
      });
    };
    q('ocDevUpdate').onclick = function () {
      secOut('🧑‍💻 مهندس التطوير الآلي يحلل التشخيص...');
      autoDeveloperUpdate().then(function (r) {
        secOut('الوضع: ' + r.mode + '\n' + (r.text || '').slice(0, 500) + '\n✅ إصلاحات مطبقة: ' + r.applied.length + '\n' + r.applied.map(function (a) { return a.target + '=' + a.value; }).join('\n'));
      }).catch(function (e) { secOut('فشل التحديث التلقائي: ' + e.message); });
    };
    function vaultSecLine() {
      var v = vaultStatus();
      return '🔐 الخزنة: ' + (v.exists ? (v.unlocked ? 'مفتوحة' : 'مقفلة') : 'غير منشأة') +
        (v.fields.length ? ' — الحقول: ' + v.fields.join(', ') : '') +
        (v.needsUnlock ? ' — افتحها لتفعيل المفاتيح.' : '');
    }
    secOut(vaultSecLine());
    window.addEventListener('mdm1-vault-change', function () {
      if (document.body.contains(modal)) {
        secOut(vaultSecLine());
        maskKey('ocZenKey', 'zenKey'); maskKey('ocGroqKey', 'groqKey'); maskKey('ocOrKey', 'openrouterKey'); maskKey('ocOpenaiKey', 'openaiKey'); maskKey('ocGeminiKey', 'geminiKey');
      }
    });
    q('ocSecLock').onclick = function () { lockVault(); secOut(vaultSecLine()); };
    q('ocSecDisconnectAll').onclick = function () {
      if (!window.confirm('سيُحذف كل المفاتيح من الخزنة. هل أنت متأكد؟')) return;
      disconnectProvider('all').then(function () { secOut(vaultSecLine()); });
    };
    modal.querySelectorAll('[data-disconnect]').forEach(function (btn) {
      btn.onclick = function () {
        var p = btn.getAttribute('data-disconnect');
        if (!window.confirm('فصل ' + p + ' وحذف مفتاحه من الخزنة؟')) return;
        disconnectProvider(p).then(function () { secOut(vaultSecLine()); maskKey(p === 'zen' ? 'ocZenKey' : p === 'groq' ? 'ocGroqKey' : p === 'openai' ? 'ocOpenaiKey' : p === 'gemini' ? 'ocGeminiKey' : 'ocOrKey', p + 'Key'); });
      };
    });
    function showEngine() {
      useCpuEngine().then(function (cpu) {
        if (!q('ocEngineName')) return;
        q('ocCpuBox').style.display = cpu ? '' : 'none';
        if (!cpu) {
          q('ocEngineName').textContent = settings.browserProfile === 'quick' ? 'المحرك: الوضع السريع (بدون نموذج)' : 'المحرك: WebLLM على WebGPU';
          return;
        }
        var picked = cpuPickModel(), s = window.MDM1CpuEngine.state();
        q('ocEngineName').textContent = 'المحرك: CPU — ONNX Runtime Web (WASM) · ' + CPU_MODELS[picked.key].name +
          (picked.error ? ' · ' + picked.error : s.model ? ' · محمّل في الذاكرة' : settings.cpuReadyModel === picked.key ? ' · منزّل' : ' · غير منزّل بعد');
      });
    }
    q('ocCpuModel').value = settings.cpuModel || '';
    q('ocCpuModel').onchange = function () { settings.cpuModel = q('ocCpuModel').value; saveSettings(); cpuUnload(); showEngine(); };
    q('ocCpuUnload').onclick = function () { cpuUnload(); q('ocBrowserStatus').textContent = 'تم تفريغ النموذج من الذاكرة.'; q('ocBrowserProgress').value = 0; showEngine(); };
    q('ocCpuDelete').onclick = function () {
      cpuDeleteCache().then(function (n) { q('ocBrowserStatus').textContent = 'حُذف ' + n + ' ملف من ذاكرة المتصفح.'; showEngine(); })
        .catch(function (e) { q('ocBrowserStatus').textContent = 'تعذر الحذف: ' + e.message; });
    };
    showEngine();
    q('ocBrowserForce').onclick = function () {
      settings.browserForceLocal = !settings.browserForceLocal;
      saveSettings();
      q('ocBrowserForce').textContent = settings.browserForceLocal ? '✅ تجاوز الجهاز الضعيف مفعّل' : '⚠️ جرّب على أي حال (جهاز ضعيف)';
      q('ocBrowserStatus').textContent = settings.browserForceLocal
        ? 'تم تجاوز تحذير الجهاز الضعيف. إن لم يكن WebGPU متاحاً فسيبقى الوضع السريع هو المخرج الوحيد.'
        : 'تم إلغاء تجاوز الجهاز الضعيف.';
      showEngine();
    };
    q('ocBrowserLoad').onclick = function () {
      var btn = q('ocBrowserLoad'), bar = q('ocBrowserProgress'), st = q('ocBrowserStatus');
      btn.disabled = true; st.textContent = 'جارٍ تحميل النموذج المحلي...';
      ensureBrowserEngine(function (info) {
        bar.value = Math.max(0, Math.min(100, Math.round((Number(info.progress) || 0) * 100)));
        st.textContent = info.text || 'تحميل النموذج…';
      }, detectLanguage(q('ocMsgText') ? q('ocMsgText').value : 'مرحباً')).then(function (r) {
        btn.disabled = false;
        st.textContent = r.ok ? '✅ النموذج المحلي جاهز: ' + r.modelId : '⚠️ ' + (r.error || 'الوضع السريع الآمن');
        showEngine();
        if (r.ok) bootstrap();
      });
    };

    q('ocSave').onclick = async function () {
      readForm();
      var saved = await pendingSecretWrite;
      if (!saved || saved.ok !== true) {
        status('لم يتم حفظ الإعدادات: ' + ((saved && saved.error) || 'تعذر حفظ الخزنة.'), 'err');
        return;
      }
      if (typeof showToast === 'function') showToast('✅ تم حفظ الإعدادات والمفاتيح المشفّرة.', 'ok');
      modal.remove();
      bootstrap();
    };
    q('ocTest').onclick = test;
    q('ocClose').onclick = function () { modal.remove(); };
    q('ocMakeSecret').onclick = function () {
      var s = telegramSecretLink();
      if (!s) { q('ocSecretLink').value = 'أدخل اسم بوت تيليجرام أولاً.'; return; }
      q('ocSecretLink').value = s.url;
      q('ocSecretLink').dataset.code = s.code;
    };
    q('ocCopySecret').onclick = function () {
      var v = q('ocSecretLink').value;
      if (v && navigator.clipboard) navigator.clipboard.writeText(v).catch(function () {});
    };
    q('ocShareLast').onclick = function () {
      var last = state.telegramOutbox[0];
      if (!last) return;
      var link = telegramShareLink(last.text);
      if (link) window.open(link, '_blank', 'noopener');
      else alert('أدخل اسم بوت تيليجرام أولاً.');
    };
    q('ocClearOutbox').onclick = function () { state.telegramOutbox = []; saveState(); renderOutbox(); };
    q('ocOpenAuth').onclick = function () {
      if (window.MDM1Auth) window.MDM1Auth.openPanel();
      else alert('وحدة الحساب غير محمّلة في هذه الصفحة.');
    };
    q('ocSendMsg').onclick = function () {
      var out = q('ocMsgOut');
      var text = q('ocMsgText').value.trim();
      if (!text) {
        out.textContent = '❌ اكتب نص الرسالة أولاً.';
        out.className = 'office-status err';
        return;
      }
      readForm();
      out.textContent = 'جارٍ الإرسال عبر Supabase Relay...';
      out.className = 'office-status';
      relaySend(text, q('ocMsgChannel').value, settings.telegramChatId, q('ocWaTo').value.trim())
        .then(function (r) {
          var parts = [];
          if (r.telegram) parts.push('تيليجرام: ' + (r.telegram.ok ? '✅' : r.telegram.skipped ? '⏭️ ' + (r.telegram.reason || 'مهيّأ مسبقاً') : '❌ HTTP ' + (r.telegram.status || '')));
          if (r.whatsapp) parts.push('واتساب: ' + (r.whatsapp.ok ? '✅' : r.whatsapp.skipped ? '⏭️ ' + (r.whatsapp.reason || 'مهيّأ مسبقاً') : '❌ HTTP ' + (r.whatsapp.status || '')));
          out.textContent = '✅ حُفظ الرسالة في Supabase' + (parts.length ? ' · ' + parts.join(' · ') : '') +
            (r.error ? ' ⚠️ ' + r.error : '');
          out.className = 'office-status ok';
          q('ocMsgText').value = '';
          renderAuthStatus();
        }).catch(function (e) {
          out.textContent = '❌ فشل الإرسال: ' + e.message;
          out.className = 'office-status err';
        });
    };
    q('ocSyncTest').onclick = function () {
      readForm();
      status('جارٍ اختبار المزامنة: رفع ثم سحب…', '');
      syncTest().then(function (r) {
        status(r.message, r.ok ? 'ok' : 'err');
        if (r.ok && r.pulled && r.pulled.applied) showSyncRollback();
        renderQuota();
        renderSyncState();
        renderSyncBanner();
      });
    };
    q('ocSyncPull').onclick = function () {
      readForm();
      status('جارٍ سحب الحالة المشفّرة...', '');
      syncPull().then(function (r) {
        if (!r.configured) return status('المزامنة غير مهيّأة. أدخل URL والسر ثم فعّلها.', 'err');
        status(r.applied ? '✅ تم سحب الحالة واستعادتها (إصدار ' + r.version + ').' : 'لا توجد نسخة بعيدة بعد.', r.applied ? 'ok' : '');
        if (r.applied) showSyncRollback();
        renderQuota();
      }).catch(function (e) { status('فشل السحب: ' + e.message, 'err'); });
    };
    q('ocSyncPush').onclick = function () {
      readForm();
      status('جارٍ رفع الحالة المشفّرة...', '');
      syncPush({ force: true }).then(function (r) {
        if (!r.configured) return status('المزامنة غير مهيّأة. أدخل URL والسر ثم فعّلها.', 'err');
        status(r.conflict ? '⚠️ تعارض: سُحبت النسخة الأحدث؛ احتفظت بنسخة محلية للتراجع.' : '✅ تم رفع الحالة (إصدار ' + r.version + ').', r.conflict ? '' : 'ok');
        if (r.conflict) showSyncRollback();
        renderQuota();
      }).catch(function (e) { status('فشل الرفع: ' + e.message, 'err'); });
    };
    function renderOutbox() {
      q('ocOutbox').innerHTML = state.telegramOutbox.map(function (x) { return '<div><strong>مسودة — لم تُرسل</strong><br>' + esc(String(x.text).slice(0, 160)) + '</div>'; }).join('') || '<div>لا رسائل بعد.</div>';
    }
    renderOutbox();
    renderAuthStatus();
    watchAuth();
    test({ read: false });
    applyConnectionFocus(options);
  }

  /* Lets the quick buttons jump straight to the API fields or the selected
     WhatsApp/Telegram messaging channel instead of dumping users at the top. */
  function applyConnectionFocus(options) {
    var modal = document.getElementById('officeConnModal');
    if (!modal) return;
    var o = typeof options === 'string' ? { focus: options } : (options || {});
    if (o.channel) {
      var channel = modal.querySelector('#ocMsgChannel');
      if (channel) channel.value = o.channel;
    }
    var targetId = o.focus === 'api' ? 'ocZenKey' : o.focus === 'messaging' ? 'ocMsgText' : '';
    if (!targetId) return;
    var target = modal.querySelector('#' + targetId);
    if (!target) return;
    window.setTimeout(function () {
      if (target.scrollIntoView) target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      try { target.focus({ preventScroll: true }); } catch (e) { target.focus(); }
    }, 60);
  }

  /* ── Connect Center: one simple screen instead of a dense form ───────────
     Google account chooser, paste-any-key with auto-detect, and the honest
     state of every other account. Advanced settings stay one click away. */
  function openConnectCenter() {
    if (document.getElementById('officeConnectCenter')) return;
    var modal = document.createElement('div');
    modal.id = 'officeConnectCenter';
    modal.className = 'office-modal';
    /* «Saved» is not «working»: show what the last real chat call proved. */
    function keyState(p) {
      if (!p.field) return '';
      if (!secret(p.field)) return '⚪ غير متصل';
      var h = providerChatHealth[p.id];
      if (h && h.ok === true) return '✅ يعمل';
      if (h && h.ok === false && h.blocked === true) return '❌ تعذر الوصول للمزود';
      if (h && h.ok === false) return '⚠️ فشل نموذج الاختبار؛ بقية النماذج متاحة';
      return '🟡 محفوظ — لم يُختبر';
    }
    var keyRows = KEY_PROVIDERS.map(function (p) {
      return '<div class="office-model-row"><span>' + esc(p.label) + (p.field ? '' : ' <small>(قريباً)</small>') + '</span>' +
        '<span id="ccState-' + p.id + '">' + keyState(p) + '</span>' +
        '<a class="office-btn tiny" target="_blank" rel="noopener noreferrer" href="' + escAttr(p.keyUrl) + '">🔑 احصل على مفتاح</a></div>' +
        '<div class="office-status" id="ccWhy-' + p.id + '" style="display:none"></div>';
    }).join('');
    modal.innerHTML =
      '<div class="office-modal-card">' +
      '<h2>🔌 مركز الربط</h2>' +
      '<p>ثلاث خطوات بسيطة. كل مفاتيحك تُحفظ مشفّرة على جهازك فقط.</p>' +
      '<hr /><h3>1) حساب Google</h3>' +
      '<div id="ccGoogleStatus" class="office-status">جارٍ قراءة الحالة...</div>' +
      '<div class="office-actions"><button class="office-btn primary" id="ccGoogleBtn" type="button">🔵 اختر حساب Google</button></div>' +
      '<hr /><h3>2) مفتاح الذكاء الاصطناعي</h3>' +
      '<p>اضغط «احصل على مفتاح» عند أي مزوّد، انسخ المفتاح، ثم ألصقه هنا. سأتعرّف على نوعه تلقائياً.</p>' +
      '<div class="office-grid2"><div><input id="ccKeyInput" type="password" dir="ltr" autocomplete="off" placeholder="ألصق المفتاح هنا" /></div>' +
      '<div><button class="office-btn primary" id="ccKeySave" type="button">💾 حفظ المفتاح</button></div></div>' +
      '<div id="ccKeyStatus" class="office-status" style="display:none"></div>' +
      '<div id="ccKeyChoice" class="office-actions" style="display:none"></div>' +
      '<div class="office-actions"><button class="office-btn" id="ccTest" type="button">🧪 اختبر المفاتيح المحفوظة</button></div>' +
      keyRows +
      '<hr /><h3>3) مراسلة وحسابات أخرى</h3>' +
      '<div class="office-actions"><button class="office-btn" id="ccTelegram" type="button">✈️ تليجرام</button><button class="office-btn" id="ccWhatsapp" type="button">🟢 واتساب</button></div>' +
      '<div class="office-status">فيسبوك وتيك توك ويوتيوب ولينكدإن وكانفا وغيرها: تطبيق ويب لا يستطيع قراءة حساباتك المفتوحة على موبايلك، والربط الحقيقي يتم بموافقتك على صفحة المنصة نفسها بعد تسجيل تطبيق الربط لدى كل منصة. لسه مش متفعّل، وهنضيفها واحدة واحدة حسب أولويتك.</div>' +
      '<div class="office-actions"><button class="office-btn" id="ccAdvanced" type="button">⚙️ إعدادات متقدمة</button><button class="office-btn" id="ccClose" type="button">إغلاق</button></div>' +
      '</div>';
    document.body.appendChild(modal);
    function q(id) { return modal.querySelector('#' + id); }
    function say(text, cls) {
      var el = q('ccKeyStatus'); el.style.display = ''; el.textContent = text; el.className = 'office-status ' + (cls || '');
    }
    function renderGoogle() {
      var st = window.MDM1Auth && typeof window.MDM1Auth.status === 'function' ? window.MDM1Auth.status() : null;
      var el = q('ccGoogleStatus');
      if (!st || !st.configured) { el.textContent = 'تسجيل الدخول غير مفعّل في هذا النشر.'; q('ccGoogleBtn').disabled = true; return; }
      el.textContent = st.signedIn ? '✅ مرتبط بالحساب: ' + st.email : 'غير مرتبط بعد. اضغط وستظهر لك حساباتك لتختار منها.';
      q('ccGoogleBtn').textContent = st.signedIn ? '🔁 تبديل الحساب' : '🔵 اختر حساب Google';
    }
    function store(field, label, value) {
      var changed = setSecret(field, value);
      providerCache.cloud = null; providerCache.groq = null; providerCache.openrouter = null; providerCache.zen = null; providerCache.openai = null;
      /* A newly saved/replaced key must not inherit a previous provider failure
         cooldown. Force a fresh model list and real chat probe after vault commit. */
      var providerId = field === 'groqKey' ? 'groq' : field === 'openrouterKey' ? 'openrouter' : field === 'zenKey' ? 'zen' : field === 'openaiKey' ? 'openai' : '';
      if (providerId && typeof clearChatHealth === 'function') clearChatHealth(providerId);
      q('ccKeyInput').value = '';
      q('ccKeyChoice').style.display = 'none';
      /* Re-test even an unchanged key: the user may be retrying after a
         temporary provider outage. Persist only when the secret actually changed. */
      if (changed) say('⏳ جارٍ حفظ المفتاح مشفّراً...', '');
      else say('المفتاح محفوظ بالفعل؛ جارٍ تحديث الكتالوج وإعادة اختبار التوليد...', '');
      var write = !changed ? Promise.resolve({ ok: true, unchanged: true }) : (runtimeVault.key
        ? Promise.resolve()
        : (showVaultGate(), waitVaultUnlock())).then(function () { return persistSecrets(); });
      return write.then(function (result) {
        if (!result || result.ok !== true) {
          var message = result && result.error ? result.error : 'تعذر إتمام حفظ الخزنة.';
          say('❌ لم يتم حفظ مفتاح ' + label + ': ' + message, 'err');
          return { ok: false, error: message };
        }
        say('⏳ تم حفظ مفتاح ' + label + '. جارٍ تحديث كتالوج النماذج واختبار التوليد الفعلي...', '');
        showToast('تم حفظ مفتاح ' + label + ' بأمان؛ جارٍ اختبار عمله.', 'ok');
        var listFn = providerId === 'groq' ? listGroqModels : providerId === 'openrouter' ? listOpenRouterModels : providerId === 'openai' ? listOpenAiModels : providerId === 'gemini' ? listGeminiModels : providerId === 'zen' ? listZenModels : null;
        if (!listFn) {
          say('✅ تم حفظ مفتاح ' + label + ' داخل الخزنة المشفّرة.', 'ok');
          return result;
        }
        return listFn(true).then(function (listing) {
          return liveProbe(providerId, listing).then(function (probe) {
            var count = listing && listing.models ? listing.models.length : 0;
            var freeCount = listing && listing.free ? listing.free.length : 0;
            if (probe.ok) say('✅ ' + label + ': تم الحفظ، وتحديث الكتالوج (' + count + ' نموذج، ' + freeCount + ' مجاني)، ونجح اختبار توليد رد فعلي. ' + probe.text, 'ok');
            else say('⚠️ تم حفظ المفتاح، لكن التوليد لم يثبت. الكتالوج: ' + count + ' نموذج. ' + (probe.text || listing.error || 'تعذّر الاختبار.'), 'err');
            return { ok: true, listing: listing, probe: probe };
          });
        });
      }).catch(function (error) {
        var message = String(error && error.message || error || 'خطأ غير معروف');
        say('❌ فشل حفظ مفتاح ' + label + ': ' + message, 'err');
        return { ok: false, error: message };
      });
    }
    q('ccGoogleBtn').onclick = function () {
      if (!window.MDM1Auth) { showToast('وحدة الحساب غير محمّلة.', 'err'); return; }
      Promise.resolve(window.MDM1Auth.signInWithGoogle()).catch(function (e) { showToast('تعذر فتح Google: ' + e.message, 'err'); });
    };
    q('ccKeySave').onclick = function () {
      var v = q('ccKeyInput').value.trim();
      var choice = q('ccKeyChoice'); choice.style.display = 'none'; choice.innerHTML = '';
      if (!v) { say('ألصق المفتاح أولاً.', 'err'); return; }
      var d = detectKeyProvider(v);
      if (d && d.supported) { store(d.field, d.label, v); return; }
      if (d) { say('تعرّفت على مفتاح ' + d.label + '، لكنه غير مدعوم للاستخدام داخل المكتب حالياً. لم أحفظه.', 'err'); return; }
      say('لم أتعرّف على نوع المفتاح. اختر المزوّد الذي نسخته منه:', '');
      choice.style.display = '';
      KEY_PROVIDERS.filter(function (p) { return p.field; }).forEach(function (p) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'office-btn'; b.textContent = p.label;
        b.onclick = function () { store(p.field, p.label, v); };
        choice.appendChild(b);
      });
    };
    function explain(p, r) {
      if (r.ok) return 'رد فعلياً. هذا المفتاح سليم.';
      var t = String(r.text || '');
      if (p.id === 'zen' && /Failed to fetch|المتصفح/i.test(t)) return 'المفتاح قد يكون سليماً، لكن Zen لا يقبل الاتصال من صفحات الويب (قيد من Zen نفسه). استخدم Groq.';
      if (/المفتاح مرفوض|401|403|User not found|invalid/i.test(t)) return 'المزود رفض المفتاح، فهو غير صالح أو محذوف أو من حساب آخر. أنشئ مفتاحاً جديداً بزر «احصل على مفتاح» وألصقه هنا.';
      if (/429|الحد/.test(t)) return 'تجاوزت الحد المجاني مؤقتاً. جرّب لاحقاً.';
      return t.replace(/^[^:]*:\s*/, '').slice(0, 160);
    }
    q('ccTest').onclick = function () {
      var btn = q('ccTest'); btn.disabled = true; btn.textContent = '⏳ جارٍ الاختبار...';
      var jobs = [['zen', listZenModels], ['groq', listGroqModels], ['openrouter', listOpenRouterModels], ['openai', listOpenAiModels], ['gemini', listGeminiModels]].filter(function (j) {
        return secret(j[0] + 'Key');
      });
      if (!jobs.length) { btn.disabled = false; btn.textContent = '🧪 اختبر المفاتيح المحفوظة'; say('لا توجد مفاتيح محفوظة لاختبارها.', 'err'); return; }
      Promise.all(jobs.map(function (j) {
        var p = KEY_PROVIDERS.filter(function (k) { return k.id === j[0]; })[0];
        return Promise.resolve(j[1](true)).then(function (listing) { return liveProbe(j[0], listing); }).then(function (r) {
          q('ccState-' + p.id).textContent = r.ok ? '✅ يعمل' : '❌ لا يعمل';
          var why = q('ccWhy-' + p.id); why.style.display = ''; why.textContent = (r.ok ? '✅ ' : '❌ ') + explain(p, r);
        }).catch(function (e) {
          var why = q('ccWhy-' + p.id); why.style.display = ''; why.textContent = '❌ ' + e.message;
        });
      })).then(function () { btn.disabled = false; btn.textContent = '🧪 اختبر المفاتيح المحفوظة'; });
    };
    q('ccTelegram').onclick = function () { modal.remove(); openMessaging('telegram'); };
    q('ccWhatsapp').onclick = function () { modal.remove(); openMessaging('whatsapp'); };
    q('ccAdvanced').onclick = function () { modal.remove(); openConnectionPanel({ focus: 'api' }); };
    q('ccClose').onclick = function () { modal.remove(); };
    renderGoogle();
  }

  function openMessaging(channel) {
    var st = window.MDM1Auth && typeof window.MDM1Auth.status === 'function' ? window.MDM1Auth.status() : null;
    if (st && !st.messagingReady) {
      showToast('سجّل الدخول بحساب Google أو الإيميل أولاً لتفعيل المراسلة.', 'err');
      if (window.MDM1Auth) window.MDM1Auth.openPanel();
      return;
    }
    openConnectionPanel({ channel: channel || 'telegram', focus: 'messaging' });
  }

  function bindQuickButtons() {
    var api = document.getElementById('quickApiBtn');
    if (api) api.onclick = openConnectCenter;
    var google = document.getElementById('quickGoogleBtn');
    if (google) google.onclick = function () {
      if (!window.MDM1Auth) { showToast('وحدة الحساب غير محمّلة في هذه الصفحة.', 'err'); return; }
      var st = typeof window.MDM1Auth.status === 'function' ? window.MDM1Auth.status() : {};
      if (st.signedIn) { window.MDM1Auth.openPanel(); return; }
      Promise.resolve(window.MDM1Auth.signInWithGoogle()).catch(function (e) {
        showToast('تعذر فتح Google: ' + e.message, 'err');
      });
    };
    var wa = document.getElementById('quickWhatsappBtn');
    if (wa) wa.onclick = function () { openMessaging('whatsapp'); };
    var tg = document.getElementById('quickTelegramBtn');
    if (tg) tg.onclick = function () { openMessaging('telegram'); };
  }

  function injectTopbarButton() {
    var actions = document.querySelector('.topbar-actions');
    if (!actions || document.getElementById('officeConnBtn')) return;
    var btn = document.createElement('button');
    btn.id = 'officeConnBtn';
    btn.className = 'btn btn-secondary';
    btn.textContent = '🔌 الاتصال';
    btn.onclick = openConnectCenter;
    actions.insertBefore(btn, actions.firstChild);
  }

  /* Identity changes unlock messaging/sync; re-check state without asking for
     the office passphrase again. Compliance notices are distinct from the
     generic auth prompt and are logged once per real state change. */
  var authWatchInstalled = false;
  var lastComplianceSig = null;
  function complianceSnapshot() {
    var A = window.MDM1Auth;
    var s = A && typeof A.status === 'function' ? A.status() : {};
    if (s.loading) return { text: '🔐 جارٍ فحص الحساب...', cls: '', sig: 'loading', ready: false, requiresTotp: false, verified: false };
    if (s.error) return { text: '⚠️ تحقق الحساب غير متاح', cls: 'err', sig: 'error', ready: false, requiresTotp: false, verified: false };
    if (!s.signedIn) return { text: '👤 بدون حساب — المكتب مقفل', cls: '', sig: 'signed-out', ready: false, requiresTotp: false, verified: false };
    if (!s.googleReady) return { text: '⛔ فقط حساب Google مسموح داخل المكتب', cls: 'err', sig: 'google-required', ready: false, requiresTotp: false, verified: false };
    if (s.requiresTotp) return { text: '🔐 مطلوب TOTP للإرسال', cls: 'warn', sig: 'totp-required', ready: false, requiresTotp: true, verified: false };
    return {
      text: '✅ هوية Google موثّقة' + (s.verifiedFactors ? ' · TOTP' : ''),
      cls: 'ok',
      sig: 'ready-' + Boolean(s.verifiedFactors) + '-' + Boolean(s.messagingReady),
      ready: Boolean(s.messagingReady),
      requiresTotp: false,
      verified: Boolean(s.verifiedFactors)
    };
  }
  function renderComplianceBadge() {
    var el = document.getElementById('complianceBadge'); if (!el) return;
    var c = complianceSnapshot();
    el.textContent = c.text;
    el.className = 'provider-badge' + (c.cls ? ' ' + c.cls : '');
    el.title = 'حالة الامتثال لحساب جوجل/الإيميل وTOTP؛ لا تؤثر على كلمة مرور المكتب الخاصة.';
    return c;
  }
  function watchAuth() {
    renderComplianceBadge();
    if (authWatchInstalled || !window.MDM1Auth || typeof window.MDM1Auth.onChange !== 'function') return;
    authWatchInstalled = true;
    window.MDM1Auth.onChange(function (s) {
      renderAuthStatus();
      var c = renderComplianceBadge() || complianceSnapshot();
      if (lastComplianceSig !== null && c.sig !== lastComplianceSig && c.sig !== 'loading') {
        logAudit('auth_compliance_change', 'ui', c.text, { sig: c.sig, messagingReady: c.ready, requiresTotp: c.requiresTotp, verifiedFactors: c.verified });
        showToast('🔐 تحديث الامتثال: ' + c.text, c.ready ? 'ok' : 'err');
      }
      lastComplianceSig = c.sig;
      if (s && s.googleReady && secret('syncSecret')) {
        syncPull().catch(function (e) { console.warn('Office secure sync pull after sign-in failed:', e.message); });
      }
    });
  }

  /* ── boot ─────────────────────────────────────────────────────────────── */
  var resolveReady, rejectReady;
  var readyPromise = new Promise(function (resolve, reject) { resolveReady = resolve; rejectReady = reject; });
  function waitGoogleIdentity() {
    return new Promise(function (resolve) {
      var A = window.MDM1Auth;
      /* Offline / no encrypted sync: never block the whole office on Google. */
      if (!syncConfigured() || !secret('syncSecret')) return resolve(false);
      if (!A || typeof A.status !== 'function') return resolve(false);
      if (A.status().googleReady) return resolve(true);
      var settled = false;
      function done(value) { if (settled) return; settled = true; resolve(value); }
      var timer = window.setTimeout(function () { done(false); }, 2500);
      var stop = A.onChange(function (s) {
        if (s && s.googleReady) { window.clearTimeout(timer); if (stop) stop(); done(true); }
      });
    });
  }

  var loopsStarted = false;
  function startBackgroundLoops() {
    if (loopsStarted) return;
    loopsStarted = true;
    window.setTimeout(function () { runDueSchedules().catch(function () { return null; }); }, 4000);
    window.setInterval(function () {
      if (state.emergencyMode) return;
      startTaskRunner();
      runDueSchedules().catch(function () { return null; });
      processDurableQueue().catch(function () { return null; });
    }, 60000);
  }

  /* Read-only cloud worker monitor. Uses only the owner's relay JWT and the
     committed asset-status report (collected server-side every 6 hours).
     The browser must never call api.github.com: unauthenticated calls answer
     HTTP 403 once the shared rate limit is spent. No provider keys, worker
     secret, or encrypted state blob is ever returned to the UI. */
  function cloudMonitor() {
    var tasksPromise = (typeof queueAiList === 'function')
      ? queueAiList()
      : Promise.resolve({ ok: false, error: 'قائمة المهام غير متاحة في هذا الإصدار.' });
    tasksPromise = tasksPromise.catch(function (e) { return { ok: false, error: (e && e.message) || String(e) }; });
    var statePromise = (typeof secureRelay === 'function')
      ? secureRelay('state_get', { since: Number.MAX_SAFE_INTEGER })
      : Promise.resolve({ ok: false });
    statePromise = statePromise.catch(function (e) { return { ok: false, error: (e && e.message) || String(e) }; });
    var runsPromise = Promise.resolve()
      .then(function () {
        var fetcher = (typeof nativeFetch === 'function') ? nativeFetch : window.fetch;
        if (!fetcher) throw new Error('fetch unavailable');
        return fetcher('/data/asset-status.json', { cache: 'no-store' });
      })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('تقرير حالة العامل HTTP ' + r.status)); })
      .then(function (j) {
        var night = j && j.night_shift;
        var nightShift = night && night.summary ? {
          path: String(night.path || 'docs/shift/report.md'),
          updatedAt: String(night.updated_at || ''),
          summary: String(night.summary || '')
        } : null;
        var doctorRuns = Array.isArray(j && j.doctor_runs) ? j.doctor_runs : [];
        var doctorRunsError = String(j && j.doctor_runs_error || '');
        if (j && j.worker_runs_error) return {
          ok: false, error: String(j.worker_runs_error), runs: [], doctorRuns: doctorRuns,
          doctorRunsError: doctorRunsError, nightShift: nightShift
        };
        return {
          ok: true,
          runs: Array.isArray(j && j.worker_runs) ? j.worker_runs : [],
          doctorRuns: doctorRuns,
          doctorRunsError: doctorRunsError,
          nightShift: nightShift
        };
      })
      .catch(function (e) { return { ok: false, error: (e && e.message) || String(e), runs: [], doctorRuns: [], doctorRunsError: '', nightShift: null }; });
    /* The Shift Agent is a separate Cloudflare Cron Worker. Its public health
       endpoint exposes capability booleans only, never lead or email content. */
    var shiftAgentHealthPromise = Promise.resolve()
      .then(function () {
        var fetcher = (typeof nativeFetch === 'function') ? nativeFetch : window.fetch;
        if (!fetcher) throw new Error('fetch unavailable');
        return fetcher('https://shift-agent.dido599999.workers.dev/health', { cache: 'no-store' });
      })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('Shift Agent HTTP ' + r.status)); })
      .then(function (j) {
        if (!j || j.service !== 'shift-agent') throw new Error('استجابة Shift Agent غير متوقعة');
        return j;
      })
      .catch(function (e) { return { ok: false, error: (e && e.message) || String(e) }; });
    var shiftAgentSummaryPromise = Promise.resolve()
      .then(function () {
        var fetcher = (typeof nativeFetch === 'function') ? nativeFetch : window.fetch;
        if (!fetcher) throw new Error('fetch unavailable');
        return fetcher('https://shift-agent.dido599999.workers.dev/public-summary', { cache: 'no-store' });
      })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('Shift Agent summary HTTP ' + r.status)); })
      .then(function (j) {
        if (!j || j.service !== 'shift-agent') throw new Error('ملخص Shift Agent غير متوقع');
        return j;
      })
      .catch(function (e) { return { ok: false, error: (e && e.message) || String(e) }; });
    var shiftAgentPromise = Promise.all([shiftAgentHealthPromise, shiftAgentSummaryPromise])
      .then(function (parts) {
        var h = parts[0] || {}, summary = parts[1] || {};
        return {
          ok: h.ok === true,
          ai: h.ai === true,
          telegram: h.telegram === true,
          telegramNotify: h.telegramNotify === true,
          sitecheckEmail: h.sitecheckEmail === true,
          checkedAt: new Date().toISOString(),
          stats: summary.stats || {},
          lastScout: summary.lastScout || null,
          healthChecks: Array.isArray(summary.health) ? summary.health : [],
          summaryOk: summary.ok === true,
          summaryError: summary.error || ''
        };
      })
      .catch(function (e) {
        return { ok: false, error: (e && e.message) || String(e), checkedAt: new Date().toISOString(), stats: {}, lastScout: null, summaryOk: false };
      });
    return Promise.all([tasksPromise, statePromise, runsPromise, shiftAgentPromise]).then(function (all) {
      var taskReply = all[0] || {}, stateReply = all[1] || {}, runReply = all[2] || {}, shiftAgent = all[3] || {};
      var rows = Array.isArray(taskReply.tasks) ? taskReply.tasks : [];
      var counts = { pending: 0, running: 0, needs_review: 0, done: 0, failed: 0 };
      rows.forEach(function (t) {
        var queueStatus = String(t && t.status || '').toLowerCase();
        var taskStatus = String(t && t.result && t.result.taskStatus || '').toLowerCase();
        if (taskStatus === 'failed' || /fail|error/.test(queueStatus)) counts.failed++;
        else if (/^(done|complete|completed)$/.test(queueStatus)) {
          if (taskStatus === 'needs_review' && String(t && t.result && t.result.text || '').trim()) counts.needs_review++;
          else counts.done++;
        } else if (/^(running|working|claimed|in_progress)$/.test(queueStatus)) counts.running++;
        else counts.pending++;
      });
      var latestWithModel = null;
      rows.some(function (t) { if (t && t.result && (t.result.provider || t.result.model)) { latestWithModel = t; return true; } return false; });
      var providerMap = { zen: 'OpenCode Zen', 'opencode-zen': 'OpenCode Zen', groq: 'Groq', openrouter: 'OpenRouter', local: 'محلي', demo: 'بدون نموذج' };
      var p = latestWithModel && latestWithModel.result ? String(latestWithModel.result.provider || '') : '';
      var providerLabel = latestWithModel
        ? ((providerMap[p] || p || '—') + ' / ' + String((latestWithModel.result && latestWithModel.result.model) || '—'))
        : '';
      var failed = rows.filter(function (t) { return t && /(fail|error)/i.test(String(t.status || '')) || (t && t.result && t.result.error); })[0];
      var workflowRuns = Array.isArray(runReply.runs) ? runReply.runs : [];
      var firstRun = workflowRuns[0] || null;
      var firstScheduledRun = workflowRuns.find(function (run) { return run && run.event === 'schedule'; }) || null;
      function runShape(run) {
        if (!run) return null;
        return {
          id: run.id, event: run.event, status: run.status, conclusion: run.conclusion,
          createdAt: run.created_at, htmlUrl: run.html_url,
          failureReason: run.conclusion === 'failure'
            ? (failed && failed.result && failed.result.error ? String(failed.result.error) : 'فشل تشغيل العامل؛ راجع سجل التشغيل على GitHub.')
            : ''
        };
      }
      var completed = workflowRuns.filter(function (r) { return r && r.status === 'completed'; });
      var lastOkRun = completed.filter(function (r) { return r.conclusion === 'success'; })[0] || null;
      var lastFailRun = completed.filter(function (r) { return r.conclusion === 'failure'; })[0] || null;
      /* A failure older than a day with nothing newer is history, not "current":
         the workflow was retired on 2026-12-06, so its last runs are frozen. */
      var failOlderThan24h = lastFailRun ? (Date.now() - (Date.parse(lastFailRun.created_at) || 0) > 86400000) : false;
      var failSuperseded = lastFailRun && lastOkRun ? (Date.parse(lastOkRun.created_at) || 0) >= (Date.parse(lastFailRun.created_at) || 0) : false;
      var lastRun = runShape(firstRun) || { failureReason: runReply.error || '' };
      var lastScheduledRun = firstScheduledRun ? {
        id: firstScheduledRun.id,
        status: firstScheduledRun.status,
        conclusion: firstScheduledRun.conclusion,
        createdAt: firstScheduledRun.created_at,
        htmlUrl: firstScheduledRun.html_url
      } : null;
      var doctorRuns = Array.isArray(runReply.doctorRuns) ? runReply.doctorRuns : [];
      var latestDoctor = doctorRuns.length ? doctorRuns[0] : null;
      var lastDoctorRun = latestDoctor ? {
        id: latestDoctor.id,
        status: latestDoctor.status,
        conclusion: latestDoctor.conclusion,
        event: latestDoctor.event,
        createdAt: latestDoctor.created_at,
        htmlUrl: latestDoctor.html_url
      } : null;
      return {
        ok: true,
        tasks: rows,
        counts: counts,
        lastRun: lastRun,
        lastOkRun: runShape(lastOkRun),
        lastFailRun: runShape(lastFailRun),
        failStale: Boolean(failOlderThan24h && !failSuperseded),
        nightShift: runReply.nightShift || null,
        shiftAgent: shiftAgent,
        lastScheduledRun: lastScheduledRun,
        lastDoctorRun: lastDoctorRun,
        doctorRunsScanned: doctorRuns.length,
        doctorRunsError: runReply.doctorRunsError || '',
        scheduleRunsScanned: workflowRuns.length,
        lastSyncAt: stateReply.updated_at || null,
        providerLabel: providerLabel,
        errors: {
          tasks: taskReply.error || '',
          state: stateReply.error || '',
          runs: runReply.error || '',
          doctorRuns: runReply.doctorRunsError || ''
        }
      };
    });
  }

  /* A broken cloud sync must be visible, not a vague error in a modal nobody
     opens. One fixed strip at the bottom names the exact blocker and opens the
     settings panel on click; it disappears the moment sync is healthy. */
  function renderSyncBanner() {
    var s = syncStatusInfo();
    var el = document.getElementById('officeSyncBanner');
    var show = s.enabled && (!s.configured || s.warning);
    if (!show) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'officeSyncBanner';
      el.setAttribute('role', 'status');
      el.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9998;background:#7c2d12;color:#fff;padding:9px 14px;font:13px/1.6 system-ui,-apple-system,Segoe UI,Tahoma;direction:rtl;text-align:right;box-shadow:0 -2px 10px rgba(0,0,0,.45);display:flex;gap:10px;align-items:center;justify-content:space-between;';
      document.body.appendChild(el);
    }
    el.innerHTML = '';
    var text = document.createElement('span');
    text.textContent = syncStatusLine();
    el.appendChild(text);
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'افتح الإعدادات';
    btn.style.cssText = 'background:#fff;color:#7c2d12;border:0;border-radius:6px;padding:4px 10px;font:inherit;cursor:pointer;white-space:nowrap;';
    btn.onclick = function () { if (typeof openConnectCenter === 'function') openConnectCenter(); };
    el.appendChild(btn);
  }

  function boot() {
    /* Register first: every later step (vault restore, Google sign-in, the
       first sync result) changes the banner's reason, and a throw in any
       setup call below must not leave the strip frozen on its first,
       pre-unlock text. Found live on pwa200: the banner kept saying
       "vault locked" while sync was configured and working. */
    window.addEventListener('mdm1-vault-change', renderSyncBanner);
    window.addEventListener('mdm1-sync-status', renderSyncBanner);
    injectStyles();
    watchAuth();
    buildLockScreen();
    autoUnlockForGoogle();
    try { renderSyncBanner(); } catch (e) { console.warn('Sync banner initial render failed:', e); }
    /* Keys follow the Google account: restore missing ones, back up local ones. */
    (function () {
      var A = window.MDM1Auth, done = false;
      function sync() {
        if (done || !googleReadyNow()) return;
        done = true;
        accountKeysPull().then(function () { return accountKeysPush(); });
      }
      if (A && typeof A.onChange === 'function') A.onChange(sync);
      if (A && A.ready && typeof A.ready.then === 'function') A.ready.then(sync);
      sync();
    })();
    /* Bind this before the vault gate: even while locked, the revenue button
       must open its status panel and explain what is needed, not look dead. */
    revenueInit();
    loadCompanyData()
      .then(waitUnlock)
      /* The connector catalogue is optional metadata. A missing/offline JSON
         file must not prevent the local office and its buttons from starting. */
      .then(function () {
        return loadConnectorsCatalog().catch(function (error) {
          console.warn('Office connector catalogue unavailable; continuing in local mode:', error);
          showToast('⚠️ تعذر تحميل قائمة الموصلات؛ سيعمل المكتب المحلي ويمكن إعادة المحاولة من قسم التكاملات.', 'err');
          return null;
        });
      })
      /* A failed remembered-key restore must fall back to the normal unlock
         screen; never clear or overwrite the encrypted vault on this path. */
      .then(function () {
        return restoreRememberedVault().catch(function (error) {
          console.warn('Remembered vault restore failed; manual unlock is available:', error);
          showToast('🔐 تعذر فتح الخزنة المحفوظة تلقائياً. افتحها بكلمة المرور المعتادة.', 'err');
          return false;
        });
      })
      .then(function () { buildVaultGate(); return waitVaultUnlock(); })
      .then(waitGoogleIdentity)
      .then(function () {
        return syncPull().catch(function (e) { console.warn('Office secure sync pull failed:', e.message); return { configured: false }; });
      })
      .then(function () {
        /* Vault restored/unlocked and Google identity settled by now: paint
           the banner once more from the settled state, whatever dispatched
           (or did not dispatch) along the way. */
        try { renderSyncBanner(); } catch (e) {}
        /* Local memory is device-only: restore it AFTER secure sync so a cloud
           pull can never overwrite it, then mirror the merged list back. */
        if (typeof memoryRestore === 'function') {
          memoryRestore().then(function (added) { if (added) { saveState(); memoryMirror(); } }).catch(function () {});
        }
        if (typeof quarantineUnapprovedAssistantTasks === 'function') quarantineUnapprovedAssistantTasks();
        injectTopbarButton();
        bindQuickButtons();
        autopilotInit();
        updateQuotaBadge();
        startBackgroundLoops();
        resolveReady();
      }).catch(function (error) {
        var message = String(error && error.message || error || 'سبب غير معروف');
        console.error('MDM1 Office initialization failed:', error);
        var badge = document.getElementById('providerBadge');
        if (badge) { badge.textContent = '⚠️ تعذر إكمال التشغيل'; badge.className = 'provider-badge warn'; badge.title = message; }
        var panel = document.createElement('section');
        panel.id = 'officeStartupFailure';
        panel.setAttribute('role', 'alert');
        panel.style.cssText = 'position:fixed;z-index:100000;inset:12px 12px auto 12px;max-height:55vh;overflow:auto;padding:16px;border:1px solid #d69e36;border-radius:12px;background:#17130b;color:#fff;box-shadow:0 8px 32px #000a;direction:rtl;font:14px/1.8 sans-serif';
        panel.textContent = 'تعذر إكمال تهيئة المكتب. لم يتم تجاوز قفل الخزنة أو حذف أي بيانات. السبب: ' + message;
        var retry = document.createElement('button');
        retry.type = 'button'; retry.textContent = 'إعادة المحاولة';
        retry.style.cssText = 'display:block;margin-top:10px;padding:9px 16px;border-radius:8px;border:0;background:#c9a84c;color:#17130b;font-weight:700';
        retry.onclick = function () { location.reload(); };
        panel.appendChild(retry);
        document.body.appendChild(panel);
        rejectReady(error instanceof Error ? error : new Error(message));
      });
  }

  // Expose a few helpers for debugging / the console.
  window.MDM1Office = {
    ready: readyPromise,
    get state() { return state; },
    get data() { return DATA; },
    settings: settings,
    saveSettings: saveSettings,
    aiGenerate: aiGenerate,
    showToast: showToast,
    openConnectionPanel: openConnectionPanel,
    openConnectCenter: openConnectCenter,
    detectKeyProvider: detectKeyProvider,
    connectionStatusLabel: providerConnectionLabel,
    connectionDiagnostics: { verifyOpenRouterKey: verifyOpenRouterKey },
    openMessaging: openMessaging,
    createSnapshot: createSnapshot,
    restoreSnapshot: restoreSnapshot,
    downloadSnapshot: downloadSnapshot,
    importSnapshot: importSnapshot,
    /* Real UTF-8 BOM CSV export + storage quota estimate. */
    downloadCsv: downloadCsv,
    toCsv: toCsv,
    storageEstimate: storageEstimate,
    healthCheck: healthCheck,
    cloudMonitor: cloudMonitor,
    queueAiAdd: queueAiAdd,
    queueAiList: queueAiList,
    runSelfTests: runSelfTests,
    /* Local Arabic memory — stored in this browser only, with explicit forget. */
    localMemory: {
      /* Opt-in: no model/sync inclusion unless enabled. */
      enabled: function () { return Boolean(state.localMemory); },
      setEnabled: function (on) { state.localMemory = Boolean(on); saveState(); return state.localMemory; },
      list: function () { return activeLocalMemories().map(function (m) { return clone(m); }); },
      add: addLocalMemory,
      forget: forgetLocalMemory,
      clear: clearLocalMemories,
      restore: memoryRestore,
      mirror: memoryMirror,
      storageEstimate: storageEstimate
    },
    sanitizeContext: sanitizeContextText,
    redactSecrets: redactSecrets,
    outboundTaskText: outboundTaskText,
    redTeamDrill: redTeamDrill,
    /* Short-lived local undo and signed SOP packs */
    approvalUndo: {
      list: function () { return (state.approvalUndo || []).map(function (u) { return clone(u); }); },
      activeFor: activeUndoFor,
      run: undoApprovalLocal
    },
    sop: {
      templates: sopTemplates,
      buildPack: buildSopPack,
      verifyPack: verifySopPack
    },
    listBrowserModels: listLocalModels,
    ensureBrowserEngine: ensureBrowserEngine,
    vaultStatus: vaultStatus,
    createVault: encryptSecrets,
    unlockVault: unlockVault,
    lockVault: lockVault,
    disconnectProvider: disconnectProvider,
    disconnectAll: function () { return disconnectProvider('all'); },
    setVaultRemember: setVaultRemember,
    rememberVaultKey: rememberVaultKey,
    forgetVaultKey: forgetVaultKey,
    restoreRememberedVault: restoreRememberedVault,
    waitVaultUnlock: waitVaultUnlock,
    showVaultGate: showVaultGate,
    get modelCatalog() { return { local: providerCache.local && providerCache.local.models, zen: providerCache.zen && providerCache.zen.models, groq: providerCache.groq && providerCache.groq.models, openrouter: providerCache.openrouter && providerCache.openrouter.models }; },
    autopilot: { start: apStart, stop: apStop, cycle: apCycle, status: apState, openPanel: openAutopilot, startHere: openStartHere, readPages: urlsContextFor },
    revenue: {
      run: runRevenueMachine,
      status: function () { return clone(revenueState()); },
      facts: revenueFacts,
      buildExperiment: buildRevenueExperiment,
      openPanel: openRevenuePanel
    },
    telegramSecretLink: telegramSecretLink,
    telegramShareLink: telegramShareLink,
    relaySend: relaySend,
    syncStatus: syncStatusInfo,
    syncTest: syncTest,
    renderSyncBanner: renderSyncBanner,
    authStatusLine: authStatusLine,
    assistant: {
      start: createAssistantSession,
      confirm: confirmAssistant,
      cancel: cancelAssistant,
      execute: executeAssistant,
      current: function () { return assistantSession ? clone(assistantSession) : null; }
    },
    syncPull: syncPull,
    syncPush: syncPush,
    syncStats: function () { return JSON.parse(JSON.stringify(syncStats)); },
    restoreSyncBackup: restoreSyncBackup,
    queueAdd: queueAdd,
    queueList: queueList,
    queueComplete: queueComplete,
    processDurableQueue: processDurableQueue,
    /* Deterministic diagnostics: no network and no model calls. */
    queueDiagnostics: {
      summarize: summarizeAiQueueRows,
      apply: applyAiQueueRows,
      recoverPending: recoverCloudPendingTasks
    },
    syncDiagnostics: {
      mergeCloudTasks: mergeCloudTaskSnapshots
    },
    tasks: {
      find: findTask,
      route: classifyTaskRoute,
      runLocal: function (id) { var task = findTask(id); return task ? executeTaskLocally(task) : Promise.resolve(null); }
    },
    connectors: {
      catalog: getConnectorsCatalog,
      load: loadConnectorsCatalog,
      taskDefs: listConnectorTaskDefs,
      grant: getAgentConnectorGrant,
      agents: function () { return Object.keys((getConnectorsCatalog() || {}).agentGrants || {}); }
    },
    runDueSchedules: runDueSchedules,
    completeTask: completeTask,
    quotaRelease: quotaRelease,
    quotaSummary: quotaSummary,
    getUsage: getUsage,
    markRateLimit: markRateLimit,
    /* model lab / governance / security helpers */
    listCloudModels: listCloudModels,
    listGroqModels: listGroqModels,
    listOpenRouterModels: listOpenRouterModels,
    listOpenAiModels: listOpenAiModels,
    listGeminiModels: listGeminiModels,
    runBenchmark: runBenchmark,
    runTraining: runTraining,
    benchmarkScore: benchmarkScore,
    benchmarkReport: benchmarkReport,
    assignQualifiedModels: assignQualifiedModels,
    qualityGate: qualityGate,
    qualityReports: function () { return state.qualityReports; },
    securityScan: securityScan,
    encryptSecrets: encryptSecrets,
    unlockVault: unlockVault,
    vaultStatus: vaultStatus,
    autoDeveloperUpdate: autoDeveloperUpdate,
    reset: function () { localStorage.removeItem(LS_STATE); localStorage.removeItem(LS_VAULT); location.reload(); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
