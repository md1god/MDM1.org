# جرد الطلبات الخارجية والخصوصية — MDM1.org

- **تاريخ الفحص:** 2026-12-03
- **المستودع:** `md1god/MDM1.org`
- **الفرع المفحوص:** `main`
- **لقطة الفحص (commit):** `24c7e95d3e3bebf8a8bf4be8d4bb3ec2e4e29949`
- **نطاق الفحص:** كل ملفات `.html` و`.js` و`.css` و`.json` و`.webmanifest` و`.xml` في المستودع، إضافة إلى `build-pages.js`، بما في ذلك `apps/` و`tools/` و`office/` والجذر و`archive/` والقوالب.

## المنهجية

تم تشغيل ماسح نصي محلي على شجرة Git كاملة (7,671 ملفاً مطابقاً للامتدادات أعلاه). استخرج الماسح كل مرجع يبدأ بـ `http://` أو `https://` أو `//`، ثم صنّفه حسب السياق: `<script src>`، `<link rel="stylesheet">`، `@import`، `url()`، `<img src>`/`srcset`، `<iframe src>`، `fetch`/`XMLHttpRequest`/`WebSocket`/`EventSource`/`sendBeacon`/`import()`، وروابط التنقل `<a href>`.

**حدود هذا الجرد:**

- الأعداد أدناه هي عدد الملفات التي تحتوي المرجع النصي، وليست عدد الطلبات وقت التشغيل. بعض الملفات مثل `data/games.json` تحتوي آلاف الروابط في ملف واحد.
- الماسح نصي (regex) ولا يغطي العناوين التي تُبنى ديناميكياً من أجزاء، ولا النطاقات التي يقررها المستخدم في الإعدادات.
- لم يُجرَ في هذه الخطوة أي طلب شبكة حي ولا أي تعديل على الملفات. التحقق النهائي من Network يتم في خطوة الاختبار بعد النشر.
- `schema.org` و`www.w3.org` ليستا طلبات شبكة في أغلب المواضع: الأولى تُستخدم داخل JSON-LD، والثانية داخل XML namespaces وSVG. ذُكرتا للتوضيح فقط.

## 1) الموارد الخارجية التي تُحمّل فعلياً أو قد تُحمّل

| النطاق | عدد الملفات | نوع الاستخدام | ضروري للوظيفة؟ | البديل المقترح |
|---|---:|---|---|---|
| `pagead2.googlesyndication.com` | 6,542 (6,540 HTML + ملفّا قوالب JS) | سكربت Google AdSense (`adsbygoogle.js`) | **لا**. إعلانات وتتبع من طرف ثالث، ولا توجد أي مواضع `<ins class="adsbygoogle">` في الصفحات | إزالة المحمّل ووسم `google-adsense-account` من كل الصفحات والقوالب. لا بديل لأنه لا يوجد إعلان أولي مطلوب |
| `fonts.googleapis.com` | 8 (7 HTML + `css/spatial.css`) | stylesheet / `@import` / preconnect | لا. تجميلي فقط، ويوجد خط Cairo محلي في `office/fonts/` | تنزيل الخطوط (رخصة SIL OFL) واستضافتها محلياً وإزالة preconnect |
| `fonts.gstatic.com` | 4 HTML (preconnect) + طلبات ملفات الخط الناتجة عن CSS الخاص بـ Google | خطوط | لا | استضافة WOFF2 محلياً مع `@font-face` |
| `cdn.jsdelivr.net` | 12 (8 HTML + 4 JS) | مكتبة Supabase JS (`@supabase/supabase-js@2.45.4`) وWalletConnect | نعم في صفحات محددة (auth / wallet / 3D contributions) | تنزيل نسخة مثبتة إلى `js/vendor/` واستخدام المسار المحلي |
| `unpkg.com` | 2 (HTML + JS) | WalletConnect Ethereum Provider UMD في `pages/ATM.html` | نعم لصفحة المحفظة | تنزيل الحزمة محلياً والتحقق من التكامل والتوقيع |
| `cdnjs.cloudflare.com` | 1 | مكتبة ethers UMD في `pages/ATM.html` | نعم لصفحة المحفظة | تنزيل الحزمة محلياً |
| `esm.run` | 7 (5 JS + 2 CSP) | `import('https://esm.run/@mlc-ai/web-llm')` لنموذج WebLLM المحلي | فقط عند اختيار المستخدم للنموذج المحلي (WebGPU). ليس ضرورياً لباقي المكتب | إبقاء التحميل كسولاً ومشروطاً باختيار المستخدم، أو استضافة الحزمة محلياً بعد قياس الحجم والترخيص. لا تُحذف قبل اختبار WebGPU |
| `translate.google.com` | 5 (2 JS + 3 HTML/CSP) | سكربت Google Translate في `js/lang.js` + CSP في صفحات المكتب | اختياري. الترجمة ليست ضرورية لعرض المحتوى الأصلي | تحميله فقط بعد ضغط زر صريح وموافقة واضحة، وعدم تحميله تلقائياً في صفحات المكتب الخاصة |
| `translate.googleapis.com` | 2 (CSP) | موارد داخلية لأداة الترجمة | اختياري | يبقى في CSP فقط إن بقي مسار الترجمة الاختياري؛ لا يُطلب قبل الموافقة |
| `translate-pa.googleapis.com` | 1 (`office/index.html` CSP) | موارد داخلية لأداة الترجمة | اختياري | إزالته إن لم يثبت أنه مطلوب، أو إبقاؤه مع مسار الترجمة الاختياري |
| `www.gstatic.com` | 2 (CSP في صفحات المكتب) | موارد ترجمة/أدوات Google | اختياري | يبقى فقط لدعم مسار الترجمة الاختياري |
| `static.cloudflareinsights.com` | 1 (نص CSP فقط) | غير مُحمّل في أي وسم أو استدعاء | **لا** | إزالته من CSP. لا يوجد سكربت Cloudflare Insights في الكود |
| `img.gamemonetize.com` | 2 (`data/games.json` و`data/famous_games.json`) + صفحة الألعاب | صور مصغّرة للألعاب (10,571 مرجعاً) | نعم لكتالوج الألعاب | لا يمكن استضافتها كلها. يُنصح بـ `loading="lazy"` و`referrerpolicy="no-referrer"` أو ذاكرة وسيطة محلية. تبقى طلبات طرف ثالث عند تصفح الألعاب |
| `html5.gamemonetize.co` | 2 (ملفّا البيانات) + صفحة الألعاب | إطارات ألعاب HTML5 | نعم لتشغيل الألعاب | الإطار معزول بـ `sandbox` بالفعل. يُنصح ببوابة موافقة صريحة قبل تشغيل أي لعبة، أو استضافة ألعاب مرخّصة محلياً |
| `gamemonetize.com` | 2 | `fetch` لتغذية كتالوج الألعاب | نعم لصفحة الألعاب | يبقى، مع توضيح أنه طرف ثالث ويُطلب فقط في صفحة الألعاب |
| `fksjltytevcmpjxzamhp.supabase.co` | 3 (JS) | مصادقة Supabase، Relay، ومزامنة الحالة المشفّرة | نعم عندما يفعّل المستخدم الحساب/المزامنة | يبقى. العنوان جزء من إعدادات المشروع ويمكن للمستخدم تغييره في حقول relay/sync |
| `openrouter.ai` | 7 | مزود نماذج ذكاء اصطناعي (API) | فقط إذا أعدّ المستخدم مفتاحه/اختياره | يبقى. `connect-src` يحتاج `https:` لأن العنوان يحدده المستخدم |
| `api.groq.com` | 6 | مزود نماذج ذكاء اصطناعي (API) | فقط إذا أعدّ المستخدم مفتاحه | يبقى |
| `generativelanguage.googleapis.com` | 2 | Gemini API عند إعداد المزود | فقط إذا أعدّ المستخدم مفتاحه | يبقى |
| `api.anthropic.com` | 1 | Anthropic API عند إعداد المزود | اختياري | يبقى |
| `router.huggingface.co` / `huggingface.co` | 2 / 7 | تنزيل أوزان نماذج WebLLM وسجل النماذج | فقط عند اختيار النموذج المحلي | يبقى مشروطاً باختيار المستخدم؛ يُوثّق حجم التنزيل |
| `r.jina.ai` | 1 | قراءة صفحة ويب ضمن Autopilot | فقط عند تشغيل مهمة تقرأ رابطاً | يبقى، مع إظهار أن النص يمر عبر طرف ثالث قبل التشغيل |
| `html.duckduckgo.com` / `api.duckduckgo.com` | 1 / 1 | بحث ويب ضمن Autopilot/البحث | فقط عند تشغيل البحث | يبقى |
| `api.github.com` | 2 | قراءة حالة GitHub Actions | اختياري (مراقبة) | يبقى للقراءة فقط |
| `api.telegram.org` | 1 | إرسال رسالة تيليجرام عند إعداد البوت | فقط عند الإعداد | يبقى |
| `nominatim.openstreetmap.org` | 1 | بحث الأماكن في `mecca/` | فقط عند ضغط المستخدم | يبقى |
| `graph.mapillary.com` | 2 | صور Mapillary | فقط في صفحات الخرائط | يبقى |
| `services.arcgisonline.com` | 2 | بلاطات خرائط | فقط في صفحات الخرائط | يبقى |
| `api.coingecko.com` / `api.dexscreener.com` | 1 / 1 | أسعار عملات | فقط في صفحات السوق | يبقى |

## 2) مراجع ليست طلبات شبكة

| النطاق | عدد الملفات | الاستخدام | ملاحظة |
|---|---:|---|---|
| `schema.org` | 6,532 | `@context` داخل JSON-LD | لا يُطلب من الشبكة |
| `www.w3.org` | 13 | XML namespaces وSVG وCSS | لا يُطلب من الشبكة |
| `md1usd.com` | 65 | روابط تنقل/هوية | لا يُحمّل تلقائياً |
| `github.com` | 13 | روابط مستودع/إجراءات | تنقل فقط |
| `t.me`, `x.com`, `facebook.com`, `instagram.com`, `linkedin.com`, `tiktok.com`, `threads.net`, `reddit.com`, `bsky.app`, `discord.com` | 1–8 لكل نطاق | روابط مشاركة/تنقل في المكتب والموقع | لا تُفتح إلا بفعل المستخدم |

روابط التنقل الأخرى (مئات النطاقات في `world/index.html` وبقية الأدلة) لا تُنتج طلباً حتى ينقر الزائر عليها، ولا تدخل في جدول الموارد.

## 3) أدوات تحليل/تتبع لم تظهر

لم يظهر في الفحص النصي أي مطابقة لـ:

- `google-analytics.com` أو `googletagmanager.com`
- `doubleclick.net` (بخلاف مراجع AdSense)
- `connect.facebook.net` أو `facebook.com/tr`
- `hotjar` أو `clarity.ms` أو `plausible.io` أو `segment.com`
- بكسل تتبع أو `sendBeacon` إلى نطاق خارجي

الاستثناء الوحيد المؤكد هو **Google AdSense** (`pagead2.googlesyndication.com`) في 6,542 ملفاً، وهو سكربت إعلانات وتتبع من طرف ثالث ويجب إزالته.

## 4) خصوصيات مكتب `office/`

- `office/index.html` يحمل `js/lang.js` من `https://mdm1.org/js/lang.js` (نفس الأصل في الإنتاج). هذا الملف هو الذي يحمّل Google Translate تلقائياً في المكتب عند أول زيارة عبر مسار اللغة الإنجليزية الافتراضي.
- `office/portal.html` يحمّل Google Fonts مباشرة (`fonts.googleapis.com` و`fonts.gstatic.com`) رغم وجود خط Cairo محلي في `office/fonts/`.
- `office/index.html` CSP يسمح بـ `cdn.jsdelivr.net` و`static.cloudflareinsights.com` رغم عدم استخدامهما في كود المكتب.
- `office/portal.html` CSP يسمح بـ `esm.run` و`cdn.jsdelivr.net` وكل نطاقات الترجمة رغم أن الصفحة لا تستخدم أي سكربت خارجي سوى `office-config.js` ثم طلب `fetch` إلى Relay.
- `connect-src` في المكتب يسمح بـ `https:` و`wss:` عمداً لأن:
  - عناوين مزودي النماذج (Zen/Groq/OpenRouter) وعنوان Relay/المزامنة قابلة للتعديل من المستخدم.
  - Autopilot يتصل بـ `r.jina.ai` وDuckDuckGo وGitHub.
  - لا يوجد `WebSocket` في كود المكتب نفسه، لكن `WalletConnect` في صفحات أخرى يحتاج `wss:` على مستوى الموقع.
- `img-src` في المكتب يسمح بـ `https:` رغم أن كود المكتب لا يعرض صوراً خارجية (الأفاتار إيموجي، وQR بيانات). يمكن تشديده إلى `'self' data: blob:` في صفحات المكتب فقط.

## 5) الخلاصة والإجراءات المقترحة

1. **إزالة AdSense** من 6,540 صفحة HTML ومن قوالب `build-pages.js` و`scripts/build-i18n.js` و`scripts/build_game_pages.py` و`scripts/trend_pages.py` و`scripts/intl_tools.py` و`scripts/build_catalog_pages.py` و`scripts/add_app.py`.
2. **استضافة Google Fonts محلياً** لكل الملفات الثمانية، وإزالة preconnect.
3. **استضافة Supabase JS وWalletConnect وethers محلياً** في `js/vendor/`، مع تثبيت الإصدارات.
4. **إبقاء WebLLM كتحميل اختياري** لا يبدأ إلا بفعل المستخدم، وتوثيق أنه ينزّل أوزاناً من Hugging Face.
5. **تحويل الترجمة إلى اختيار صريح** في `js/lang.js`، وإلغاء الترجمة الإنجليزية الافتراضية في المكتب.
6. **تشديد CSP** في صفحات المكتب: إزالة `cdn.jsdelivr.net` و`static.cloudflareinsights.com`، وتشديد `img-src` إلى `'self' data: blob:`، وإبقاء `connect-src` بـ `https:` مع توثيق السبب.
7. **إزالة `static.cloudflareinsights.com`** من CSP وعدم إضافته (PR #322 المذكور أُدمج سابقاً، والسماح موجود في `office/index.html`).
8. **بوابة موافقة للألعاب** أو توضيح أن الألعاب والصور المصغّرة تأتي من GameMonetize، لأنها موارد طرف ثالث تُحمّل عند فتح صفحة الألعاب.

## 6) ما لم يُنفّذ في هذه الخطوة

- لا تعديل على أي صفحة أو سكربت أو CSP.
- لا حذف ملفات.
- لا اختبار Playwright أو متصفح حي.
- لا قياس Network فعلي؛ هذا جرد نصي قابل للتحقق من الكود، ويُستكمل بقياس Network في خطوة الاختبار.
