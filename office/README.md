# MD1usd AI Office (`/office/`)

مكتب الشركة الذكي: تطبيق ويب ثابت (PWA) بيشتغل في المتصفح. الملفات هنا بتتنشر زي ما هي على GitHub Pages.

## ⚠️ الخصوصية: الصفحة دي مش "خاصة" فعلاً
- بوابة الدخول (`office-auth.js` والخزنة) بتحمي **بيانات المتصفح** بس. **كل الملفات** (JS/CSS/`data.json`) عامة ومقروءة لأي حد، و`noindex` بيمنع محركات البحث بس، مش الزوّار.
- **ممنوع** وضع أي سر في المستودع: مفاتيح API، توكنات، كلمات سر. المفاتيح بيدخلها المستخدم في المتصفح وتتخزن في الخزنة المشفّرة.
- لو محتاج خصوصية حقيقية: حط `/office/` خلف Cloudflare Access أو تحقق على السيرفر (Supabase) قبل ما تتقدّم الملفات.
- الصفحة عليها `Content-Security-Policy` (meta) بتمنع تحميل سكربتات/إطارات من أي موقع غير المسموح بهم. لو ضفت خدمة خارجية جديدة (مزوّد نماذج مثلاً)، شوف إنها بتتصل عبر `https:`، ولو بتحمّل سكربت من نطاق جديد ضيفه في `script-src` في `index.html`.
- موظف الأمان `security-officer` يشغّل `security-auditor.js` عند فتح المكتب وكل 6 ساعات، ويفحص رؤوس HTTP للأصل ويعرض النتيجة في شارة الامتثال وتبويب سجل التدقيق. الفحص لا يقرأ أسراراً ولا يثبت وجود الرؤوس إلا من الاستجابة الفعلية.
- GitHub Pages لا يفعّل رؤوس الاستجابة من ملفات المستودع؛ لتطبيقها فعلياً استخدم `edge/security-headers-worker.js` خلف Cloudflare Worker أو Proxy يدعم تعديل الاستجابة، ثم أعد الفحص.

## ماكينة الإيرادات
- `daily-revenue-machine` مفعّلة افتراضياً وتعمل مرة يومياً عند أول فتح ناجح للمكتب، ويمكن تشغيلها يدوياً من زر **ماكينة الإيرادات** أو تعطيلها من تبويب المُجدول.
- المدير العام ينسّق الدورة، فريق البحث يحلل صفحات وفرصاً حقيقية، التسويق يجهّز مسودات المتابعة، المبيعات/الدعم يتابع CRM، المحاسبة تقرأ الدفتر، وموظف الأمان يراجع المخاطر.
- ماكينة الإيرادات لا تنشر ولا ترسل ولا تنفذ تحصيلاً مالياً تلقائياً؛ كل إجراء خارجي يبقى في **الموافقات** ويحتاج قرار المدير الصريح.
- غياب مفاتيح النموذج لا يختلق نتائج: تُسجّل المهام التي تحتاج مفتاحاً كحالة انتظار واضحة.

## النسخ الاحتياطي
بيانات المكتب (المهام، العملاء، الذاكرة…) **محفوظة في المتصفح**. لو اتمسحت بيانات الموقع تضيع.
- تبويب **النسخ الاحتياطي** بيعمل نسخة مشفّرة (AES-256-GCM) تقدر تنزّلها وتستعيدها.
- بيظهر تذكير أعلى الصفحة لو مفيش نسخة، أو آخر نسخة أقدم من **7 أيام** (وتقدر تأجّله 3 أيام).
- جرّب الاستعادة على متصفح تاني مرة واحدة على الأقل عشان تتأكد إن النسخة سليمة.

## قبل ما تعدّل (لتفادي الكتابة فوق شغل غيرك)
`office/` بيتعدّل من أكتر من مكان (نشرات `pwaNN`، أدوات، تعديلات يدوية). عشان ما تضيعش تعديلات:
1. اعمل `git pull` قبل ما تبدأ.
2. اشتغل في فرع واعمل Pull Request بدل الرفع المباشر على `main`.
3. ما تستبدلش `styles.css` أو `index.html` بنسخة قديمة عندك.

## رقم النسخة (cache busting)
رقم النسخة (مثلاً `20261128pwa42`) متكرر في 8 ملفات. مصدره الوحيد هو `office/VERSION`:
```bash
node scripts/office-version.js check          # يتأكد إن كل الملفات متطابقة
node scripts/office-version.js bump           # pwa42 -> pwa43 بتاريخ اليوم
node scripts/office-version.js set 20261129pwa50
```
غيّر الرقم عند أي تعديل على ملفات مخزّنة مؤقتاً (JS/CSS/HTML) عشان المتصفحات تسحب الجديد. الـ CI بيفشل لو الأرقام مش متطابقة.

## الاختبارات
```bash
npm i --no-save playwright && npx playwright install chromium
node tests/office-ui-smoke.js                 # الواجهة (Chromium بدون واجهة + API مُحاكى)
node --test tests/decision-policy.test.js tests/conversation-intelligence.test.js
```
اختبار الواجهة (`.github/workflows/office-ui-smoke.yml` على كل PR يلمس `office/`) بيتأكد من: رسم الأرضية بدون إمالة أو تداخل، إن أسماء الموظفين الخبيثة تظهر كنص (بدون XSS)، فتح كل التبويبات بدون أخطاء أو overflow أفقي على سطح المكتب والموبايل، البحث، التذكير بالنسخ الاحتياطي، وعدم وجود انتهاكات للـ CSP. للحصول على لقطات: `SMOKE_SHOTS=./shots node tests/office-ui-smoke.js`.

## اختصارات
`Alt` + رقم/حرف يبدّل التبويب (راجع `TAB_HOTKEYS` في `app.js`). تنبيه الموافقات الجديدة: عنوان التبويب + إشعار + نغمة اختيارية (خانة في القائمة الجانبية).

## التخصيص والأقسام (Core CEO)
- **⚙️ Adjust settings / ↩️ Reset settings** (أعلى الصفحة): ثيمات جاهزة وقابلة للتعديل، قوالب أدوار، حجم الخط والعرض المضغوط، ترتيب وإخفاء الأزرار وأقسام القائمة، تثبيت المفضلة، أزرار مخصصة (فتح قسم / مهمة جاهزة للفريق / رابط https)، وإخفاء موظفين.
- صندوق «وصف استخدامك»: اكتب دورك وما تريده والمساعد يطبّق الإعدادات بنفسه (قواعد محلية بدون إنترنت) مع زر تراجع.
- **أقسامي**: أنشئ أقسامًا خاصة بك (قائمة بنود + «نفّذ بالفريق») واحذفها وقتما تشاء.
- أقسام جاهزة: الطلبات والمشاريع، الدعم والطلبات الواردة، مركز الإشعارات، سجل التغييرات.
- كل ذلك محفوظ في المتصفح فقط (`office.ui.v1` و`office.mod.*`) ويمكن تصديره/استيراده من تبويب «نسخ واستيراد». الملفات: `core-settings.js`، `core-modules.js`، `core-extras.css`.

## الموصلات والأدوات والمهام (connectors.json)
- `office/connectors.json`: كتالوج الموصلات (Google Sheets/Calendar/Gmail وGitHub وTelegram) وصلاحيات كل موظف وأدواته ومهاراته ومهامه. كل الموصلات حالتها `needs_setup`: معرّفة لكن **غير موصولة** فعلياً.
- الدمج: `data.json` يحتوي الآن الأدوات الجديدة في `allowedTools`، والمهارات في `skillsMd`، وروابط الموصلات في `externalAccess` (مثل `google-sheets:read`)، والمهام كقوالب في تبويب القوالب (الروتين اليومي/الأسبوعي/الشهري/عند الطلب).
- الأدوات الجديدة مصنّفة في `TOOL_CAPABILITY` (ملف `standalone-core.part.js`) كقراءة/مسودات فقط؛ الإرسال والنشر والكتابة تبقى محجوبة أو بموافقتك. لا أسرار في الملف: التوكنات في الخزنة أو أسرار Edge Functions.
- حالة التنفيذ الفعلية للخلفية والموصلات في القسم التالي («حالة الخلفية»).

## حالة الخلفية (Supabase)
- **الكود موجود** في `supabase/functions/`: `office-relay` (حالة مشفّرة، طابور مهام، نشر على Facebook وInstagram وTelegram بموافقة صريحة ولحساب المالك فقط) و`office-worker` (مهام نصية بنماذج Groq وOpenRouter وOpenCode Zen، والنتائج تنتظر مراجعة المدير).
- **غير مفعّل حالياً.** منذ 2026-12-06 فُصل المكتب عن Supabase (الخطة المجانية): حُذفت الدالتان من لوحة Supabase، وأُوقف cron `office-worker-tick`، وسُحبت صلاحيات جداول `office_*` (التفاصيل في `supabase/migrations/028_office_supabase_separation.sql`). الكود محفوظ لإعادة نشر محتملة.
- لذلك لا يعمل الآن أي شيء يعتمد على الدالتين: النشر عبر الموصلات، والعامل الخادمي، والمزامنة والطابور على الخادم.
- موصلات Gmail وGoogle Sheets وGoogle Calendar معرّفة في `connectors.json` فقط، ولا يوجد لها كود تنفيذ بعد.
- لا يوجد مزوّد Claude/Anthropic: المزوّدات المدعومة في العامل الخادمي هي Groq وOpenRouter وOpenCode Zen.
- قبل أي إعادة نشر راجع `supabase/connectors.md` (الأسرار المطلوبة والـ workflow اليدوي `deploy-office-relay.yml`).



## Security & privacy hardening

- **No eval.** standalone.js no longer uses (0,eval); it loads ordered same-origin classic scripts (PARTS), with a pre-generated standalone-bundle.js cached offline. CSP removes unsafe-eval + wasm-unsafe-eval. (Optional in-browser WebLLM uses WASM and is disabled under strict CSP; it is off by default and never sends data anywhere except user-chosen model hosts.)
- **CSP.** /office/ + portal.html: default-src self, no wss, no https: wildcard, restricted connect-src, frame-src none, object-src none, base-uri self, form-action self, no-referrer, no unsafe-eval. edge/security-headers-worker.js mirrors + Referrer-Policy no-referrer. NOTE: unsafe-inline remains for scripts/styles pending a Trusted-Types pass; user-configured extra provider/sync hosts require widening connect-src.
- **Safe DOM.** Unified esc, escAttr, jsAttr, safeUrl, sanitizeHtml in office-sanitize.js; prefer textContent/createElement; reduce innerHTML; no javascript:/data: URLs; no raw secret fields.
- **localMemory is OPT-IN** (localMemory, default false): no model inclusion + no sync inclusion by default. Local memories live in browser IndexedDB only.
- **keys_put/keys_get** account key backup is OPTIONAL + disabled by default (keysSyncEnabled). Vault key is non-extractable (PBKDF2 -> AES-GCM, extractable=false, non-extractable CryptoKey in IndexedDB); no passphrase/raw key stored. requireUnlock supported (timed in-memory unlock; nothing persisted). No raw secret fields in reports.
- **CRM is local-first.** Customers are saved locally first; remote portal_create is optional best-effort; no mandatory Google.
- **Storage.** IndexedDB (schema versioning + migration), navigator.storage.estimate, quota-error handling, backups. localStorage for small settings + clear caps. Real UTF-8 BOM CSV export (downloadCsv/toCsv, RFC4180 + formula-injection guard). @media print. memoryRestore saves immediately.
- **Cross-links.** Secure same-origin /office/ <-> /world/ links (target=_blank rel=noopener noreferrer), isolated; world noindex.

## المحرك المحلي (WebGPU أو CPU)
- مع WebGPU: يعمل WebLLM كما هو. بدونه: ONNX Runtime Web (WASM) عبر Transformers.js داخل Web Worker (`standalone-cpu.part.js` و`cpu-engine-worker.js`).
- نماذج CPU: `Qwen2.5-0.5B-Instruct` (q8، ~520MB،) و`SmolLM2-135M-Instruct` (q8، ~140MB، إنجليزي فقط). الاختيار حسب ذاكرة الجهاز أو يدوياً من 🔌 الاتصال.
- التنزيل لا يبدأ إلا بزر «تحميل النموذج المحلي». المحرك يعمل بخيط واحد على GitHub Pages (لا توجد رؤوس COOP/COEP) فالرد بطيء، وجودة النماذج الصغيرة محدودة.
- اختبار النموذج الحقيقي (`.github/workflows/office-cpu-engine.yml`) يدوي ولم ينجح بعد: Hugging Face يرد 405 على متصفح الاختبار الآلي. التوليد الحقيقي يحتاج تأكيداً من جهاز فعلي.
