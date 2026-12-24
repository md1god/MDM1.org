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

---

## تقرير الفحص والإصلاح والتطوير — 2026-12-24

> هذا التقرير يعرض ما تم التحقق منه فعليًا وما لم يُثبت. لم يُدفع أي شيء إلى GitHub، ولم يُنشر أي Worker أو موقع، ولم تُنفَّذ أي عملية merge أو PR في هذه الجلسة.

### 1. GitHub (المستودع وسير العمل)
- **فحص YAML:** كل ملفات workflow البالغة 63 صالحة: `py scripts/check_workflow_yaml.py` → `All 63 workflow files are valid YAML`.
- **إصلاح `auto-fix-alerts.yml`:** كانت نهاية الملف تحتوي تكرارًا مقطوعًا لخطوات Python؛ حُذف الجزء المكرر (188 سطرًا) وبقيت الخطوات الأصلية سليمة، وتمت مواءمة تعبير الاختبار في `tests/office-ai-queue-policy.test.js`. سُجّل محليًا في commit `4860385`.
- **طابور المهام:** `.github/workflows/office-task-queue-scheduled.yml` أصبح كل 15 دقيقة (`*/15 * * * *`) بدل `*/5`، وحُدّثت الأسماء والتعليقات وقائمة `office-scheduler-self-heal.yml` واختبارات `tests/office-ai-queue-policy.test.js` → **43/43 ناجحة**.
- **إصلاح اختبار MCP Gateway:** `tests/mcp-gateway.test.js` كانت توقعاته متقادمة؛ صُحّحت لتطابق `supabase/functions/office-relay/mcp-gateway.ts` → **6/6 ناجحة**.
- **فحص الأسرار (ripgrep على المستودع):** لا توجد مفاتيح حقيقية في الملفات المتتبعة؛ النتائج الوحيدة مفاتيح وهمية داخل اختبارات (`tests/office-provider-health.test.js`، `tests/office-ceo-worker.test.js`، `tests/lora-dataset.test.js`، `tests/office-egress-redaction.test.js`).
- **لم يُدفع أي شيء:** لا يوجد `gh` CLI ولا توكن GitHub، والدفع إلى `main` يُطلق نشرًا يحتاج موافقة المالك الصريحة.

### 2. التشغيل (Workers وrelay والمناوبة)
- **اختبارات Cloudflare Workers (محليًا عبر `node --test`):**
  - `shift-agent`: **60/60** — الـcrons في `wrangler.toml`: `*/15 * * * *` و`12 * * * *`؛ D1 binding `DB` → `shift-agent-db` (`e15b03d0-42f3-447e-99a4-4033893a3baa`).
  - `office-relay-worker`: **20/20** (13 اختبار relay سابق + 7 اختبارات موصلات/MCP جديدة) — D1 `office-relay-db` (`e42d5aa2-6858-4ea3-b5f0-15325ff7b082`).
  - `mdm1-mcp`: **37/37** — crons `0 9 * * *` و`15 */4 * * *`.
- **`edge/`:** `wrangler.toml` (security headers على `mdm1.org/*`) و`wrangler.ceo.toml` (cron `* * * * *`، `OFFICE_CEO_PROVIDER_MODE=mock`، موسوم صراحةً «DO NOT deploy without explicit owner approval»).
- **الأسرار:** كل الـWorkers تقرأ بيانات الاعتماد من `env`/Worker secrets فقط؛ لا مفاتيح مكتوبة في الكود.
- **Explorer bridge:** بُني `Explorer/bridge/native/safe-fs-win32.exe` عبر `node Explorer/bridge/native/build-win32.cjs` → اختبارات Explorer: **7 ناجحة، 2 متخطاة** (كانت 3 فاشلة قبل البناء).
- **غير مُثبت:** حالة النشر الحي (لا `wrangler`/`cloudflared`/`CLOUDFLARE_API_TOKEN`)، لذا لا ادعاء بأن Workers المنشورة تطابق الكود المحلي.

### 3. الطبيب (Doctor)
- **جديد:** `scripts/office_doctor.py` (8 فحوص، خروج 0/1) و`tests/office_doctor_test.py` → **10/10 OK**.
- **نتيجة التشغيل الفعلية:** `8/8 checks passed`:
  1. `check_workflow_yaml` — 63 ملف workflow.
  2. `check_task_queue_schedule` — طابور المهام كل 15 دقيقة.
  3. `check_ai_task_worker_schedule` — عامل المهام AI كل 15 دقيقة.
  4. `check_night_shift_schedule` — المناوبة الليلية كل 4 ساعات.
  5. `check_shift_agent_crons` — إيقاع 15 دقيقة + فحص موقع كل ساعة في `shift-agent`.
  6. `check_site_doctor` — تسجيل `daily-site-doctor` في `standalone-core.part.js` وربط المعالج في `standalone-api.part.js`.
  7. `check_redaction` — عامل AI يخفي مفاتيح المزودين.
  8. `check_version_consistency` — الإصدار `20261224pwa212` متسق في 10 ملفات.
- الطبيب لا يفحص الأسرار الحية ولا حالة النشر السحابي (مقصود: لا يطبع أسرارًا ولا يدّعي نجاحًا سحابيًا).

### 4. الموظفون والتكاملات (Skills/Tools)
- **تدقيق الطاقم:** 43 وكيلًا (19 أساسي + 18 QA + 7 خاص) يطابق `tests/office-agent-roster.test.js` → **17/17** مع `office-demand-scan`.
- **تلف نصي مُكتشف ومُصلح:** ثلاثة وكلاء (`demand-researcher`، `proposal-writer`، `customization-dev`) كانت حقولهم العربية (الاسم/الصورة/القسم/المسمى/الدور/المهارات) قد استُبدلت بأحرف `?`، و`connectors.json` احتوى 6 قيم `addSkills` تالفة. أُعيدت النصوص العربية الصحيحة من `fallbackAgents` في `standalone-core.part.js` مع نصوص دور/مهارات متسقة، وصُحّح `github-read` → `github:read`، ثم أُعيد الدمج بالمولّد القانوني `scripts/office-apply-connectors.py` (يضيف ملاحظة الموصلات و`addTools`/`addSkills`). `--check` الآن: **office/data.json is up to date**، وفحص السلاسل المشبوهة `????` = **0**.
- **ترقية الإصدار:** `node scripts/office-version.js bump` → `20261224pwa211` ثم `check` → متسق في 10 ملفات.
- **تقييم مستودعات مهارات خارجية (GitHub Search API، 10 استعلامات):**

| الاستعلام | أبرز مرشح | الترخيص | القرار |
|---|---|---|---|
| Agent Reach | `Panniantong/Agent-Reach` | MIT | مرجع فقط — لم يُدمج |
| UI UX Pro Max | `nextlevelbuilder/ui-ux-pro-max-skill` | MIT | مرجع فقط — لم يُدمج |
| Marketing Skills | `coreyhaines31/marketingskills` | MIT | مرجع فقط — لم يُدمج |
| Anthropic Skills | `anthropics/skills` (بلا SPDX) و`anthropics/claude-plugins-official` (Apache-2.0) | — | مرجع فقط — لم يُدمج |
| OpenClaw | `openclaw/openclaw` | MIT | مستبعد — حجم ضخم جدًا (23.8M KB) |
| MemPal | `MemPalace/mempalace` | MIT | مرجع فقط — لم يُدمج |
| Agency Agents | `msitarzewski/agency-agents` | MIT | مرجع فقط — لم يُدمج |
| Three.js | `mrdoob/three.js` | MIT | مستبعد — المكتب يستخدم WebGL 1.0 محليًا في `office/office-3d.js` بلا محرك خارجي |
| Agent Floor | لا مرشح مطابق واضح (نتائج غير ذات صلة) | — | لا اعتماد |
| n8n | `n8n-io/n8n` | NOASSERTION (fair-code) | مستبعد — منصة مستقلة وترخيص غير مفتوح |

  **سبب عدم الدمج:** سياسة الحجم تمنع استيراد مستودعات ضخمة، والمكتب يملك بالفعل نظام مهارات/موصلات أصليًا، وأي اعتماد خارجي يحتاج موافقة المالك الصريحة ومراجعة ترخيص.
- **أدوات الموقع:** `tools/index.html` تغيّر محليًا (إضافة رابط الفهرس `dir-link`) وهو ناتج مولّد `scripts/build_directory.py` ولم يُعدّل يدويًا في هذه الجلسة.

### 5. النشر (Continuous Deploy)
- **لا push، لا PR، لا merge، لا نشر** في هذه الجلسة. سير عمل النشر تبقى `workflow_dispatch`/يدوية.
- **نشر Cloudflare/Supabase متوقف** لغياب: `CLOUDFLARE_API_TOKEN`، `wrangler`/`cloudflared`، وأسرار الـWorkers (`OFFICE_AI_WORKER_SECRET`، `OFFICE_QUEUE_SECRET`، `OFFICE_RELAY_SECRET/URL`، مفاتيح المزودين).
- **الطابور fail-closed** ما لم تُضبط `OFFICE_QUEUE_AUTO_RUN_ENABLED=true` وأسرار relay.
- التغييرات كلها محلية: commit `4860385` + تغييرات هذه الجلسة (commit محلي لاحق، بلا دفع).

### 6. النواقص (ما لم يُثبت / يحتاج متابعة)
- **مجموعة Node الكاملة:** شُغّلت مرة كاملة (`node --test`) وانتهت بفشلين فقط في `Explorer/research/test/browser-ui.test.js` (`sync panel opens` و`light appearance`)؛ إعادة تشغيلهما مستقلين أعطت **2/2 ناجح** (27.1s و1.9s)، وتشغيل الملف كاملًا منفردًا تجاوز 90s بسبب بطء/تنافس بيئي. لم تكتمل إعادة تشغيل نظيفة كاملة للمجموعة، لذا لا يُدّعى نجاح كامل ولا يُنسب الفشل لعيب مؤكد.
- **إصلاحات بيئة الاختبار (محليًا):**
  - `atlas`: `npm.cmd ci` → 471 حزمة مثبتة، اختبارات app-data + gate-identity **49/49**.
  - Deno 2.9.10 محلي: `deno test --allow-env` → **28 ناجح، 0 فاشل، 1 متجاهل**؛ واختبارات Deno-only الملفوفة بـ`Deno` guard تمر تحت Node بصفر اختبارات.
  - Playwright 1.55.0 + Chromium headless shell: `world/tests/pwa-browser.test.mjs` → **5/5**.
  - `tests/explorer-menu-csp.test.js`: يكتشف Python عبر `PYTHON`/`python3`/`python`/`py` ويمرر الحمولة عبر stdin → **7/7**.
  - Explorer: **7 ناجح، 2 متخطى** (بعد بناء `safe-fs-win32.exe`).
- **اختبارات Python:** `py -m unittest discover -s tests -p "*_test.py"` → **67/67 OK**؛ و`test_*.py` → **30/30 OK**؛ `office_doctor_test.py` → **10/10 OK**.
- **غير مُثبت:** حالة النشر الحي بعد التغييرات المحلية، اختبار متصفح حي للموصلات، أي نشر أو دفع.
- **بيانات قديمة متروكة:** 4 وكلاء بلا `level`/`rankTitle` (`ai-trainer`، `executive-assistant`، `hr-manager`، `marketing-lead`) — موجودة مسبقًا ولم تُغيَّر.
- **قرارات تنتظر المالك:** الموافقة على push/PR/merge، نشر Cloudflare/Supabase، اعتماد أي مستودع مهارات خارجي، وضبط أسرار الـWorkers.

### 7. الموصلات (2026-12-24 — «اربط كل موصلات المكتب»)
- **ما كان قائمًا فعليًا:** الموصلات الستة في `office/connectors.json` كلها `needs_setup`. Worker الحي `office-relay.dido599999.workers.dev` كان يعيد **501** لكل إجراءات الموصلات وMCP (`NOT_PORTED`)، و`connector_accounts`/`mcp_servers_list` يعيدان قوائم فارغة، ولا توجد جداول موصلات في D1 (`0001_init.sql` فقط). Edge Function `office-relay` غير منشورة (404)، و`office-auth.js` يجرّد `provider_token`، ولا يوجد كود Google API أو GitHub API، ولا أسرار موصلات على Worker (تحقق من لوحتي Cloudflare وSupabase).
- **ما نُفّذ محليًا (غير منشور):**
  - `office-relay-worker/src/connectors.js`: نقل موصلات Meta/Telegram + إضافة Google Workspace (Sheets/Calendar/Gmail — قراءة فقط بـOAuth، تخزين AES-256-GCM، تجديد تلقائي) وGitHub (Fine-grained PAT يُتحقق عبر `/user` ويُخزَّن مشفّرًا؛ القراءة فقط عبر `/user/repos` و`pulls`/`issues`/`contents` مع منع `..`). النشر يتطلب موافقة صريحة + إيصال موقّع HMAC + حماية intent لمرة واحدة + حد يومي.
  - `office-relay-worker/src/mcp.js`: نقل بوابة MCP (قائمة سماح https فقط، رفض العناوين المحلية/الخاصة، أدوات القراءة افتراضيًا، أي أداة كتابة/إرسال/غير معروفة تتطلب `approved === true`، تنقية المخرجات من الأسرار ووسمها `untrusted`).
  - `office-relay-worker/migrations/0002_connectors.sql`: جداول `office_connected_accounts` و`office_connector_oauth_states` و`office_connector_publications` على D1.
  - `office-relay-worker/src/index.js`: توجيه إجراءات الموصلات وMCP ومساري `/oauth/meta/callback` و`/oauth/google/callback`؛ إزالة إجراءات الموصلات من `NOT_PORTED`.
  - `office/standalone-ui.part.js`: زر ربط Google يبدأ `connector_google_start` بعد تسجيل الدخول؛ إدخال وربط GitHub؛ اختبار قراءة Calendar؛ حالة خوادم MCP؛ تحديث نصوص الكروت. `office/connectors.json`: تحديث `auth`/`setupSteps` فقط (كل الحالات بقيت `needs_setup`، و`office-apply-connectors.py --check` → `up to date`).
  - `.github/workflows/deploy-cloudflare-workers.yml`: تمرير أسرار الموصلات الاختيارية إلى Worker عبر stdin دون طباعتها (OFFICE_CONNECTOR_OWNER_USER_ID، OFFICE_CONNECTOR_ENCRYPTION_KEY، OFFICE_APPROVAL_SIGNING_SECRET، TELEGRAM_BOT_TOKEN، OFFICE_TELEGRAM_BOT_USER_ID، META_APP_ID/SECRET/REDIRECT_URI، GOOGLE_CLIENT_ID/SECRET/REDIRECT_URI، OFFICE_MCP_ALLOWLIST)؛ `OFFICE_MCP_TOKEN_*` تُضبط من لوحة Cloudflare.
  - الإصدار: `20261224pwa212` متسق في 10 ملفات، والـbundle مطابق للمصادر.
- **اختبارات هذه التغييرات:** `office-relay-worker` → **20/20**؛ `tests/office-connector-wiring.test.js` + official-connectors + social-growth-wiring + agent-roster + relay-deploy-workflow → **40/40**؛ YAML 63/63؛ `office_doctor.py` → **8/8**؛ `office-version.js check` متسق؛ `build-office-standalone.js --check` OK.
- **لماذا لم تُربط حيًا بعد (يتطلب المالك):**
  1. **موافقة صريحة على النشر**: دفع `main` يشغّل نشر الموقع؛ نشر Worker يحتاج `workflow_dispatch` لـ`deploy-cloudflare-workers.yml` مع `CLOUDFLARE_API_TOKEN` غير المتاح من الجلسة، ثم `wrangler d1 migrations apply office-relay-db --remote`.
  2. **Google Cloud**: عميل OAuth جديد أو إضافة redirect URI `https://office-relay.dido599999.workers.dev/oauth/google/callback` وتفعيل scopes: `spreadsheets.readonly`، `calendar.readonly`، `gmail.readonly`، ثم ضبط `GOOGLE_CLIENT_ID` و`GOOGLE_CLIENT_SECRET` على Worker.
  3. **Telegram**: `TELEGRAM_BOT_TOKEN` و`OFFICE_TELEGRAM_BOT_USER_ID` (واسم البوت في `office-config.js`) ثم إضافة البوت مسؤولًا في القناة/المجموعة.
  4. **GitHub**: Fine-grained PAT بصلاحية قراءة فقط يُدخل من لوحة الربط بعد النشر.
  5. **MCP**: `OFFICE_MCP_ALLOWLIST` (JSON بالاسم والرابط https) و`OFFICE_MCP_TOKEN_*` لكل خادم.
  6. **مفاتيح التشفير**: `OFFICE_CONNECTOR_ENCRYPTION_KEY` (32 بايت base64) و`OFFICE_APPROVAL_SIGNING_SECRET` على Worker.
  - بعد ذلك تُربط الحسابات فعليًا وتُختبر قراءةً، وعندها فقط تُحدَّث حالة كل موصل من `needs_setup` إلى `enabled` مع دليل حي.
