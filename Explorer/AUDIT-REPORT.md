# تقرير تدقيق مستكشف Explorer

- التاريخ: 2026-12-10
- الـ commit المفحوص: `3223374` على `main`
- طريقة الفحص: استنساخ المستودع وتشغيل الأوامر فعليًا في بيئة Linux بلا متصفح.

> هذا التقرير يسجّل ما تحقق منه فعلًا وما لم يُختبر. لا يُعدّ مراجعة كاملة سطرًا بسطر.

## نتائج الأوامر الفعلية

| الأمر | النتيجة |
|---|---|
| `npm ci` / `npm install` | نجح |
| `npm run check` | نجح (Boot JS: 829170 بايت في 42 سكربتًا، الميزانية 900000) |
| `npm run build` | نجح (تحقق من النسخة الثابتة، لا يوجد bundler) |
| `npm test` / `npm run test:all` | 410 اختبارًا: 397 ناجحًا، 0 فاشل، 13 متخطّى |
| `npm audit` | 0 ثغرات |

## فحوص أمنية (بحث بالأنماط وعيّنات، لا مراجعة شاملة)

- لا يوجد `eval` ولا `new Function` ولا `document.write` في مصدر Explorer (باستثناء `vendor/` وملفات `standalone*` المولّدة).
- كل `postMessage` المنفّذ في المصدر موجود في `cpu-engine-worker.js` (قناة بين الصفحة والعامل).
- مواضع `innerHTML` في `app.js` و`research/mufassir.js` التي فُحصت تمرّر القيم الديناميكية عبر `esc()`. بقي سطر واحد (`app.js` قرب السطر 1128) يدمج أرقامًا قادمة من `/api/selftest` دون تهريب، وهي أرقام فقط.
- جسر الملفات المحلي `bridge/mufassir-bridge.js`: يستمع على `127.0.0.1`، ويرفض مرور `..` وروابط symlink بفحص `lstat` و`realpath`، ويقارن التوكن بـ `crypto.timingSafeEqual`، ويحدّد CORS بقائمة أصول، ويطبع التوكن مرة واحدة في الطرفية المحلية فقط.
- مفاتيح المزودين وتوكن الجسر تُخزَّن مشفّرة في IndexedDB (`research/secrets.js`).
- CSP في `index.html` تقصر `script-src` على `'self'` و`cdn.jsdelivr.net`.

## اتساق الأصول وPWA

- كل الملفات المذكورة في قوائم `sw.js` (100 مدخل) موجودة.
- إصدار `sw.js` يطابق ملف `VERSION` (`20261210pwa228`).
- كل مراجع `index.html` المحلية موجودة.
- `scripts-check.js` يقارن `standalone.js` و`standalone-bundle.js` بمولّدهما `scripts/build-office-standalone.js`.

## GitHub Actions

- `explorer-ui.yml`: صلاحيات قراءة فقط، actions مثبّتة بـ SHA، يشغّل `npm audit` و`npm run test:all` و`npm run test:ui`.
- `deploy.yml` و`repo-security-tests.yml` و`deploy-office-relay.yml`: صلاحيات محدودة وactions مثبّتة بـ SHA.

## مشكلات متبقية

1. **`deploy.yml` ينشر دون اختبارات Explorer** (أولوية P1). المقترح إضافة خطوة بعد `Checkout Repository`:
   ```yaml
   - name: Gate publishing on Explorer checks and tests
     working-directory: Explorer
     run: |
       npm ci --no-audit --no-fund
       npm run test:all
   ```
   اختُبرت محليًا لكنها لم تُرفع لأن صلاحية التكامل المستخدم لا تسمح بتعديل `.github/workflows`.
2. **تحميل خارجي من jsDelivr** (أولوية P2): `cpu-engine-worker.js` و`office-config.js` و`standalone-model.part.js` تحمّل `@mlc-ai/web-llm` بلا تثبيت إصدار، و`@huggingface/transformers` مثبّتة على 3.8.1. الاستخدام اختياري (نماذج محلية)، لكن تثبيت الإصدار يقلل خطر سلسلة التوريد. لم يُغيَّر لأن تحميل النموذج لا يمكن اختباره بلا متصفح.
3. **هامش ميزانية الإقلاع**: Boot JS ارتفع من 719 KB إلى 829 KB؛ الهامش المتبقي نحو 71 KB من 900 KB.

## لم يُختبر

- `npm run test:ui` (Playwright) وكل اختبارات المتصفح الفعلية: PWA، Offline، تحديث Service Worker، الجوال، RTL.
- حالة آخر تشغيلات GitHub Actions.
- المراجعة التفصيلية لكل ملف سطرًا بسطر، واختبار الوظائف البحثية والاستشهادات القرآنية يدويًا.
- بقية الـ workflows غير الثلاثة المذكورة.
