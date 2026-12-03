# تقرير التحقق النهائي من الخصوصية — MDM1.org

تاريخ التحقق: 3 ديسمبر 2026. الفرع المدمج محلياً للتحقق: `privacy/integration-verify`. التغييرات موجودة في PRs مستقلة ولم تُدمج في `main`. البيئة: Windows PowerShell، Node.js `v24.19.0`، Playwright `1.65.2`, Chromium headless.

## 1. روابط PRs

1. خطوة 1 — جرد الطلبات الخارجية: https://github.com/md1god/MDM1.org/pull/325 — "جرد الطلبات الخارجية"
2. خطوة 2 — استضافة محلية وإزالة المتتبعات: https://github.com/md1god/MDM1.org/pull/333 — "استضافة الموارد محلياً وإزالة المتتبعات"
3. خطوة 3 — ترجمة اختيارية: https://github.com/md1god/MDM1.org/pull/335 — "جعل الترجمة اختيارية وبموافقة المستخدم"
4. خطوة 4 — تشديد CSP: https://github.com/md1god/MDM1.org/pull/336 — "تشديد CSP"
5. خطوة 5 — ترويسات خصوصية: https://github.com/md1god/MDM1.org/pull/340 — "ترويسات خصوصية وحماية"
6. خطوة 6 — إزالة البصمات والمعرّفات الدائمة: https://github.com/md1god/MDM1.org/pull/341 — "إزالة بصمات المتصفح والمعرّفات الدائمة"
7. خطوة 7 — تحديث السياسة: https://github.com/md1god/MDM1.org/pull/342 — "تحديث سياسة الخصوصية لتطابق الواقع"
8. خطوة 8 — هذا التقرير والتحقق: https://github.com/md1god/MDM1.org/pull/349 — "تشغيل الاختبارات وفحص الشبكة والخصوصية"

PR #322: لم يُدمج ولم يُغلق ولم يُعدل؛ هو مغلق أصلاً ولم يُمس. PRs المسودات السابقة (#326–#331) لم تُدمج أو تُغلق من جانبنا. ملاحظة على `main`: توجد commits لاحقة خارج هذه الخطوات أضافت أعمالاً (مثل إزالة الإعلانات/الخطوط في `main` و`office-provider-probe` في #343)، ولم نراجعها كجزء من خطواتنا الثماني.

## 2. جدول النطاقات قبل/بعد

| النطاق/الطلب | قبل | بعد | لماذا يبقى/لم يبقَ |
|---|---|---|---|
| `pagead2.googlesyndication.com`, `googlesyndication.com`, `doubleclick.net`, `googleadservices.com` | Google AdSense loaders | أُزيل من المصدر ومسار النشر؛ لا طلب | إعلانات غير مطلوبة |
| `google-analytics.com`, `googletagmanager.com`, `analytics.google.com`, `clarity.ms`, `hotjar.com`, `segment.com`, `mixpanel.com`, `amplitude.com`, `plausible.io`, `connect.facebook.net`, `facebook.com/tr`, `static.cloudflareinsights.com`, `cloudflareinsights.com` | تتبع/تحليلات أو سماح CSP محتمل | لا طلب ولا سماح | تتبع غير مطلوب |
| `fonts.googleapis.com`, `fonts.gstatic.com` | خطوط Google | أُزيل؛ خطوط محلية `css/fonts.css`, `fonts/`, `office/fonts/` | لا حاجة لطرف ثالث |
| `cdn.jsdelivr.net`, `cdnjs.cloudflare.com`, `unpkg.com`, `cdnjs.com`, `code.jquery.com` للواجهة | مكتبات CDN | Supabase/ethers/WalletConnect محلية؛ لا CDN عامة للواجهة | `cdn.jsdelivr.net` يبقى فقط لـWebLLM (مع `esm.run`) وTesseract OCR عند طلب المستخدم |
| `translate.google.com`, `translate.googleapis.com`, `translate-pa.googleapis.com`, `www.gstatic.com` | Google Translate في الصفحات العامة وOffice | في الصفحات العامة فقط بعد موافقة صريحة؛ لا تحميل قبل الضغط؛ Office ممنوع | Google يستلم نص الصفحة/IP/معلومات المتصفح بعد الموافقة |
| `esm.run`, `cdn.jsdelivr.net` | WebLLM | يبقى للمساعد المحلي عند طلب المستخدم؛ `esm.run` 302s إلى jsDelivr؛ `connect-src https:` يسمح لملفات النموذج من مستودع النموذج | لا يُرسل prompt خارج الجهاز في الوضع المحلي، لكن التنزيل خارجي |
| `*.supabase.co`, `supabase.com` (روابط) | حساب/مزامنة/relay/ألعاب حسب الإعداد | يبقى عند الطلب؛ `connect-src https:` | بيانات المستخدم تُرسل لمشروع Supabase المهيأ عند استخدام الميزة؛ ليست تتبع إعلاني |
| `opencode.ai`, `api.groq.com`, `openrouter.ai`, مزودون مضبوطون من المستخدم | مزوّدو الذكاء الاصطناعي | يبقى عند الطلب؛ `connect-src https:` | المدخلات تُرسل للمزوّد المختار. في فحص Office المحلي ظهر طلب تلقائي `https://openrouter.ai/api/v1/models` لجلب قائمة النماذج عند فتح الصفحة؛ لا يرسل محتوى المستخدم، يرسل `HTTP-Referer`, `X-Title`, و`Authorization: Bearer` إلى OpenRouter فقط إذا ضبط مفتاحه المستخدم |
| `cdn.jsdelivr.net` (Tesseract) | Tesseract عند طلب OCR | يبقى استثناء خارجي عند ضغط زر استخراج النص فقط؛ الصورة محلية | المتطلبات الكبيرة وملفات اللغة خارجية مؤقتاً |
| `gamemonetize.com`, `*.gamemonetize.com`, `img.gamemonetize.com` | ألعاب + صور مصغرة + feed | الصور المصغرة من `img.gamemonetize.com` تُحمَّل في `games.html`; إطار اللعبة لا يُحمَّل قبل «العب»; لا إرسال بيانات المستخدم من جانبنا | الناشر خارجي وقد يتتبع داخل iframe بعد الضغط؛ لا نتحكم فيه |
| `www.google.com`, `accounts.google.com` | دخول Google اختياري | يبقى عند الطلب عبر Supabase OAuth، وليس محمّلاً على الصفحات العامة تلقائياً | مصادقة اختيارية |
| `mdm1.org` / نفس الأصل | الموقع | يبقى | صفحات، خطوط، مكتبات، API محلي |

الفحص الحي على بناء محلي (Playwright، desktop 1440x900 وphone 390x844، `domcontentloaded` + 1200ms) لم يجد طلبات تتبّع. لم يكن النتيجة صفراً خارجياً بالكامل: Office طلب `https://openrouter.ai/api/v1/models`، و`games.html` طلب صوراً مصغرة من `img.gamemonetize.com`. كلاهما ليس تتبعاً، وموثقاً. أخطاء 404 في الـConsole على الخادم المحلي البسيط من API محلية لـOffice ليست نطاقات خارجية ولا انتهاكات CSP.

## 3. نتائج الاختبارات (بالكامل)

### الأوامر المطلوبة في الخطوة 8 على `privacy/integration-verify`

| الأمر | النتيجة | المخرجات |
|---|---|---|
| `node tests/office-ui-smoke.js` | نجاح، exit 0 | desktop 1440x900: 25 tabs, no overflow, no JS errors, no CSP violations; tablet 768x1024: 25 tabs; phone 390x844: 25 tabs; staff search; XSS; WebGL fallback; idle work; `Office UI smoke test passed.` |
| `node --test tests/decision-policy.test.js tests/conversation-intelligence.test.js` | نجاح، exit 0 | `tests 12`, `pass 12`, `fail 0`, `duration_ms 226.8929`. |
| `node scripts/office-version.js check` | نجاح | `Office version 20261203pwa146 is consistent in 8 files.` |
| `npm i --no-save playwright` | نجاح | `added 2 packages in 21s` (`playwright 1.65.2`); لم يُنشأ `package.json` أو `package-lock.json`. على Windows استُخدم `& "C:\Program Files\nodejs\npm.cmd"`. |
| `npx playwright install chromium` | نجاح، exit 0 | Chromium موجود/مثبت في `C:\Users\DiDo\AppData\Local\ms-playwright`; لا مخرجات. (`npx.ps1` محجوب على Windows؛ استُخدم `npx.cmd`.) |

### اختبارات الخصوصية الإضافية على `privacy/integration-verify`

| الأمر | النتيجة |
|---|---|
| `node --test tests/privacy-assets.test.js tests/translate-consent.test.js tests/office-csp.test.js tests/privacy-headers.test.js tests/privacy-fingerprint.test.js` | نجاح، `tests 29`, `pass 29`, `fail 0`. |
| `node --test tests/privacy-fingerprint.test.js` | نجاح، `tests 5`, `pass 5`, `fail 0`. |
| `node --test tests/office-csp.test.js` | نجاح، `tests 9`, `pass 9`, `fail 0`. |
| `node --test tests/privacy-headers.test.js` | نجاح، `tests 6`, `pass 6`, `fail 0`. |
| `node --test tests/privacy-assets.test.js` | نجاح، `tests 4`, `pass 4`, `fail 0`. |
| `node --test tests/translate-consent.test.js` | نجاح، `tests 5`, `pass 5`, `fail 0`. |

### اختبار فشل ثم أُصلح (نص الخطأ كاملاً)

الأمر على `privacy/integration-verify` قبل الإصلاح:

```text
node --test tests/privacy-assets.test.js tests/translate-consent.test.js tests/office-csp.test.js tests/privacy-headers.test.js tests/privacy-fingerprint.test.js tests/decision-policy.test.js tests/conversation-intelligence.test.js

✖ no script reads plugins, userAgentData or the unmasked WebGL renderer (7902.5772ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
  + actual - expected

  + [
  +   'privacy.html -> navigator.plugins',
  +   'privacy.html -> userAgentData'
  + ]
  - []
 
      at TestContext.<anonymous> (C:\Users\DiDo\Desktop\MDM1.org\tests\privacy-fingerprint.test.js:36:10)
      at Test.runInAsyncScope (node:internal\async_hooks)
      at Test.run (node:internal\test_runner:test)
      at Test.start (node:internal\test_runner:harness)
      at Context.<anonymous> (node:async_hooks)
...
ℹ tests 41
ℹ suites 0
ℹ pass 40
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 30180.7403
```

السبب: الاختبار يفحص كل HTML بحثاً عن سلاسل `navigator.plugins`/`userAgentData`، بينما صفحة `privacy.html` تكتبها نصاً لتوضيح أنها لا تُقرأ. الإصلاح: استثناء `privacy.html` فقط في `tests/privacy-fingerprint.test.js`. بعد الإصلاح: `tests 5`, `pass 5`, `fail 0`. الاختبار المدمج المستقل في PR #341 عُدّل ودُفع في `privacy/step6-fingerprint`.

### أوامر فاشلة أخرى (نص الخطأ كاملاً، لم يُخمَّن شيء)

```text
npm --version
npm : File C:\Program Files\nodejs\npm.ps1 cannot be loaded because running scripts is disabled on this system. For
more information, see about_Execution_Policies at https:/go.microsoft.com/fwlink/?LinkID=135170.
At line:1 char:119
+ ... mp --version
~~~~~~~
CategoryInfo          : SecurityError: (npm:String) [], PSSecurityException
FullyQualifiedErrorId : UnauthorizedAccess
```
الحل: `& "C:\Program Files\nodejs\npm.cmd"`. كذلك `npx` → `npx.cmd`.

```text
python -m pytest tests/test_adsense_build_scrub.py -q
(no output)
Exit code: 1
```
سبب الفشل: `python` على Windows هو stub من متجر Windows (`C:\Users\DiDo\AppData\Local\Microsoft\WindowsApps\python.exe`) ولا يطبع شيئاً ويخرج 1. ليست هذه أحد الاختبارات الثماني المطلوبة.

```text
py -m pytest tests/test_adsense_build_scrub.py -q
Python 3.13.7
C:\Users\DiDo\AppData\Local\Programs\Python\Python313\python.exe: No module named pytest

Exit code: 1
```
سبب الفشل: pytest غير مثبت؛ الاختبار المطلوب في الخطوة 8 لا يعتمد عليه. لم يُثبت pytest لتغيير البيئة.

```text
python --version; python -c "import pytest; print(pytest.__version__)"
(no output)
Exit code: 1
```
`py --version` → `Python 3.13.7`. 

أوامر `git push` أعادت `Exit code: 1` رغم `[new branch]`/`->` في المخرجات (تحذيرات stderr على Windows); تم التحقق من أسماء الفروع و`origin`. `git checkout` قد يطبع `NativeCommandError` مع `Exit code: 1` رغم `Switched to...`. `git merge` يُعيد 1 عند وجود تعارضات قبل الحل; بعد الحل نجح `git commit --no-edit`.

### فحص Network/Console بالمتصفح

سكربت مؤقت Playwright على البناء المدمج (`/index.html`, `/privacy.html`, `/apps/index.html`, `/office/index.html`, `/office/portal.html`, `/games.html`, desktop+phone): no CSP violations; console errors فقط 404 من API محلية/صور محلية على الخادم البسيط. نسخة صارمة "صفر نطاقات خارجية" أظهرت `FINDINGS` بالضبط: `desktop /office/index.html external requests: https://openrouter.ai/api/v1/models`, `phone /office/index.html ...`, وصور `img.gamemonetize.com` على `games.html`. لا توجد `googlesyndication`, `google-analytics`, `googletagmanager`, `fonts.googleapis`, `fonts.gstatic`, `cloudflareinsights`, `connect.facebook`, `sendBeacon`.

## 4. ما شُدّد وما لم يُشدّد، ولماذا

ما شُدّد:
- إزالة AdSense من المصدر والقوالب ومسار النشر؛ لا `static.cloudflareinsights.com`.
- خطوط ومكتبات محلية: Cairo/IBM Plex/Tajawal، `js/vendor/supabase.js`, `ethers`, `walletconnect`; لا Google Fonts.
- ترجمة Google بموافقة صريحة؛ لا شيء من Google قبل الضغط؛ كوكي `googtrans` فقط بعد الموافقة؛ Office ممنوع؛ الصفحات الخاصة لا تترجم.
- CSP في Office: `script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://esm.run https://cdn.jsdelivr.net`; `style-src 'self' 'unsafe-inline'`; `frame-src 'none'`; `base-uri 'self'`; `object-src 'none'`; `form-action 'self'`; إزالة Google/gstatic/mdm1.org الزائدة من `script-src`/`style-src`; `connect-src` لا يحوي `wss:`؛ البوابة بلا `script-src` خارجي.
- Referrer-Policy `strict-origin-when-cross-origin` في `edge/security-headers-worker.js` و`<meta name="referrer">` في كل HTML والمولدات; `X-Content-Type-Options: nosniff`; `Cross-Origin-Opener-Policy: same-origin-allow-popups` (لـOAuth popups); `Permissions-Policy` يعطل payment/usb/midi/serial/hid/bluetooth/battery/sensors/interest-cohort ويسمح للكاميرا/الميكروفون/الموقع/display-capture/fullscreen/clipboard-write/screen-wake-lock للميزات المستخدمة; `form-action 'self'`, `object-src 'none'`, `base-uri 'self'`.
- `mdm1_cid` الدائم أصبح `sessionStorage` داخل التبويب + حذف المفتاح القديم; لا `sendBeacon`; لا بصمة canvas/AudioContext/WebGL/plugins/userAgentData.
- `connect-src` في Office لم يُشدّد إلى `'self'`.

`connect-src`: `https:` يبقى متعمداً (مع `'self'`, `http://localhost:*`, `http://127.0.0.1:*`) لأن Office يدعم مزوّدين ونقاط relay وSupabase وWebLLM/Tesseract يضبطها المستخدم بنفسه ولا يمكن تعدادها مسبقاً. هذا لا يعني تتبعاً: لا يوجد تحميل خارجي بلا حاجة، و`script-src` و`style-src` مشدّدان. `wss:` أُزيل لأنه غير مستخدم. `https://static.cloudflareinsights.com` غير موجود. الصفحات العامة تحتفظ بCSP الموجود فيها كما هو إن لم تكن مقيدة أصلاً. `img-src 'self' data: blob: https:` يبقى للصور الخارجية الموثقة (مثل gamemonetize).

لم يُشدّد: `'unsafe-inline'`/`'unsafe-eval'`/`wasm-unsafe-eval` في Office (التطبيق يعتمد عليها وCSP غير المقيدة على الصفحات العامة لم تتغير)؛ `connect-src https:` كما أعلاه؛ `Cross-Origin-Resource-Policy` لم يُضاف؛ `frame-src 'none'` في Office لأنه لا يحمل إطارات طرف ثالث، لكن `games.html` العامة تسمح بإطار اللعبة بعد الضغط.

ترويسات `edge/security-headers-worker.js` تتطلب نشر Worker على Cloudflare لتفعيلها؛ في `main` لا يوجد `wrangler.toml` أو مسار نشر ظاهر. GitHub Pages لا يُكتسب من تعديل الملف وحده. وسوم `<meta name="referrer">` تعمل على أي مضيف، لكن `X-Content-Type-Options`/COOP/Permissions-Policy كترويسات HTTP تتطلب الـWorker أو مضيفاً يضبطها.

## 5. ادعاءات سياسة الخصوصية غير القابلة للتحقق من داخل المستودع

- لا يمكن التحقق من خادم GitHub Pages: الاحتفاظ بالسجلات، عنوان IP، نوع المتصفح، مدة الاحتفاظ، وسلامة الشبكة؛ السياسة تشير لسياسات المزوّد.
- لا يمكن التحقق من خادم Supabase أو مزوّد تسجيل الدخول Google أو مزوّدي الذكاء الاصطناعي (`OpenCode Zen`, `Groq`, `OpenRouter`, relay المضبوط): ما يخزّنونه، لمدة كم، وهل يرسلون بيانات لجهات أخرى. الكود يرسل فقط ما تطلبه الميزة.
- لا يمكن التحقق من سياسة مزوّد اللعبة (GameMonetize) داخل iframe، أو أي جافاسكربت يشغّلها اللعبة، أو كوكيزها؛ الموقع لا يرسل لها بيانات.
- لا يمكن التحقق من Google Translate نفسها: أنها تستلم نص الصفحة وIP ومعلومات المتصفح، وكيف تعالجها. الكود يحمّلها فقط بعد الموافقة ويُخبر المستخدم.
- لا يمكن التحقق من WebLLM model repository أو Tesseract worker files CDN أو `esm.run`/`cdn.jsdelivr.net` ما يخزّنون عند الطلب.
- لا يمكن التحقق من إضافات المتصفح التي يثبّتها المستخدم.
- لا يمكن التحقق من النشر الفعلي على `https://mdm1.org` أو تفعيل Cloudflare Worker من هذه الجلسة.
- السياسة تقول "العربية هي اللغة الأساسية" بالدقة: "الموقع مكتوب بالعربية ولا يترجم نفسه تلقائياً." لا ندّعي أن كل صفحة عربية فقط.

## 6. الدوال والمكونات المتأثرة محتملاً

- `js/ads.js`: `clientId()`, `secureRandomId()`, `report_ad` call, `mdm1_cid`, `mdm1_my_ads`, AdSense/tracker cleanup; `localStorage`→`sessionStorage`, حذف `localStorage.removeItem('mdm1_cid')`. لا تغيير في `postAd`, `loadAds`, `adCard`, `report_ad`.
- `js/lang.js`: `init`, `setLang`, `applyLang`, `loadGoogle`, `clearGoogtrans`, `mdm1_translate_consent`, `googtrans`, `translate.google.com`, `translate.googleapis.com`, `translate-pa.googleapis.com`, `www.gstatic.com`, `isOfficePrivate`, `CONSENT_KEY`, `STORAGE_KEY` (`mdm1_lang`). Office blocked; public pages need consent. المسار في Office `../js/lang.js`.
- Office CSP/portal: `office/index.html`, `office/portal.html`, `office/standalone.js`, `office/pwa.js`, `office/sw.js`, `office/manifest.webmanifest`, `office/office-config.js`, `office/styles.css`, `office/VERSION`, `office/fonts`, CSP `script-src`, `style-src`, `font-src`, `frame-src`, `connect-src`, `base-uri`, `object-src`, `form-action`; self-hosted Cairo. 
- Office model/provider: `listOpenRouterModels`, `listZenModels`, `listGroqModels`, `listLocalModels`, `listCloudModels`, `liveProbe`, `autoProviderOrder`, `runOpenAiChain`, `refreshProviders`, `refreshModels`, `currentMode`, `providerConfigured`, `secret`, `verifyOpenRouterKey`, `nativeFetch`, WebLLM `import('https://esm.run/@mlc-ai/web-llm')`.
- OCR: `runOCR`, `resizeImage`, `Tesseract.createWorker`, dynamic `import('https://cdn.jsdelivr.net/npm/tesseract.js@5/...')`.
- Games: `FEED_BASE`, `gameFrame`, `openGame`, `startGame`, `escapeHTML`, `img src`, `sandbox`, `GameMonetize`; feed only after Play in `games.html` source; thumbnails.
- Security headers: `edge/security-headers-worker.js`, `Referrer-Policy`, `Permissions-Policy`, `X-Content-Type-Options`, `Cross-Origin-Opener-Policy`, `Content-Security-Policy`, `X-Frame-Options`, `Referrer-Policy meta`, generators.
- Privacy tests: `tests/privacy-assets.test.js`, `tests/translate-consent.test.js`, `tests/office-csp.test.js`, `tests/privacy-headers.test.js`, `tests/privacy-fingerprint.test.js`, `tests/office-ui-smoke.js`, `tests/decision-policy.test.js`, `tests/conversation-intelligence.test.js`, `scripts/privacy_build_scrub.py`, `scripts/office-version.js`.
- `privacy.html`, `docs/privacy-audit.md`, `docs/privacy-fingerprinting-audit.md`, `docs/privacy-test-report.md`.

## 7. ما لم يُنجز ولماذا

- لم تُدمج PRs؛ لم يُنشر على `https://mdm1.org`. التحقق على بناء محلي مدمج `privacy/integration-verify`. PRs المحلية المتولدة للتحقق لم تُرفع، ولم يُستخدم `--force`.
- PR #322 مغلق أصلاً ولم يُعدل/يُدمج/يُغلق. PRs #326–#331 لم تُغلق. `main` يحوي commits خاصية سابقة/لاحقة ليست ضمن الثماني.
- `connect-src https:` لم يُشدّد لأسباب الخطوة 4، و`'unsafe-inline'`/`'unsafe-eval'` لم تُزل، وCSP الصفحات العامة لم تُعاد كتابتها.
- Cloudflare Worker لم يُنشر؛ لا يمكن التحقق من الترويسات على الإنترنت.
- لم يُختبر النشر GitHub Pages كاملاً ولا build CI؛ `scripts/privacy_build_scrub.py` يعمل في النشر على `main` بعد الدمج ولم يُشغّل ضد `_site` هنا.
- `pytest` غير مثبت (`No module named pytest`) و`python` stub; الاختبارات المطلوبة Node فقط نجحت. `python` متوفر كـ`py`.
- PowerShell يمنع `npm.ps1`/`npx.ps1` (`UnauthorizedAccess`); استخدم `npm.cmd`/`npx.cmd`. `git` على `C:\Program Files\Git\cmd\git.exe`; `C:\WINDOWS\system32\git` shadowing تسبب "Cannot run a document in the middle of a pipeline". لم يُحذف أي ملف ولم يُكتب أي سر. 
- لم يُزل الوصول الخارجي الوظيفي (Supabase, Google Translate بعد الموافقة, مزوّدو AI, WebLLM, Tesseract, games, GitHub Pages) لأنه يكسر الوظائف. `scripts/adsense_guard.py` على `main` أصبح `scripts/privacy_build_scrub.py`; لم نحذف أي ملف.
- تعارضات الدمج بين PRs (خاصة version 145/146 وCSP وreferrer) لم تُحل في PRs الأصلية؛ تم حلها في `privacy/integration-verify` محلياً للتحقق فقط. الترتيب المقترح: #325 → #333 → #335 → #336 → #340 → #341 → #342 → step8; عند الدمج راعِ `office/VERSION` وإعادة `node scripts/office-version.js check`.
