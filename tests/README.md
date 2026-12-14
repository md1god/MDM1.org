# `tests/` — الاختبارات

## كيف تشغّل
```bash
node --test tests/<file>.test.js          # اختبار Node واحد
node tests/office-ui-smoke.js            # يحتاج Playwright/Chromium
python3 -m unittest tests.test_office_ai_worker
```
القائمة المرجعية لاختبارات Office هي سطر `run: node --test` في
`.github/workflows/office-decision-policy-tests.yml` (تُشغَّل في CI عند كل تغيير على `office/**` أو `tests/office-*.test.js`).

## ما تم حديثًا (2026-12-14)
- `office-repo-report.test.js`: لقطة صحة المستودع تتحول إلى **مهمة مسودة واحدة** بموافقة، بدون تكرار لنفس اللقطة، وترفض التقارير بلا ختم زمني.
- `office-product-pipeline.test.js`: خط إنتاج المنتجات اليومي يقرأ الكتالوج الحقيقي، لا يكرر منتجًا، يتجاهل الأقدم من أسبوع، ويعرض أخطاء القراءة بدل إخفائها، وبحد أقصى 3 منتجات.
- `site-pwa.test.js`: يتحقق أن كل أيقونة في المانيفست موجودة فعلًا وبمقاسها المعلن (ربما) وأنها PNG.
- `office-self-review.test.js`: المراجعة الذاتية اليومية تفتح موافقة واحدة فقط عند وجود أعطال، لا تغيّر المهام أو الموافقات، وتتعامل مع غياب تقدير التخزين.
- المجموع المحلي بعد آخر تحديث: **189/189** ناجحة + `office-ui-smoke` ناجح.

## ما ينقص / المراحل القادمة
- سطر التشغيل لا يزال **قائمة صريحة**؛ أي ملف اختبار جديد يجب إضافته يدويًا وإلا لن يعمل في CI.
- بعض ملفات `tests/office-*.test.js` غير مربوطة بالـworkflow الرئيسي (تُدار عبر workflows أخرى أو لا تُشغَّل)؛ تحتاج جردًا: ربطها أو حذفها لو مكررة.
- لا تغطية آلية لسكربتات Python إلا `test_office_ai_worker.py`.
- اختبارات المتصفح (Playwright) منفصلة عن `node --test` وتحتاج تثبيت Chromium.
