# جرد البصمات والمعرّفات الدائمة

تاريخ الفحص: 2026-12-03  
النطاق: كل ملفات `.html` و`.js` في المستودع (بما فيها `apps/` و`tools/` و`office/` و`games.html` وقوالب التوليد).

## 1. بصمات Canvas

لا يوجد أي جمع لبصمة Canvas وإرسالها خارج الجهاز. كل استخدامات `toDataURL` و`getImageData` وجدت في تطبيقات التحرير والضغط والمعالجة المحلية، مثل:

- `apps/photo-editor-pro.html`, `apps/photo-forge-studio.html`, `apps/reversible-photo-editor.html`, `apps/pixel-layers-editor.html`
- `apps/khafeef-image-compressor.html`, `apps/image-format-converter.html`, `apps/negative-film-to-positive-converter.html`
- `apps/screen-step-documenter.html`, `apps/virtual-retro-workbench.html`, `apps/comic-bubble-rewriter.html`

هذه التطبيقات تعالج صورة اختارها المستخدم وتُخرج النتيجة كملف تنزيل. لا تُحوَّل نتيجة `toDataURL` إلى تجزئة (hash) ولا تُرسل إلى أي خادم. التطبيق الوحيد الذي يحسب «بصمة» من Canvas هو `apps/event-lens-local.html`، وهي بصمة تشابه بين صور أحداث محلية لمطابقة الأحداث المتشابهة داخل المتصفح فقط.

## 2. AudioContext / OfflineAudioContext

كل الاستخدامات لتشغيل الصوت أو تحليله محلياً:

- `tools/audio-to-midi-notes.html`, `apps/wave-slice-mix.html`, `apps/vocal-free-studio.html`
- `apps/noise-focus-mixer.html`, `apps/retro-audio-deck.html`, `apps/quiet-reader-view.html`
- `apps/timeline-video-editor.html`, `apps/miqass-local-clipper.html`

لا يوجد توليد إشارة ثابتة (oscillator) ثم تجزئتها لاستخراج بصمة جهاز، ولا تُرسل أي بيانات صوتية.

## 3. navigator.plugins / userAgentData / WebGL renderer

- `navigator.userAgentData`: **صفر** استخدام.
- `navigator.plugins`: **صفر** استخدام.
- `WEBGL_debug_renderer_info` أو `UNMASKED_RENDERER_WEBGL`: **صفر** استخدام.

مكتبات الطرف الثالث المحلية (`giza3d/vendor/three.module.js` و`mecca/vendor/maplibre-gl.js`) تقرأ قدرات الرسم اللازمة للعمل، لكنها لا تجمعها ولا ترسلها إلى أي جهة.

## 4. المعرّفات العشوائية الدائمة

### ما وُجد وأُصلح

| المعرّف | المكان | ما كان يحدث | الإصلاح |
|---|---|---|---|
| `mdm1_cid` | `js/ads.js` | UUID دائم في `localStorage`، يُرسل إلى Supabase في `report_ad` عند الإبلاغ عن إعلان | أصبح في `sessionStorage` فقط (يموت مع التبويب)، ويُحذف المفتاح القديم من `localStorage` عند أول استخدام |

### ما بقي ومبرّره

- رمز حذف الإعلان في `js/ads.js`: UUID عشوائي **لكل إعلان** يُخزَّن مع الإعلان ليستطيع صاحبه حذفه لاحقاً. ليس معرّف تتبّع، ولا يُعاد استخدامه بين الإعلانات.
- مفاتيح التطبيقات المحلية (مثل `office.ui.v1` و`mdm1_my_ads` وبيانات الأدوات): تبقى في `localStorage` ولا تُرسل إلى أي جهة إلا إذا ضبط المستخدم مزامنة/relay بنفسه.
- جلسة Supabase (عند تسجيل الدخول) تُخزَّن محلياً بواسطة مكتبة Supabase (`sb-*-auth-token`) وتُرسل فقط إلى مشروع Supabase المهيأ للمصادقة.

## 5. الكوكيز

| الكوكي | المصدر | الغرض | متى يُكتب |
|---|---|---|---|
| `googtrans` | Google Translate | تذكّر لغة الترجمة التي اختارها الزائر | فقط بعد موافقة صريحة (الخطوة 3)؛ ويُمسح عند اختيار العربية أو مغادرة الترجمة |
| كوكيز Supabase | مكتبة Supabase | جلسة تسجيل الدخول | عند تسجيل الدخول فقط |
| كوكيز إطارات الألعاب | نطاق مزوّد اللعبة | تشغيل اللعبة | فقط عند الضغط على «العب»، وداخل إطار معزول `sandbox` |

لا توجد كوكيز تحليلات أو إعلانات من طرف أول. لا يوجد `document.cookie` في الموقع كله إلا في `js/lang.js` للكوكي `googtrans`.

## 6. الإرسال خارج الجهاز

- لا يوجد `navigator.sendBeacon` ولا بكسل تتبّع ولا `gtag`/`dataLayer`/`fbq`.
- الطلبات الخارجية الوحيدة بعد إزالة الإعلانات هي: Supabase (حساب/مجتمع/إعلانات مبوبة)، ومزوّد الذكاء الاصطناعي أو relay الذي يضبطه المستخدم، وWebLLM عند تشغيله يدوياً، وTesseract OCR عند طلب المستخدم، وإطارات الألعاب عند الضغط على «العب»، وGoogle Translate بعد الموافقة.
- أي تطبيق يعالج ملفات (صور، صوت، CSV، PDF) يفعل ذلك محلياً؛ لا يوجد رفع تلقائي.

## 7. ما لا يمكن التحقق منه من داخل المستودع

- سلوك إطارات الألعاب الخارجية بعد تحميلها: يمكنها تنفيذ سكربتاتها وكتابة كوكيز على نطاقها. الموقع لا يرسل لها بيانات المستخدم، لكنه لا يستطيع التحكم في شيفرتها.
- سلوك مزوّد Supabase أو مزوّد الذكاء الاصطناعي على الخادم.
- إضافات المتصفح التي يثبّتها المستخدم.
