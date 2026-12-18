# MDM1.org — بوابة اكتشاف رقمية عالمية ومكتب ذكاء اصطناعي

[![Live site](https://img.shields.io/badge/live-mdm1.org-f0c060?style=flat-square)](https://mdm1.org/)
[![Assistant](https://img.shields.io/badge/try-Local%20AI%20Assistant-8b6cff?style=flat-square)](https://mdm1.org/assistant/)
[![Deploy](https://github.com/md1god/MDM1.org/actions/workflows/deploy.yml/badge.svg)](https://github.com/md1god/MDM1.org/actions/workflows/deploy.yml)
[![Static site](https://img.shields.io/badge/site-static%20HTML%2FCSS%2FJS-555?style=flat-square)](https://mdm1.org/)

**** · [English](#english)

---

## نظرة عامة

MDM1.org منصة متعددة اللغات (50 لغة) لاكتشاف البرمجيات والتطبيقات والأدوات والألعاب وأفكار المشاريع، مبنية بالكامل كموقع ثابت (HTML/CSS/JS) ومنشورة عبر GitHub Pages على النطاق `mdm1.org`. بجانب الموقع يوجد تطبيقان:

| المكوّن | الوصف | الرابط |
|---|---|---|
| **المساعد الشخصي** | يعمل داخل المتصفح بدون حساب أو خادم مدفوع، ويمكنه تحميل نموذج محلي صغير عبر WebGPU عند موافقة الزائر | [/assistant/](https://mdm1.org/assistant/) |
| **المكتب (Office)** | مكتب ذكاء اصطناعي: موظفون ومهام ومحادثات، يعمل كتطبيق ويب/PWA وتتم مزامنة حالته المشفّرة مع حساب Google عبر Supabase | [/office/](https://mdm1.org/office/) |
| **العالم (World)** | بوابة روابط تفتح كل شيء داخل التطبيق (WebView)، قابلة للتثبيت كتطبيق | [/world/](https://mdm1.org/world/) |
| **الاكتشاف والفهرس** | أدوات وتطبيقات ومشاريع وفئات وصفحات مولَّدة | [/discover/](https://mdm1.org/discover/) · [/catalog/](https://mdm1.org/catalog/) |
| **الخرائط ثلاثية الأبعاد** | الجيزة ومكة (`giza3d`, `mecca3d`) | [/giza3d/](https://mdm1.org/giza3d/) · [/mecca3d/](https://mdm1.org/mecca3d/) |

## هيكل المستودع

لا تُنقل المجلدات الرئيسية: كل مجلد هو مسار عام على الموقع (`/office/`, `/world/` …) وتحمل محركات البحث والتطبيقات المثبّتة روابطها. التفاصيل الكاملة في [docs/REPO-STRUCTURE.md](docs/REPO-STRUCTURE.md).

```
/
├── index.html, hub.html, games.html, …   الصفحات الرئيسية (ويجب أن تبقى في الجذر)
├── CNAME, robots.txt, sitemap*  ملفات النطاق وSEO والتحقق (يجب أن تبقى في الجذر)
│
├── office/        تطبيق المكتب (واجهة + محرك + PWA) — انظر office/README.md
├── world/         بوابة World (PWA + عارض داخلي للروابط)
├── assistant/     المساعد الشخصي المحلي
├── discover/ catalog/ categories/ directory/ projects/ learn/ guides/   أقسام المحتوى
├── apps/ tools/   صفحات التطبيقات والأدوات
├── pages/         صفحات مشاريع مولَّدة تلقائيًا (build-pages.js)
├── languages/     نسخ مترجمة (50 لغة) — مولَّدة، لا تُعدَّل يدويًا
├── giza3d/ mecca3d/ mecca/ spatial/       الخرائط والمشاهد ثلاثية الأبعاد
├── extension-mv3/ إضافة متصفح (Manifest V3)
│
├── css/ js/ images/ audio/   الأصول المشتركة
├── data/ i18n/ i18n-tools/   بيانات وقواميس ترجمة
│
├── supabase/      مخطط قاعدة البيانات والهجرات ودوال Edge (office-relay, telegram-webhook) — لا يُنشر
├── scripts/       سكربتات البناء وSEO والأتمتة — لا تُنشر
├── tests/         اختبارات (Office، المزامنة، الإضافة، الصفحات)
├── edge/          Worker لرؤوس الأمان
├── archive/       صفحات قديمة محفوظة للمرجع — لا تُنشر
└── docs/          التوثيق — لا يُنشر
```

## التشغيل محليًا

لا توجد خطوة بناء لمعظم الصفحات:

```bash
git clone https://github.com/md1god/MDM1.org.git
cd MDM1.org
python3 -m http.server 4174
# افتح http://127.0.0.1:4174/
```

لمعاينة النسخة مع القائمة والطبقة ثلاثية الأبعاد كما تُنشر:

```bash
cp -r . /tmp/mdm1-preview && python3 scripts/inject_menu_and_card.py --root /tmp/mdm1-preview --write
cd /tmp/mdm1-preview && python3 -m http.server 4174
```

## الاختبارات

```bash
node tests/decision-policy.test.js
node tests/conversation-intelligence.test.js
node tests/autopilot-engine.test.js
node tests/office-sync-egress.test.js     # مزامنة Office: حجم الطلبات، التزامن بين جلستين، منع الحلقات
python3 tests/apply_names_test.py
```

## المناوبة الآلية وخدمة فحص الموقع

بجانب الموقع يعمل وكيل مناوبة على Cloudflare Workers بدون كمبيوتر مفتوح:

| المكوّن | الوصف | الحالة |
|---|---|---|
| **shift-agent** | Worker + D1: يجمع طلبات العمل العامة كل 4 ساعات، يصنّفها، يكتب مسودة رد صادقة بلغة الطلب، ويضع المؤهل في طابور نشر يراجعه المالك. تقرير يومي واحد على تيليجرام. | منشور على `shift-agent.dido599999.workers.dev` — انظر [shift-agent/README.md](shift-agent/README.md) |
| **فحص الموقع (Site check)** | مراقبة كل ساعة: HTTP، SSL، السرعة، قوائم الحظر + تنبيه وتقرير أسبوعي. 9$/شهر. | الصفحة `sitecheck/` — تدخل بـ PR `[hold]` قبل النشر |
| **مصنع التطبيقات والوردية** | كل 4 ساعات: لعبة جديدة ← أداة جديدة ← تحسين تطبيق، مع فيديو ترويجي آلي. كل تغيير موقع يمر بـ PR `[hold]`. | [docs/shift/README.md](docs/shift/README.md) و[docs/shift/goals.md](docs/shift/goals.md) |

لا يرسل الوكيل رسالة ولا ينشر ولا يدمج بنفسه: النشر في الطابور يحتاج جلسة متصفح للمالك، وكل تعديل على الموقع يحتاج موافقة المالك.

## النشر

**مسار نشر واحد فقط:** `.github/workflows/deploy.yml`. يفحص الجودة، يولّد صفحات الألعاب، يحقن القائمة وبطاقة المشاركة وطبقة الـ3D، ثم ينشر نسخة نظيفة (بدون `scripts/` و`supabase/` و`archive/` و`docs/`). أي workflow آخر يغيّر المحتوى يلتزم بـ `main` ثم يستدعي `deploy.yml` — لا تضف `deploy-pages` إلى غيره.

نشر دوال Supabase (`office-relay`) له workflow مستقل: `deploy-office-relay.yml`، ويطبّق الهجرات المذكورة في `scripts/apply_supabase_migrations.py` (أي هجرة جديدة يجب إضافتها هناك).

## سياسة الحجم والوسائط

حافظ على خفة المستودع والمنشور (الـ artifact الكبير يتسبب بانتهاء مهلة Pages):

- **الصوت** (`audio/`): MP3 للسرد بمعدل 128 kbps، وOpus للموسيقى بمعدل 64 kbps. لا تضف ملفات أعلى من ذلك.
- **الصور** (`images/`): PNG/JPEG محسّنة، والصور العريضة بحد أقصى 1920px عرضًا. فضّل WebP للصور الجديدة. لا تضف صورًا أكبر من ~2 ميجابايت دون حاجة.
- لا ترفع ملفات ثنائية جديدة كبيرة؛ حزم التنزيل مقسّمة في `downloads/`.
- لا تضع مفاتيح API أو أسرارًا أو بيانات مستخدمين في المستودع. مفاتيح المستخدم تُحفظ مشفّرة مرتبطة بحسابه.

## المساهمة

انظر [CONTRIBUTING.md](CONTRIBUTING.md) و[docs/REPO-STRUCTURE.md](docs/REPO-STRUCTURE.md). نرحب بإضافات الأدوات والترجمات وتحسينات إتاحة الاستخدام وتقارير الأخطاء. للثغرات الأمنية: [SECURITY.md](SECURITY.md).

## الشفافية

يعتمد النموذج المحلي على [WebLLM](https://github.com/mlc-ai/web-llm) ولا يُحمَّل إلا بموافقة الزائر. لا تضمن MDM1 كمال أي قائمة طرف ثالث أو ترتيب بحث أو كود مولَّد؛ تحقق من المخرجات المهمة قبل استخدامها في الإنتاج.

---

## English

MDM1.org is a multilingual (50 languages) discovery platform for software, apps, tools, games and project ideas — a static HTML/CSS/JS site published with GitHub Pages at `mdm1.org`. It ships with:

- **Personal assistant** (`/assistant/`): runs in the browser with no account or paid server; optionally loads a small local model over WebGPU (opt-in).
- **Office** (`/office/`): an AI office (employees, tasks, chats) delivered as a PWA. Its state is encrypted client-side and synced to the user's Google account through Supabase (`supabase/functions/office-relay`). See [office/README.md](office/README.md).
- **World** (`/world/`): an installable portal that opens every link inside an in-app viewer.
- **Discovery, catalog, 3D maps** (`giza3d`, `mecca3d`) and a Manifest V3 browser extension (`extension-mv3`).

### Layout

Top-level folders map one-to-one to public URLs (`/office/`, `/world/`, …), so they are intentionally not moved. Root files such as `CNAME`, `robots.txt`, sitemaps and verification keys must stay at the root. `languages/` is generated (do not hand-edit), `scripts/`, `supabase/`, `archive/` and `docs/` are not published. Full details: [docs/REPO-STRUCTURE.md](docs/REPO-STRUCTURE.md).

### Run locally

```bash
git clone https://github.com/md1god/MDM1.org.git && cd MDM1.org
python3 -m http.server 4174     # http://127.0.0.1:4174/
```

### Test

```bash
node tests/decision-policy.test.js
node tests/conversation-intelligence.test.js
node tests/autopilot-engine.test.js
node tests/office-sync-egress.test.js
python3 tests/apply_names_test.py
```

### Publish

Only `.github/workflows/deploy.yml` publishes the site; other workflows commit to `main` and dispatch it. Do not add `deploy-pages` elsewhere. The Office relay is deployed by `deploy-office-relay.yml`; new migrations must be added to `scripts/apply_supabase_migrations.py`.

### Shift agent and site check

A Cloudflare Worker (`shift-agent/`, D1 `shift-agent-db`) runs the unattended shift: it scouts public work requests, drafts honest replies in the request's language, queues them for the owner to post, and runs the $9/month site-check monitor (hourly HTTP/SSL/speed/blocklist checks, alerts, weekly email). It never posts or merges by itself. The GitHub Actions shift (`office-night-shift.yml`) rotates game → tool → improvement and opens `[hold]` PRs only. See [docs/shift/README.md](docs/shift/README.md).

### Size policy

Audio: MP3 narration ≤128 kbps, Opus music ≤64 kbps. Images: optimized PNG/JPEG, ≤1920 px wide, prefer WebP for new images, avoid files over ~2 MB. Never commit secrets, API keys or user data.

### Credits

Local-model support uses [WebLLM](https://github.com/mlc-ai/web-llm). Verify important generated output before production use.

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

### 2026-12-16 — وكيل المناوبة 24/7 + خدمة فحص الموقع
- **ما بُني:** `shift-agent/` (Cloudflare Worker + D1 `shift-agent-db`): جمع الطلبات، التصنيف، مسودات الرد، الطابور، تقرير تيليجرام اليومي، وخدمة فحص الموقع. الصفحة `sitecheck/` (9$/شهر) مع مخطط Schema.org.
- **حقيقة الاختبار:** 56 اختبارًا لـshift-agent تمر؛ الـWorker منشور (آخر إصدار موثّق `5e9f3028-73f3-4700-b1bd-6f9811a2fc2c`) ويجيب `/health` وأجرى جولات بحث حقيقية؛ الاشتراك في فحص الموقع مفحوص ضد الخادم الحي (201 ثم 409 للتكرار، 400 بلا موافقة، 403 لأصل غير مسموح)؛ الصفحة فُحصت في متصفح Edge حقيقي.
- **ما لم يُثبت:** المزامنة بين جهازين فعليين (اختبارات الإصدارات/التعارض تمر، لكن جهازًا واحدًا متاح هنا)، وتفعيل بريد `info@` اليدوي. إرسال البريد يعمل عبر Resend، وتيليجرام موصول، ورابط PayPal الشهري 9$ موجود (`P-2KL08273S3919471ANMRKHYY`)، وفيديو الترويج معطّل بقرار المالك (يدوي فقط بموافقة صريحة).
- **الأسرار الناقصة (أسماء فقط):** `TELEGRAM_BOT_TOKEN`، `TELEGRAM_CHAT_ID`، `TELEGRAM_WEBHOOK_SECRET`، `RESEND_API_KEY` أو ربط `SITECHECK_EMAIL`، ومفاتيح نماذج اختيارية.


## سياسة تنبيهات GitHub Actions (2026-12-18)

- سير عمل `.github/workflows/auto-fix-alerts.yml` يعمل وفق جدول مرتين يومياً أو عند التشغيل اليدوي.
- المتابعة الفورية محصورة في فشل النشر واختبارات Explorer والأمان وCodeQL على فرع `main`؛ التشغيلات الناجحة لا تشغّل وظيفة الإصلاح.
- أزيلت المتابعة العامة لعشرات الـ workflows وإشارة إغلاق PR، لتجنّب سلاسل التشغيل والإلغاء المتكررة.
- فشل Checkout أو تعطل GitHub Actions يُسجّل كفشل تشغيل، ولا يُوصف تلقائياً بأنه عيب في التطبيق. إعدادات بريد GitHub الشخصية تظل مستقلة عن هذا الملف.

### 2026-12-19 — Scout app handoff: expected safety rejections
- The `Add app (from Scout)` workflow now captures the validator and log-pipe exit codes before applying GitHub Actions fail-fast behavior.
- A clear `handed-over app rejected` safety/quality-gate result is recorded as a warning and job summary, with no page published and downstream smoke-test/deploy steps skipped.
- Unexpected validator crashes, missing output, and log-capture failures remain real CI failures. No HTML/JS, originality, or other safety gate was weakened.
