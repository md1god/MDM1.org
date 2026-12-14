# `scripts/` — أدوات البناء والفحص

سكربتات تُشغَّل محليًا أو من GitHub Actions. لا أسرار ولا بيانات مستخدمين هنا.

## ما تم ويُستخدم فعليًا
| السكربت | الوظيفة |
|---|---|
| `office-version.js` | مصدر رقم نسخة Office الواحد: `check` / `bump` / `set`. لازم كل ملفات النسخة تتطابق. |
| `build-office-standalone.js` | يبني `office/standalone-bundle.js` من `office/standalone-*.part.js` (الملفات المجزأة هي المصدر، الحزمة ناتجة). |
| `repo_health_report.py` | يكتب `data/repo-health.json`: تنبيهات أمنية مفتوحة، فروع متقدمة على main، PRs مفتوحة، workflows فاشلة آخر 7 أيام، تذاكر المراقب المفتوحة. قراءة فقط من GitHub. |
| `asset_status_report.py` | يكتب `data/asset-status.json`: حالة المستودعات وآخر تشغيلات Actions **المكتملة** (اللقطة كل 6 ساعات فلا معنى لحالة جارية لحظة الجمع) لمركز أصول المكتب، و`worker_runs` لمراقب العامل السحابي. قراءة فقط؛ المكتب لا ينادي GitHub API من المتصفح. |
| `strip_currency_terms.py` | تنقية نسخة النشر من ألفاظ العملات. يستثني `office/app.js` و`data/asset-status.json` و`office/index.html` وعامل حواف الأمان لأن روابط فحص المواقع ومعرّفات المستودعات وأصل CSP الشبكي وظيفية: تنقيتها كانت تعيد كتابة رابط الفحص إلى mdm1.org نفسه وتحجب الاتصال بالموقع الثاني. |
| `generate-vapid-keys.mjs` | يولّد زوج مفاتيح VAPID لإشعارات Web Push؛ الخاص يُكتب خارج المستودع ولا يُطبع. |
| `send-web-push.mjs` | يرسل إشعار Web Push واحدًا لكل اشتراك محفوظ في سر `PUSH_SUBSCRIPTIONS` (يستخدمه workflow «Office Web Push»). |
| `check_workflow_yaml.py` | يرفض أي workflow فيه YAML غير صالح أو مفاتيح مكررة (GitHub يرفض المكرر ويجعل التشغيل بلا jobs). |
| `auto_fix_site.py --write` | إصلاحات الموقع الآمنة التي يشغّلها «مشرف الموقع» اليومي. |
| `site_steward.py` | فحص صحة الموقع اليومي وكتابة `data/site-steward.json`. |
| `smoke_app.js` | فحص دخان لصفحة تطبيق واحدة (Playwright/Chromium) تستخدمه بوابة الإصلاح التلقائي قبل الدمج. |
| `asset-monitor.mjs` | مراقبة أصول MDM1 والمستودعات (قراءة فقط). |

## ما ينقص / المراحل القادمة
- لا فهرس آلي للسكربتات؛ الجدول أعلاه يدوي وقد يتقادم. الخطوة المقترحة: توليده من تعليقات رأس كل ملف.
- لا اختبارات موحّدة لسكربتات Python (بعضها يُختبر عبر workflows فقط).
- سكربتات لمرة واحدة قديمة يمكن أرشفتها بعد جرد.
