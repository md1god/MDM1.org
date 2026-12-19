# `.github/workflows/` — أتمتة GitHub

56 ملف workflow. القاعدة: **أي تعديل هنا يمر أولًا على `python3 scripts/check_workflow_yaml.py`** (يرفض YAML غير صالح أو مفاتيح مكررة، وهي الحالة التي تجعل GitHub يشغّل الملف بصفر jobs).

## العائلات
| العائلة | أمثلة | الحالة |
|---|---|---|
| النشر | `deploy.yml` | يعمل |
| اختبارات الموقع | `office-decision-policy-tests.yml`, `office-ui-smoke.yml`, `office-cpu-engine.yml`, `site-pwa-tests.yml`, `world-pwa-check.yml`, `repo-security-tests.yml` | تعمل |
| فحص YAML | `workflow-yaml-check.yml` | جديد 2026-12-14 |
| Office خلفية | `office-task-queue*`, `office-ai-task-worker*`, `office-shift.yml`, `office-scheduler-self-heal.yml` | تعمل ضمن حدود الخطة |
| المراقبة | `github-repository-monitor.yml`, `office-asset-monitor.yml` | قراءة فقط؛ المراقب يعيد التقييم الآن عند انتهاء أي تشغيل CI على main |
| الإصلاح التلقائي | `auto-fix-alerts.yml` | يصلح CodeQL وفشل main المدرج، ويمرّر للبشر ما يحتاج قرارًا |
| المراقبة اليومية | `site-steward.yml` | إصلاحات آمنة + تقرير |
| تقارير أسبوعية | `repo-health-weekly.yml` | جديد 2026-12-14؛ يكتب `data/repo-health.json` فقط |
| حالة الأصول | `asset-status.yml` | كل 6 ساعات؛ يكتب `data/asset-status.json` فقط (قراءة فقط من GitHub) |
| إشعارات الخلفية | `office-web-push.yml` | يوميًا أو يدويًا؛ يرسل Web Push من أسرار المستودع |
| ترويج ومحتوى | `daily-promo.yml`, `academy-generate.yml`, `generate-pages.yml`, ... | تعمل |

## قواعد مستفادة
- `workflow_run` يجب أن يذكر الاسم الحرفي للـworkflow (مع الإيموجي إن وجد).
- `env` لا ينتقل بين steps: كل خطوة تحتاج متغيراتها بنفسها.
- الدفع باستخدام `GITHUB_TOKEN` لا يطلق workflows أخرى؛ إن احتجت النشر بعد الدفع استدعِه صراحة (`gh workflow run deploy.yml`).
- `git rebase` على ملفات **مولّدة** يسبب تعارضات؛ أعد التوليد على أحدث main بدلًا من الدمج.

## ما ينقص / المراحل القادمة
- إشعارات فشل Actions تصل للمالك بالبريد افتراضيًا؛ لا توجد لوحة مركزية موحّدة لحالة كل الـworkflows.
- بعض الـworkflows القديمة قد تكون مكررة أو معطلة؛ تحتاج جردًا.
- لا فحص دوري (scheduled) لتنظيف الفروع المدموجة؛ الحذف يحتاج موافقة المالك.


### GitHub Repository Monitor — duplicate-run control

- The monitor runs on its 30-minute schedule or manual dispatch. It no longer starts separately for Push, CodeQL, and Pages completion events, which could create several monitor runs for the same commit and cancel one another.
- This reduces redundant Actions activity without disabling failure checks: the monitor still inspects recent workflow results on its scheduled run, and can be started manually when an immediate check is needed.


### تقليل تشغيلات الإصلاح التلقائي وإظهار الفشل الحقيقي — 2026-12-19

- أزيل مشغّل `workflow_run` من `auto-fix-alerts.yml`؛ لأن كل نجاح أو فشل من عدة workflows كان ينشئ تشغيلًا إضافيًا، ومع التوازي ظهرت تشغيلات ملغاة أو متخطاة بلا فائدة. بقي الفحص المجدول مرتين يومياً والتشغيل اليدوي.
- أزيل `continue-on-error` من خطوة الوكيل، وأضيف `pipefail` حتى لا يخفي تمرير المخرجات فشل الوكيل.
- أزيل تجاهل نتيجة أمر التحقق من الاختبارات. إذا فشل الوكيل أو التحقق، لا يُفتح PR ولا يحدث دمج، وتظهر نتيجة الفشل في ملخص التشغيل.
