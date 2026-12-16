# MD1usd AI Office (`/office/`)

مكتب الشركة الذكي: تطبيق ويب ثابت (PWA) بيشتغل في المتصفح. الملفات هنا بتتنشر زي ما هي على GitHub Pages.

## الحالة (آخر تحديث: 2026-12-15)

### تم
- **أداء الموبايل والخزنة**: ‏Service Worker المكتب بقى stale-while-revalidate للأصول الثابتة (الكاش يتسلم فورًا والشبكة تحدّث في الخلفية؛ تقارير `/data/` اليومية تفضل شبكة أولًا)، وحفظ الحالة اتجمّع في نافذة 600ms مع تفريغ فوري عند إخفاء الصفحة. والخزنة تُتذكّر على الجهاز افتراضيًا الآن (مفتاح CryptoKey غير قابل للاستخراج في IndexedDB + هجرة مرة واحدة للأجهزة القديمة)، فالتحديثات لا تعيد طلب كلمة الخزنة ومفاتيح المزودين. وجلسة Google تُجدَّد مرة واحدة عند رفض التوكن بدل إسقاطها.
- **صور الترويج**: حزم الترويج اليومية تحمل صورة حقيقية للمنتج (`og:image` من صفحته، أو بطاقة الموقع العامة) وتظهر في لوحة النشر، لتُستخدم في إنستجرام وPinterest بدل لقطات شاشة مرتجلة.
- **Relay جديد منشور على Cloudflare**: ‏`https://office-relay.dido599999.workers.dev` (Worker + D1، الكود في `office-relay-worker/`) بنفس عقد الـRelay القديم (`state_get`/`state_put` + الطوابير + الحصة + الرسائل). العنوان مضبوط كافتراضي في `office-config.js` (`sync.relayUrl` و`messaging.relayUrl`) ومضاف لـ CSP، والأجهزة اللي إعداداتها المحفوظة فيها Relay فاضي بتتبنّى الافتراضي عند التحميل. التحقق: توكن Supabase عبر `/auth/v1/user` + حساب Google + إيميل مالك واحد فقط (`ALLOWED_EMAIL`)؛ بدون توكن = 401، ومن Origin غريب = 403.
- **المزامنة متحققة حيًا بين جهازين**: في Edge بنافذتين مختلفتي التخزين (127.0.0.1:8766 و127.0.0.1:8767) ونفس حساب Google ونفس سر المزامنة: موافقة اعتُمدت في الأولى ظهرت معتمدة في الثانية، والإصدار واحد في الاتنين، وزر «🔄 اختبار المزامنة» رجّع نجاحًا بالإصدارين. حالة الاختبار اتمسحت من D1 بعد التحقق حتى لا تتصادم مع بيانات الإنتاج.
- **اختبار الصراع**: تعديل معتمد في كل جهاز بدون مزامنة، وبعد المزامنة المتبادلة الموافقتين بقوا معتمدين في الجهازين عند نفس الإصدار (دمج resolved-wins)، من غير فقدان. ملاحظة: نسخة التراجع المحلية (`sync_backup`) لم تُحفظ في تخزين المتصفح في هذه التجربة.
- **إصلاح اكتشفه الاختبار الحي**: `syncConfigured()` مكنش بيتحقق من علم التفعيل، فالتعطيل من الإعدادات مكنش بيوقف الرفع التلقائي. بقى التفعيل شرطًا في المحرك نفسه.
- **المزامنة بقت صادقة**: لوحة الإعدادات بتقول بالظبط إيه اللي ناقص (عنوان Relay، سر المزامنة، الخزنة مقفلة، أو حساب Google مش متصل)، وبتعرض رقم الإصدار ووقت آخر نجاح. فيه زر **🔄 اختبار المزامنة** بيرفع الحالة ثم يسحبها وبيقول الإصدارين. لو فيه مشكلة، شريط تحذير ثابت تحت الصفحة بيوضحها ويفتح الإعدادات.
- **عنوان واحد للمزامنة**: `Supabase Sync URL` بقى كافي لوحده، و`Relay URL` هو الافتراضي. مفيش عنوان قديم ميت محفوظ في الكود؛ لو كان متخزّن من قبل بيتشال عند التحميل.
- **الموافقات مش بتتكرر**: لكل طلب بصمة ثابتة من (الموظف + نوع الإجراء + العنوان + معرّف الكيان لو موجود). نفس الطلب من جهازين أو من ورديتين مختلفتين بيمرجع لنفس الصف. الطلب المحسوم من أكتر من 7 أيام ممكن يرجع تاني.
- **المسودات الفارغة مش موافقات**: لو النموذج رجّع «مسودة فقط لا ترسلها/لا تنشرها» بدل نص حقيقي، بيتحوّل لمهمة «تعبئة محتوى» بدل موافقة مالهاش معنى.
- **التحويل عند نفاد الحصة**: النموذج المحظور بيتخطاه المكتب (مع احترام فترة التبريد)، ولو كل نماذج المزوّد في تبريد بينتقل لمزوّد تاني. كل انتقال تلقائي بيتسجل في `modelFallbackLog` وبيظهر في شارة الحصة مع النموذج الفعلي اللي رد.
- **حالة العامل مش مضللة**: آخر نجاح وآخر فشل منفصلين. الفشل الأقدم من 24 ساعة بدون نجاح بعده بيتعرض كسجل تاريخي مش كحالة حالية. لو الـworkflow مالوش `schedule`، الصفحة بتقول «تشغيل يدوي فقط» بدل ما تدوّر على تشغيل مجدول مش موجود.
- **رسائل الخطأ بتقول السبب والخطوة**: فحص MCP/الروابط الخارجية واختبار الويبهوك بقوا يفرقوا بين «مفيش Relay»، «404 الخدمة مش منشورة»، «الهوية مرفوضة»، و«الشبكة فشلت» في سطر واحد.

### ناقص
- **الواجهة مش منشورة بالعنوان الجديد بعد**: العنوان الافتراضي في الكود، والنشر بيحصل لما الـPR يتدمج في `main` (الدمج بيعمله Claude).
- **أسرار الـWorker مش مضبوطة**: `OFFICE_AI_WORKER_SECRET` و`OFFICE_QUEUE_SECRET` وتوكنات Telegram/WhatsApp غير موجودة على الـWorker، فإجراءات عامل الذكاء/الطابور الحتمي/إرسال الرسائل ترجع «غير مهيأة» بصراحة. تُضبط بـ `wrangler secret put` تفاعليًا (الأسماء فقط في `office-relay-worker/README.md`). ملف المفاتيح على سطح المكتب قيمُه غير موسومة بأسماء فلم تُستخدم ولم تُطبع.
- **إجراءات غير منقولة بعد** (ترجع 501 صراحة): بوابة العميل (`portal_*`)، Stripe والدفع (`stripe_*`/`payment_*`)، موصلات Meta/Telegram OAuth والإرسال (`connector_*` عدا `connector_accounts`)، واستدعاءات أدوات MCP (`mcp_*_call`). ومزامنة مفاتيح النماذج (`keys_*`) معطلة عمدًا: المفاتيح تبقى في خزنة المتصفح فقط.
- **التقرير الليلي مش على `main`**: الوردية الليلية بتكتب `docs/shift/report.md` على فرع `shift/log`. المكتب بيقرأ التقرير من `data/asset-status.json` لما يكون موجود، وبيقول «لا يوجد تقرير ليلي محفوظ» لما يكون مش موجود — مش بيدّعي حالة.
- **العامل السحابي يدوي فقط**: `office-ai-worker-background.yml` مالوش جدولة؛ إعادة جدولته مرتبطة بضبط سر عامل الذكاء على الـWorker وتوجيهه للعنوان الجديد.

### الخطة
1. ضبط أسرار الـWorker (`wrangler secret put` لأسماء الأسرار المذكورة في README الـWorker) وتوجيه عامل GitHub للعنوان الجديد، ثم إعادة جدولته.
2. أول مزامنة إنتاجية بعد دمج الواجهة: كل جهاز يفعّل المزامنة بنفس السر، والأول يرفع (الإصدار يبدأ من 1 لأن حالة الاختبار اتمسحت من D1).
3. نقل الإجراءات المتبقية (بوابة/Stripe/موصلات/MCP) تدريجيًا بنفس العقد، أو إبقاؤها 501 صريحة حتى تُنقل.
4. نشر تقرير الوردية الليلية على الفرع المنشور بدل فرع منفصل.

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

## الفيديو اليومي (خط إنتاج مجاني)
- `scripts/video_daily.py` يختار أحدث تطبيق حقيقي، يقرأ صفحته، ويكتب خطة اليوم (`data/video-plan-<date>.json`): مشاهد السرد، كابشن كل منصة (تيك توك، إنستجرام، ثريدز، يوتيوب، سناب)، وبرومبت جاهز لوكيل المكتب لتحسين السكربت.
- `scripts/promo_video.py` يولّد الفيديو الرأسي (لقطات حقيقية + صوت مصري + ffmpeg) و`scripts/video_publish.py` ينشره على المنصات التي جلسة مالكها محفوظة كسر `*_STORAGE_STATE_B64` فقط (غير ذلك يُتخطى بصمت معلن)، بحد فيديو واحد يوميًا لكل منصة عبر `data/video-publish-state.json`.
- `.github/workflows/video-publisher.yml` يشغّل السلسلة يوميًا ويحفظ الـMP4 والكابشنات كـArtifact. الوكلاء لا ينتظرون فكرة: المهام الروتينية في `connectors.json` (content-creator للخطة والسكربت، marketing-lead للنشر والترويج، web-research-team لحصص المنصات المجانية).

## النمو العضوي والتفاعل الاجتماعي (Social Growth)
- تبويب **🌱 النمو العضوي** (وحدة نقية `office/social-growth.js` + مسارات `/api/social-growth` في `standalone-api.part.js`): اكتشاف جروبات/منشورات من روابط عامة تُلصق فعليًا، تجهيز تعليقات مفيدة مرتبطة بالسياق، مراجعة واعتماد، وتسجيل التعليقات الواردة والعملاء المحتملين.
- البيانات في `state.socialGrowth` (تسير مع تخزين المكتب ومزامنته المشفّرة، بلا قاعدة منفصلة). كل عملية تُسجَّل في Audit Log بنوع `social_*`.
- **لا نشر خارجي من المكتب**: الاعتماد يفتح طلب موافقة المكتب المرتبط بالنص والمنصة ورابط المنشور (بصمة محتوى). أي تعديل للنص أو تغيير للوجهة يُبطل الموافقة، وتسجيل «منشور» لا يُقبل إلا بعد موافقة حقيقية وبرابط فعلي على نفس المنصة.
- التعليقات المقترحة من قواعد محلية (ليست من نموذج)، ويمكن للموظفين الموجودين تحسينها عبر مهامهم العادية. لا يُضاف موظف جديد: المهام الروتينية أُضيفت في `connectors.json` لـ marketing-lead وcontent-creator وweb-research-team وsales-customer-success.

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

## سجل التنفيذ (Execution Log)
### 2026-12-13 — Gemini provider (Phase 1 + probe) على الفرع `feat/office-gemini-provider`
- **الفرع/HEAD عند بداية الجلسة:** `feat/office-gemini-provider` @ `eeb2c6555` (لا فرع جديد، لا merge، لا deploy).
- **تم (P1):**
  - إضافة `gemini` إلى `liveProbe()` في `standalone-model.part.js` (native `generateContent` + `x-goog-api-key` + `markChatHealth` مثل بقية المزودين).
  - إضافة Gemini إلى تجميعات المزودين: `standalone-api.part.js` (`/api/models`)، `standalone-domain.part.js` (bootstrap + healthCheck)، `app.js` (`PROVIDER_NAMES` + سطر الحالة)، وقائمة مختبر النماذج في `standalone-ui.part.js`.
  - تصحيح خطأ موجود: `cloud` في `/api/models` كان يقرأ `r[4]` (OpenAI) بدل `r[5]`.
  - إصلاح `listGeminiModels()`: قائمة `free` كانت ترجع كائنات بدل معرّفات النماذج (كان سيكسر `poolFor`/الواجهة).
  - تصحيح بطاقة Gemini في مركز الربط (كانت تقول «غير موصول بمحرك Office»).
- **اختبارات (يعمل الآن):** `node --test tests/office-gemini-provider.test.js` → 4/4 ناجحة (mock لـ Google API: probe ناجح، مفتاح غير صالح، رد دردشة عبر `aiGenerateRaw`، وفحص ثابت لوجود Gemini في كل قوائم المزودين).
- **لم يُختبر:** اتصال Gemini حي داخل واجهة Office بمفتاح حقيقي (يحتاج نشر CSP الجديد على الموقع + مفتاح المستخدم).
- **الخطوة التالية:** تشغيل قائمة `office-decision-policy-tests` كاملة + UI smoke، إعادة بناء الحزمة، رفع نسخة Office، ثم تحديث README.

### 2026-12-13 (تكملة) — P0/P1/P2/P3/P4/P5 على نفس الفرع
- **P0 (فحص أسرار قراءة فقط، بدون طباعة قيم):** مسح أنماط للمفاتيح في MDM1.org وMD-automation وMD1usd.com وMy-imagination. النتائج:
  - `office/office-config.js` يحتوي مفتاح Supabase **anon** العام (JWT بدور `anon`، مشروع `fksjltytevcmpjxzamhp`) — عام بطبيعته وليس service role.
  - `tests/lora-dataset.test.js` يحتوي نصوصًا وهمية للاختبار فقط (تم تمييز سياقها).
  - `tests/office-egress-redaction.test.js` يحتوي كتلة مفتاح خاص وهمية للاختبار.
  - لا يوجد service-role key أو GitHub PAT حقيقي داخل الملفات المفحوصة.
  - المفاتيح الحقيقية تبقى خارج الريبو: `GEMINI_API_KEY` و`SUPABASE_SERVICE_ROLE_KEY` في بيئة المستخدم (أسماء فقط، بدون قيم).
- **P1 Gemini:** `liveProbe('gemini')` أضيف (native `generateContent` + `x-goog-api-key` + `markChatHealth`)؛ Gemini أضيف إلى `/api/models` وbootstrap/healthCheck و`PROVIDER_NAMES` وسطر الحالة ومختبر النماذج؛ إصلاح `cloud` index الخاطئ و`free` objects في `listGeminiModels`؛ اختبارات `tests/office-gemini-provider.test.js` (4/4).
- **P1 صدق الإيرادات:** التمييز بين «محصّل مؤكد» (فقط قيود Stripe webhook) و«مسجّل». `collected` flags في دفتر القيود، تقرير P&L يوضح النسبة، وبطاقة اليوم لم تعد تقول «محصّل فعلياً». اختبارات `tests/office-revenue-honesty.test.js` (3/3).
- **P1 Site Doctor:** التمييز بين تقرير مفقود (404) وخطأ قراءة/شبكة، فتح موافقة عند وجود أخطاء قراءة أو مشاكل بلا تفاصيل، وإدراج أدلة تقرير الإصلاح في نص الموافقة.
- **P2 لوحة الأصول المركزية:** داخل تبويب الرئيسية في Office (`#assetCenterCard`) تعرض حالة mdm1.org وmd1usd.com وOffice وrepos الثلاثة وآخر GitHub Actions run — فحص حي قراءة فقط.
- **P3 تشغيل خلفي:** `scripts/asset-monitor.mjs` (Node، قراءة فقط) + `.github/workflows/office-asset-monitor.yml` (كل 6 ساعات، `contents: read`، artifact + job summary، بدون commit/نشر). تشغيل محلي ناجح: المواقع الثلاثة HTTP 200 والمستودعات الثلاثة متاحة.
- **P4 أول خدمة قابلة للبيع:** `services/index.html` + `services/order.js` (صفحة عرض «تشخيص وإصلاح موقع»، تبدأ من $49، نموذج يجهّز رسالة طلب فقط، بدون دفع/تخزين) + `services/README.md` بالخطوات الناقصة (اختيار مزود دفع، موافقة السعر، النشر). اختبارات `tests/services-order-path.test.js` (3/3).
- **P5 MD1USD:** `docs/md1usd-assessment.md` — تحقق on-chain قراءة فقط: Ethereum supply 5.000005 (18 decimals)، Polygon 0.998801 (6 decimals)، BNB supply 0 ورصيد العقد الأصلي 0 على الشبكات الثلاث؛ عنوان الحوكمة المذكور على Polygon **لا يوجد عليه كود**. لا احتياطي/استرداد/تدقيق مثبت؛ لا يجوز وصفه كـ Stablecoin مضمون أو استخدامه في الدفع.
- **ملفات جديدة:** `docs/md1usd-assessment.md`, `services/index.html`, `services/order.js`, `services/README.md`, `scripts/asset-monitor.mjs`, `.github/workflows/office-asset-monitor.yml`, `tests/office-gemini-provider.test.js`, `tests/office-revenue-honesty.test.js`, `tests/services-order-path.test.js`.
- **العوائق:** لا يمكن اختبار Gemini على الموقع الحي قبل نشر CSP الجديد وPR #555؛ لا يوجد مزود دفع/حساب بريد متحقق؛ playwright مثبت محليًا فقط لتشغيل smoke.
- **الخطوة التالية:** تشغيل قائمة الاختبارات الكاملة + UI smoke، ثم مراجعة PR #555 (لا merge بدون موافقة).

## سجل التنفيذ (Execution Log)

### 2026-12-13 (تكملة 2) — حالة التكاملات الحقيقية (بدون مبالغة)
| التكامل | الحالة | الدليل |
|---|---|---|
| Gemini API | **جزئي على فرع PR #555** | `standalone-model.part.js`: `listGeminiModels`, `liveProbe('gemini')`, فرع `aiGenerateRaw`؛ اختبارات mock 4/4. غير مُختبر حيًا على mdm1.org قبل نشر CSP وmerge. |
| OpenCode Zen API | **حقيقي (مزود API)** | `settings.zenBase` = `https://opencode.ai/zen/v1`، `listZenModels`، `runOpenAiChain('zen'...)`. لم يُختبر بمفتاح حقيقي في هذه الجلسة. |
| OpenCode app / CLI | **غير متكامل** | لا يوجد bridge محلي في Office؛ لا يوجد تشغيل CLI من المكتب. |
| Claude Code | **غير متكامل** | لا يوجد أي كود تشغيل/جسر لـ Claude Code؛ الموجود سابقًا تعريف مزود Anthropic في قائمة المفاتيح فقط (بدون تنفيذ). |
| ChatGPT / OpenAI API | **مزود API حقيقي** | `listOpenAiModels` + `aiGenerateRaw(mode='openai')`. ليس تكاملًا مع موقع chatgpt.com. |
| Groq / OpenRouter | **مزودا API حقيقيان** | `runOpenAiChain` + قوائم النماذج الخاصة بهما. |
| Google Workspace / Gmail / Sheets / Calendar | **تعريف فقط (UI/كتالوج)** | `office/connectors.json` كل الموصلات `needs_setup`؛ لا كود تنفيذ. |
| Stripe / PageFoundry checkout | **غير مُثبت (يحتاج relay + إعداد server-side)** | `app.js` `startPageFoundryCheckout` يستدعي `officeRelay('stripe_checkout')` عبر `MDM1Auth`؛ relay/Supabase غير منشور حسب الـworkflows. |
| Supabase relay / queue | **معطل/مفصول** | تعليقات `deploy-office-relay.yml` و`office-task-queue-background.yml` (2026-12-06). |
| Cloudflare CEO worker | **كود فقط** | `edge/office-ceo-worker.js`؛ لا نشر مُثبت. |
| GitHub Actions | **حقيقي** | runs عامة ناجحة (office-shift، deploy، CodeQL). |
| المراقبة المركزية | **جديد، قراءة فقط** | `#assetCenterCard` في Office + `scripts/asset-monitor.mjs` + `office-asset-monitor.yml`. |
- **الاختبارات بعد هذه الدفعة:** قائمة office-decision-policy (مع اختبارات Gemini والإيرادات والخدمات) 112/112 ناجحة؛ office-e2e-hardening 21/21؛ provider-health/vault 21/21؛ combined runtime syntax صحيح؛ نسخة Office `20261213pwa171` متسقة.
- **لم يُثبت:** UI smoke (يتطلب Playwright/Chromium محليًا)، Gemini حي على الموقع، دفع حقيقي، MD1USD كأداة مالية.

### 2026-12-13 (جلسة التنفيذ الحالية) — النتائج النهائية
- **الفرع:** `feat/office-gemini-provider` (PR #555 `[hold]`، Draft) — HEAD بعد التنفيذ: `f5f534d1e`.
- **نسخة Office النهائية:** `20261213pwa172` (بعد إصلاح نصوص تالفة في `liveProbe` كانت قد كُتبت بترميز خاطئ).
- **تصحيحات هذه الجلسة:**
  - `liveProbe('gemini')` بنصوص سليمة + رسائل أخطاء واضحة.
  - Gemini في قوائم المزودين: `standalone-api.part.js`، `standalone-domain.part.js` (bootstrap + healthCheck)، `app.js` (`PROVIDER_NAMES` + سطر الحالة)، ومختبر النماذج `standalone-ui.part.js`.
  - تصحيح `cloud` index في `/api/models` (كان يقرأ OpenAI).
  - `listGeminiModels().free` أصبحت معرّفات نصوص (كانت كائنات تكسر الاختيار).
  - فصل «محصّل مؤكد» عن «مسجّل» في بطاقات اليوم وCRM وتقرير P&L وماكينة الإيرادات.
  - Site Doctor: أخطاء القراءة والتقارير بلا تفاصيل لم تعد تُتجاهل بصمت.
  - لوحة أصول مركزية في الرئيسية + مراقب خلفي GitHub Actions (كل 6 ساعات، قراءة فقط).
  - صفحة خدمة أولى `services/` + تقييم MD1USD `docs/md1usd-assessment.md`.
- **الاختبارات (نتائج حقيقية):**
  - قائمة office-decision-policy الموسّعة: **115/115 ناجحة**.
  - `office-e2e-hardening`: **15/15**.
  - `office-provider-health` + `office-account-link-and-vault` + `office-vault-persist`: **21/21**.
  - `test_office_ai_worker.py`: **20 اختبار OK**.
  - `node tests/office-ui-smoke.js`: **نجح** (Playwright/Chromium مثبت محليًا).
  - combined runtime syntax: **صحيح**.
  - `node scripts/asset-monitor.mjs`: المواقع الثلاثة HTTP 200 والمستودعات الثلاثة مقروءة.
- **CI بعد الدفع:** تشغيلات PR #555 بدأت (Office decision policy tests run #1195 وغيرها) وحالتها لحظة التقرير **In progress**، لم تُحسم بعد.
- **لم يُعمل:** merge، deploy، تغيير DNS/Cloudflare/Supabase، نشر محتوى، دفع حقيقي، أي معاملة MD1USD.
- **الخطوة التالية:** انتظار نتيجة CI على PR #555، ثم (بموافقة المالك) نشر CSP/merge لتفعيل Gemini على الموقع الحي.

### Web Push حقيقي — مقترح فقط (لم يُبنَ)

**الوضع الحالي (VERIFIED):** الإشعارات محلية عبر `Notification` و`ServiceWorkerRegistration.showNotification`، تعمل فقط عندما المتصفح/التطبيق مفتوح ومسجَّل، ومعظم السطح لا يعمل إلا وجلسة Office مفتوحة.

**المقترح:** Web Push قياسي بـ VAPID عبر Service Worker:
- `push` event في `sw.js` يعرض الإشعار.
- `pushsubscriptionchange` يعيد التسجيل.
- تخزين الاشتراكات (endpoint + keys) في مكان دائم (Supabase table أو Cloudflare KV).
- مهمة مجدولة على Cloudflare Worker (Cron) ترسل التذكير اليومي للمشتركين عبر Web Push.
- لا مزود مدفوع؛ Telegram يبقى قناة مالك احتياطية.

**ما يجب أن تعدّه أنت (بعد الموافقة):**
1. **VAPID keys** (عام/خاص): تُولَّد محليًا (`npx web-push generate-vapid-keys`)؛ الخاص يُحفظ كسر في Cloudflare، العام يُنشر.
2. **مكان تخزين الاشتراكات:** قرار بين Supabase (يحتاج جدولًا) أو Cloudflare KV (خطة مجانية، يحتاج namespace).
3. **موافقة على تعديل `sw.js`** (حدث push وفتح التبويب الصحيح).
4. **مفتاح Telegram موجود بالفعل** للتذكير الاحتياطي (لا سر جديد).
5. **اختبار على الجهاز:** Windows/Edge وAndroid/Chrome وأiOS: على iOS يجب تثبيت التطبيق على الشاشة الرئيسية (iOS 16.4+) وإلا لا يوجد Web Push.

**الحدود:**
- لا يعمل إذا رفض المستخدم الإذن أو حذف الاشتراك.
- التسليم مضمون من المتصفح/نظام التشغيل فقط؛ لا يمكن ضمان وصول كل إشعار.
- الاشتراكات بيانات شخصية: تحتاج تشفيرًا/حذفًا عند الطلب.

**التكلفة المتوقعة:** 0$ على الخطة المجانية (Cloudflare Workers/KV أو Supabase) ضمن الحدود؛ لا اشتراك مدفوع.

**لن يُبنى الآن** حتى موافقتك وقرارك في البندين 1 و2.

### 2026-12-14 — دورة العمل الأسبوعية/اليومية وخط الإنتاج
- **جداول جديدة** (تعمل عند فتح المكتب بعد الساعة المحددة، مرة لكل يوم/أسبوع):
  - `weekly-repo-report` (الاثنين 10:00): يقرأ `data/repo-health.json` ويحوّل كل لقطة جديدة إلى **مهمة مسودة واحدة** (`approval_pending`) بموافقة. لا يدمج ولا يحذف فرعًا ولا يغلق تنبيهًا من المتصفح.
  - `daily-product-pipeline` (يوميًا 11:00): يقرأ كتالوج `apps.json`/`tools.json` الحقيقي، يختار حتى 3 منتجات من آخر 7 أيام لم تُجهّز بعد، ويكتب موافقة تسويقية واحدة فيها رابط كل منتج، عرض خدمة لمرة واحدة $49، خيار اشتراك شهري، ونص ترويجي جاهز يحمل رابط المنتج و`https://mdm1.org/`. بعدها يفحص حمل العمل عبر HR.
- **الاختبارات:** `office-repo-report.test.js`، `office-product-pipeline.test.js`، `office-demand-scan.test.js`، وتحديث اختبار الهيكل التنظيمي؛ المجموع 183/183 + UI smoke ناجح، النسخة `20261214pwa182`.
- **فريق الطلب (HR):** ثلاثة موظفين جدد في `data.json` و`connectors.json` والنسخة الاحتياطية داخل `standalone-core.part.js`: باحث طلبات (بحث وتوثيق فقط)، كاتب عروض (مسودات فقط، أي إرسال بموافقة)، ومطور تخصيص (PR بدون دمج/نشر). الهيكل الآن 43 موظفًا.
- **مسح الطلبات اليومي** (الساعة 12): يقرأ `data/demand-requests.json`، يستبعد الأقدم من 7 أيام والمغلق والمكرر، ويحوّل كل طلب مطابق لأداة حقيقية إلى **موافقة عرض واحدة** + **صف agent_bridge بحالة draft** في صندوق محلي (`state.agentBridgeOutbox`) — لا إرسال. ويكتب تقريرًا يوميًا: طلبات، مسودات، معتمدة، ردود، ومحصل فعلي فقط (لا الموافقات ولا المنشورات كإيراد).
- **حدود حقيقية:** الصف المسودة يُدرج فعليًا في `agent_bridge` عبر الـMCP فقط (لا اتصال من المتصفح بالـMCP)، والبحث اليومي عن الطلبات يحتاج جلسة المتصفح/المنصة؛ الملف هو قناة الإدخال الموثقة.
- **المراجعة الذاتية اليومية** (الساعة 20): تفحص المهام الفاشلة، المهام العالقة في «working» أكثر من 6 ساعات، الموافقات التي منعتها السياسة، الجداول التي فشل آخر تشغيل لها، الخزنة المقفلة، غياب مزود النماذج، واستهلاك التخزين ≥80%. تفتح **موافقة واحدة** بالمقترحات، ولا تحذف أي مهمة أو موافقة أو عميل أو مفتاح، ولا تعلن إصلاحًا لم تنفذه.
- **حماية الحالة**: عند تعذّر قراءة حالة المكتب المحفوظة، `loadState` يحتفظ بنسخة خام تحت مفتاح منفصل ويبدأ من الافتراضي بدلًا من الانهيار ومسح كل شيء.
- **الشفافية**: لوحة ماكينة الإيرادات تعرض عدد صفوف `agent_bridge` المسودة المحلية وآخر تقرير طلبات (طلبات، عروض، معتمدة، ردود، محصّل) مع تنبيه أن الإدراج والإرسال لا يحدثان إلا بعد اعتمادك.
- **الاختبارات النهائية:** 221/221 + UI smoke ناجح، النسخة `20261215pwa193`.
- **إبقاء الشاشة مضاءة (اختياري):** زر في «دوام الموظفين» يستدعي Screen Wake Lock ويعيد تفعيله عند العودة للصفحة. لا يجعل التطبيق يعمل في الخلفية: المتصفح يوقف التبويب المخفي، والموبايل يوقف التطبيق؛ العمل الدائم يبقى على workers الخوادم (GitHub Actions/Cloudflare). ولا يمكن للمتصفح على الموبايل الوصول إلى قرص الكمبيوتر (D:): ذلك يحتاج مزامنة/relay يعمل على الكمبيوتر.
- **إشعارات Web Push حقيقية (اختياري):** زر في «دوام الموظفين» يشترك عبر service worker المكتب (`office/sw.js` فيه معالج `push`)، ويُصدَّر الاشتراك كملف JSON. المُرسِل هو `Office Web Push` (`.github/workflows/office-web-push.yml` + `scripts/send-web-push.mjs`) ويعمل مجدولًا أو يدويًا. يحتاج من المالك إضافة الأسرار: `VAPID_PUBLIC_KEY` و`VAPID_PRIVATE_KEY` و`VAPID_SUBJECT` و`PUSH_SUBSCRIPTIONS`. المفتاح الخاص يُولَّد محليًا خارج المستودع (`scripts/generate-vapid-keys.mjs`) ولا يُحفظ في git أبدًا. بدون الاشتراك المحفوظ لا يُسلَّم شيء، وهذا مذكور في الواجهة.
- **مزامنة الموافقات بين الأجهزة:** عند سحب نسخة سحابية من جهاز آخر، الموافقات تُدمج بالمعرّف: القرار النهائي (معتمد/مرفوض/محجوب) يتغلب على «pending» القديمة، فلا تضيع موافقة اتخذتها على الموبايل. المهام تُدمج كما كانت، والنسخة المحلية تُحفظ كنسخة تراجع.
- **لا تحميل تلقائي عند الموافقة:** نص الحزمة الجاهزة يُحفظ داخل الطلب (`packageText`) ويظهر زر «⬇️ تحميل الحزمة الجاهزة» عند الحاجة فقط. سابقًا كان كل اعتماد ينزّل ملفًا على الجهاز.
- **اعتماد الكل:** زر واحد يطلب تأكيدًا صريحًا، له حارس ضد الضغط المزدوج، وكل طلب يمر بنفس مسار الحسم الفردي (السياسة، التدقيق، التنفيذ).
- **حدود صادقة:** الاعتماد لا ينشر على منصات خارجية؛ النشر يحتاج موصلًا مرتبطًا بمفاتيح المنصة. التقرير اليومي لا يحسب الموافقات أو المنشورات إيرادًا.
- **منشور ميتا واحد يوميًا:** إنستجرام وفيسبوك وThreads أسرة واحدة؛ ميتا تشارك نفس المنشور بينها تلقائيًا. لوحة الترويج تعرض تنبيهًا، وبعد تسجيل «تم» على واحدة تُخفى أزرار النشر على الأخريين ويظهر «نُشر بالفعل على…» مع إبقاء «نسخ» فقط. اختبارات `office-promo-meta.test.js` تحرس القاعدة، ويبقى «تم» مستقلًا لكل يوم ولكل مجموعة (الحزم اليومية مقابل منشور الألعاب).
- **بحث الويب في المكتب:** كان يفشل لأن CSP لم يسمح بـ`r.jina.ai` ولا `api.duckduckgo.com`. أضيف الاثنان (مثبت أن كليهما يدعم CORS)، والكود يجرّب قارئ Jina أولًا ثم DuckDuckGo API للإجابات المباشرة. مسار DuckDuckGo HTML اتشال لأنه لا يرسل ترويسات CORS ولا يعمل من المتصفح أصلًا.
- **خطأ CSP من سكربت Cloudflare:** سكربت JavaScript Detections المحقون inline كان يظهر كخطأ لأن CSP المكتب يرفض inline عن قصد. الـedge worker بيزيله من صفحات المكتب بدل السماح به؛ لا تضعف السياسة.
- **مراقب العامل السحابي بلا GitHub API من المتصفح:** كان يستدعي `api.github.com` مباشرة (403 بلا توكن). الآن يقرأ `worker_runs` من `data/asset-status.json` المُجمّع على الخادم كل 6 ساعات، والتقرير يعرض آخر التشغيلات **المكتملة** للمستودعات حتى لا يظهر «in_progress» كآخر نتيجة.
- **لقطة قديمة لا تتحول لمهمة:** تقرير صحة المستودع الأقدم من 8 أيام يُتجاهل ويُسجَّل في سجل التدقيق بدل إنشاء مهمة من بيانات لم تعد حقيقية.
- **تنقية النشر لا تكسر الفحص:** `scripts/strip_currency_terms.py` يستثني `office/app.js` و`data/asset-status.json` و`office/index.html` وعامل حواف الأمان. تنقية الأولين كانت تعيد كتابة رابط فحص الموقع الثاني إلى mdm1.org نفسه ومعرّف المستودع إلى اسم غير موجود، وتنقية CSP كانت تحجب الاتصال به أصلًا فيظهر الموقع السليم «غير متاح».
- **خارج المكتب:** المراقب يعيد التقييم عند انتهاء أي CI على main، والإصلاح التلقائي يوثّق الفشل اللي بلا سجل، و`workflow-yaml-check.yml` يرفض أي workflow غير صالح، و`repo-health-weekly.yml` يولّد اللقطة الأسبوعية.

**ما ينقص لتحقيق هدف «لا ينام ويحقق أرباحًا حقيقية»:**
1. **الاستمرارية 24/7:** تطبيق المكتب يعمل فقط أثناء فتح الصفحة؛ العمل الدائم يحتاج workers على GitHub/Cloudflare. الكود موجود جزئيًا لكن يجب تفعيله.
2. **المراسلة الصادرة** (البريد/الرسائل للعملاء المحتملين) محجوبة عن قصد وتحتاج موافقة صريحة لكل رسالة؛ لا يوجد موصل بريد منفّذ.
3. **اكتشاف الطلب:** لا يوجد بعد مسح حقيقي لمن يطلب خدمة مدفوعة (بحث وبمو connectors فقط). المقترح: مهمة بحث أسبوعية تجمع إشارات طلب موثّقة وتضعها في الموافقات.
4. **الدفع:** لا يوجد Stripe/اشتراك للمنتجات؛ الموجود رابط PayPal للخدمة. أي إيراد لا يُحتسب إلا من webhook دفع حقيقي.
5. **HR:** يقترح تعيينًا عند وجود 3 مهام جارية للموظف؛ لا يضيف أدوات/مهارات تلقائيًا — يحتاج اعتمادًا.

