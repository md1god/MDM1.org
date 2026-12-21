# Shift agent (Cloudflare Worker + D1)

عامل Cloudflare يعمل بلا كمبيوتر مفتوح: يستيقظ كل 15 دقيقة؛ البحث عن الفرص كل 4 ساعات، وفحص المواقع كل ساعة، وفحص الموصلات كل 6 ساعات. يكتب مسودات، وكل رد عام يبدأ في needs_owner ولا يدخل طابور النشر إلا بعد موافقة المالك.

- Worker: `shift-agent`
- D1: `shift-agent-db` (`e15b03d0-42f3-447e-99a4-4033893a3baa`)
- الملفات: `src/index.js` (التوجيه والـcron والبريد الوارد)، `src/scout.js` (البحث والتصنيف)،
  `src/sources.js` (المصادر)، `src/sitecheck.js` (خدمة فحص الموقع)، `src/email.js` (تحليل/تصنيف/مسودات الإيميل)،
  `src/health.js` (فحص الموصلات كل 6 ساعات)،
  `src/ai.js` (تبديل مزودي النماذج)، `src/telegram.js` (التقرير والأزرار ونقلا الإرسال).

## النشر الحي (آخر تحقق: 2026-12-18)

- الإصدار المفعّل: `966d6bd7-b81d-43a4-89e6-f133a302a533` (100% من الترافيك، بواسطة `wrangler@4.176.0`).
- الاختبارات المحلية: 57 اختبارًا (`node --test tests/*.test.js`).
- Reddit: عند 403/429 يُسأل مرة واحدة فقط ويُعلن `reddit unavailable` بدل تكرار المحاولة لكل subreddit.
  `GET /health`: مؤشرات جاهزية الخدمة فقط؛ لا يعرض محتوى البريد أو العملاء.
  `GET /public-summary`: أعداد إجمالية وآخر جولة بحث وحالة الموصلات فقط؛ لا يعيد نصوص العملاء أو عناوين البريد أو روابط الفرص.
- فحص `health` بسر الإدارة (السر لا يُطبع): `email_sending=ok — Resend configured`،
  `github=ok — repository API HTTP 200`، `paypal=ok — payment link HTTP 200`،
  `telegram=ok — bot answers via notify`، `relay=ok`.
- اختبار `email_test` من `forwarding-noreply@google.com` بنصّ تأكيد تحويل Gmail الفعلي:
  `category=security`, `drafted=false`, `notified=true` — أي رسالة روبوت/أمان لا تصل إلى طابور الردود.
  التنبيه للإدارة وحده؛ ولا يُرسل رد للعميل قبل موافقتك.

## الجدولة

مشغّل واحد فقط `*/15 * * * *` لأن خطة Workers المجانية تسمح بـ5 مشغلات لكل حساب؛
التوزيع داخل الـWorker حسب توقيت UTC:

| التوقيت (UTC) | ماذا يفعل |
| --- | --- |
| كل 4 ساعات عند الدقيقة 00 | جولة بحث + مسودات + طابور |
| كل ساعة عند الدقيقة 12 | فحص كل المواقع المشتركة + تنبيهات |
| كل 6 ساعات عند الدقيقة 30 | فحص صحة الموصلات (+ إيقاظ Space إن ضُبط) |
| 09:00 يوميًا | تقرير واحد على تيليجرام مع 3 قرارات كحد أقصى |
| 08:00 كل اثنين | تقارير أسبوعية للمشتركين |

## المصادر

| المصدر | الحالة |
| --- | --- |
| Hacker News (Algolia) | يعمل بلا مفتاح |
| GitHub bounties | يعمل بلا مفتاح (حد 10 طلبات/دقيقة) |
| Freelancer.com API | يعمل بلا مفتاح |
| Codeur.com | HTML عام |
| PeoplePerHour | HTML عام |
| ForoBeta | RSS عام |
| Reddit | غالبًا 403 من مراكز البيانات؛ يُسجَّل الفشل بصراحة |
| Workana | يرفض الطلبات من الخادم (403)؛ يبقى عبر المتصفح فقط |

كل مصدر معزول: فشل واحد لا يوقف الجولة. لا يُخترع طلب ولا يُنشر نص من الصفحة
كأنه تعليمات.

## سياسة الرد

- الرد بلغة الطلب (ar/en/es/fr/de/pt)، قصير، يذكر التشخيص من **49 USD**
  ورابط `https://mdm1.org/services/`.
- ممنوع تأليف خبرة أو معرض أعمال أو ضمانات أو أرقام. حارس النص يرفض
  `portfolio` و`X years of experience` و`100%` والبريد والهاتف.
- إن فشل النموذج يُستخدم قالب مكتوب مسبقًا (لا يوقف الجولة).
- لا يوجد نشر تلقائي: كل رد عام يبدأ بحالة `needs_owner` ويظهر في تقرير تيليجرام بزر «موافقة / تخطي».
- زر «موافقة» وحده ينقل رد ForoBeta إلى طابور التنفيذ؛ «تخطي» يغلقه.
- منفّذ المتصفح يدوي فقط من GitHub Actions، ويشترط `owner_approved=true`؛
  ويمكن تشغيل `dry_run=true` لمعاينة الطابور دون نشر.
- الحد الأقصى **5 ردود معتمدة يوميًا**، ويُفحص عند الموافقة؛ لا يتكرر الرد على نفس الموضوع.
- ميزانية > 200 USD، أو KYC/اختبار غير مدفوع/NDA → `needs_owner` مع مسودة.
- الدفع المسبق أو العضوية المدفوعة أو «المراجعة تستغرق أيامًا» → تُتجاهل.

## الطابور والمنفّذ

```bash
# كل المسارات الإدارية تحتاج الهيدر x-shift-secret
curl -X POST https://shift-agent.dido599999.workers.dev/agent/queue \
  -H "content-type: application/json" -H "x-shift-secret: $SHIFT_AGENT_SECRET" \
  -d '{"action":"queue","limit":10}'
```

- `queue` → يعيد فقط ردود ForoBeta التي وافق عليها المالك وأصبحت `queued`.
- `reply_done` → `{action,id,status:"posted"|"failed",url,detail}`؛ لا يعمل المنفّذ تلقائيًا.
- `decision` → `{action,id,decision:"approve"|"skip"}`.
- `run` → جولة بحث الآن.
- `summary` → الأرقام، آخر الجولات، وأسماء الأسرار الناقصة (أسماء فقط).
- `daily` → إرسال تقرير تيليجرام الآن.
- `site_tick` → فحص المواقع الآن.

المنفّذ في المتصفح يجب أن يتحقق أن الموضوع لم يُرد عليه، يملأ محرر ForoBeta،
ثم يرسل `reply_done`. لا يرسل Worker أي رسالة بنفسه.

## خدمة «فحص الموقع» — 9 USD/شهر

- `POST /sitecheck/subscribe` `{url,email,consent:true}` → token + بريد تأكيد.
- `GET /sitecheck/verify?token=...` → تفعيل.
- `GET /sitecheck/status?token=...` → آخر 7 فحوصات.
- كل ساعة: HTTP، HTTPS، زمن الاستجابة، انتهاء SSL (Cert Spotter)، وقوائم
  الحظر (Cloudflare Families DoH). تنبيه بعد فشلين متتاليين فقط (لا إنذارات كاذبة).
- تقرير أسبوعي بالبريد، وحد 20 اشتراكًا/يوم/IP.
- رابط الاشتراك الشهري 9 USD جاهز ويعمل (فحص `paypal=ok` أعلاه):
  `https://www.paypal.com/webapps/billing/plans/subscribe?plan_id=P-2KL08273S3919471ANMRKHYY`
  (الخطة `P-2KL08273S3919471ANMRKHYY`). الصفحة تنشر زر الدفع بعد ضبط
  `SITECHECK_PAYPAL_URL`؛ لا يُستخدم رابط 49 USD الخاصة بالخدمة العامة هنا.

## بريد العملاء الوارد (`info@mdm1.org`)

- قاعدة Email Routing: `info@mdm1.org` → Worker `shift-agent` (handler `email`).
- الـWorker **يُحوّل نسخة أولًا** إلى `dido599999@gmail.com` (نفس التسليم السابق
  حرفيًا، عبر `EMAIL_FORWARD_TO`) ثم يعالج: تحليل MIME، تصنيف
  (عميل محتمل / رد على عرض / إشعار منصة / نشرة تُتجاهل / أمني)،
  وحجب أكواد التحقق والأرقام الطويلة من أي نص مخزّن.
- يُخزَّن في D1 (`agent_emails`) مقتطف قصير أحمر (≤300 حرف) + المسودة فقط —
  لا مرفقات ولا أجسام كاملة. الرسائل الأمنية تُخزَّن بلا جسم أصلًا وتنبّه فورًا.
- المسودة (نموذج أو قالب صادق، 49 USD + رابط الخدمة) تصل تيليجرام مع زري
  «إرسال الرد / تخطي». **لا يُرسل شيء قبل موافقتك**؛ الاستثناء الوحيد بريد
  تأكيد اشتراك فحص الموقع للعميل نفسه. الموافقة ترسل عبر Resend من
  `info@mdm1.org` (نطاق موثّق DKIM/SPF في Cloudflare DNS).
- إرسال Cloudflare المجاني لا يسمح إلا لعناوين موثّقة، لذا Resend هو المسار
  للإرسال الحر — موثّق ومنشور منذ 2026-12-16.
- اختبار ذاتي بلا إرسال: `email_test` بنفس خط الأنابيب (سر الإدارة مطلوب).

## تيليجرام (نقلان، بوت واحد)

- مباشر: `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` على shift-agent.
- أو عبر جسر `mdm1-mcp`: `POST /notify` بسرّ `MDM1_NOTIFY_SECRET` مشترك،
  عبر Service Binding ‏`MDM1_NOTIFY` (جلب workers.dev من Worker آخر قد يرجع 404).
- كل طلبات JSON تُرسل `application/json; charset=utf-8` صراحة (إصلاح `???`).
- Webhook البوت مضبوط على `shift-agent/telegram/webhook` بسرّ
  `TELEGRAM_WEBHOOK_SECRET`، فتعمل أزرار الموافقة/التخطي فعليًا.

## فحص صحة الموصلات (كل 6 ساعات)

`src/health.js` يفحص: Telegram، البريد الوارد/الصادر، Supabase، Relay
المزامنة، PayPal، GitHub، D1، الذكاء الاصطناعي، وSpace المتصفح. الفشل
يُنبّه **مرة واحدة لكل حادثة** (انتقال سليم→معطّل) بالاسم والسبب والخطوة،
والشفاء يُنبّه مرة أيضًا. vidIQ بلا API عام: «معلومة» دائمًا ولا تنبيه كاذب.
النتيجة تُحفظ في `agent_health` وتُقرأ بـ `health` / `health_tick`.

## ما يعمل خادميًا 24/7 وما يحتاج متصفحًا

| الوظيفة | خادمي بلا جهازك | يحتاج متصفح/جلسة |
| --- | --- | --- |
| بحث الفرص + مسودات + طابور | ✅ Worker cron | — |
| استقبال/تصنيف الإيميل + مسودة + موافقة تيليجرام | ✅ Email Worker | — |
| إرسال الرد بعد موافقتك | ✅ Resend من النطاق | — |
| فحص الموقع + تقارير | ✅ Worker cron | — |
| فحص صحة الموصلات | ✅ كل 6 ساعات | — |
| نشر رد ForoBeta | — | يدوي فقط بعد موافقة المالك وتشغيل Workflow صريح |

**Hugging Face Spaces:** وثائق HF الحالية تقول إن إنشاء Space حسابي جديد
(Gradio/Docker) يتطلب خطة مدفوعة؛ المجاني للجديد Static فقط. لذلك لم يُبنَ
Space. البديل المجاني المبني فعلًا: `.github/workflows/forum-executor.yml`
(Playwright على عدّاءات GitHub المجانية للمستودع العام) يدوي فقط؛ يشترط
`owner_approved=true`، ويتيح `dry_run=true` للمعاينة بلا نشر. يستخدم جلسة
`FOROBETA_STORAGE_STATE_B64` (تصديرها بـ `scripts/make_storage_state.py`).

## الأسرار (أسماء فقط، تُضبط تفاعليًا)

مضبوطة حاليًا على الـWorker: `SHIFT_AGENT_SECRET`، `MDM1_NOTIFY_SECRET`،
`TELEGRAM_WEBHOOK_SECRET`، `RESEND_API_KEY`. الباقي اختياري:

```bash
npx wrangler secret put SHIFT_AGENT_SECRET
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
# اختيارية (التبديل التلقائي عند نفاد الحصة):
npx wrangler secret put GROQ_API_KEY
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put CEREBRAS_API_KEY
npx wrangler secret put MISTRAL_API_KEY
npx wrangler secret put OPENROUTER_API_KEY
npx wrangler secret put GITHUB_MODELS_TOKEN
# بريد: إما ربط Cloudflare Email Routing (SITECHECK_EMAIL) أو:
npx wrangler secret put RESEND_API_KEY
```

لا تُكتب أي قيمة في المستودع ولا في السجل. `AI_ORDER` في `wrangler.toml`
يحدد الترتيب؛ Workers AI يعمل عبر binding `AI` بلا مفتاح.

### Webhook

```bash
curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  -d "url=https://shift-agent.dido599999.workers.dev/telegram/webhook" \
  -d "secret_token=$TELEGRAM_WEBHOOK_SECRET"
```

## التشغيل والنشر

- اختبارات العامل: `npm --prefix shift-agent test`.
- النشر التلقائي عند تعديل `shift-agent/**` عبر `.github/workflows/deploy-cloudflare-workers.yml`.
- يلزم ضبط Actions secret باسم `CLOUDFLARE_API_TOKEN` وActions variable باسم `CLOUDFLARE_ACCOUNT_ID`؛ إن غاب أحدهما يتخطى النشر ويظهر السبب بوضوح.
- النشر اليدوي الاحتياطي: `npx wrangler d1 migrations apply shift-agent-db --remote && npx wrangler deploy` من مجلد `shift-agent`.

## ما ينقص بصراحة

- تيليجرام يعمل عبر جسر mdm1-mcp (لا توكن مباشر على shift-agent — غير لازم).
- الإرسال يعمل عبر Resend (موثّق). إرسال Cloudflare المجاني مقيد بالعناوين الموثّقة.
- فلتر Gmail (تحويل رسائل المنصات إلى info@) **غير مفعّل**: إضافة info@ كعنوان
  تحويل في Gmail تحتاج تحقق Google الآمن (نافذة منبثقة) — خطوات يدوية في تقرير التسليم.
- رابط PayPal الشهري 9 USD موجود ومُختبر (انظر أعلى الملف)؛ زر الصفحة يعتمد على ضبط `SITECHECK_PAYPAL_URL`.
- Workana/Reddit قد يرفضان قراءة الخادم؛ الحل عبر المتصفح وليس Worker.
- نشر ForoBeta يحتاج جلسة: صدّرها مرة (`scripts/make_storage_state.py`) وضعها سرّ Actions.
- لا يوجد نشر تلقائي: يلزم زر موافقة المالك ثم تشغيل Workflow يدوي مع `owner_approved=true`.
