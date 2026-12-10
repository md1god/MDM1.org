# المفسّر — جسر ملفات محلي آمن

جسر Node (بدون تبعيات) يربط التطبيق بمجلداتك المحلية المصرّحة فقط.

```
node bridge/mufassir-bridge.js --root "D:\Quran-Research" [--root <مجلد2>] [--readonly] [--port 8787] [--host 127.0.0.1]
```

على Windows ابنِ المساعد الأصلي مرة واحدة باستخدام `node bridge/native/build-win32.cjs` (يتطلب MSVC أو clang++ أو MinGW؛ الملف التنفيذي الناتج مستثنى من Git). على Linux/macOS لا يلزم بناء إضافي. يطبع `X-Mufassir-Token` عشوائياً مرة واحدة محلياً (ليس في المستودع). ضعه في حقل Token في المفسّر → المصادر → جسر ملفات محلي آمن. `rootId` = `root0`, `root1`, ...

## API (`/mufassir-api/*`, `X-Mufassir-Token`)
`roots`, `health`, `list`, `read`, `write`, `mkdir`, `delete`, `operations`. 
- `list`/`read`: `?root=&path=`.
- `write`: `{root,path,base64,overwrite,confirm}` — إنشاء جديد افتراضياً؛ **الاستبدال يتطلب `overwrite:true` + `confirm:true`**. كتابة ذرّية. منع symlink.
- `mkdir`: `{root,path}`.
- `delete`: `{root,path,confirm:true,recursive?}` — **`confirm` إلزامي**؛ منع حذف الجذر؛ منع symlink.
- `--readonly` يرفض الكتابة/الحذف.

## الأمان
لا وصول خارج المجلدات المصرّحة. منع Path Traversal + مطلق + drive + UNC + NUL + محارف تحكم + أسماء Windows محجوزة + محاولات مشفّرة. **الوصول إلى الملفات نسبي إلى مقابض/واصفات مجلدات ممسوكة**: Windows يستخدم `NtCreateFile` بمقبض الأب ورفض reparse points؛ Linux/macOS يستخدمان `open` بمقابض مجلدات متتابعة و`O_NOFOLLOW` عبر `/proc/self/fd` أو `/dev/fd`. لا يوجد fallback لمسارات غير آمنة؛ الأنظمة غير المدعومة تفشل مغلقة. على Windows يجب أن يكون الجذر مساراً مطلقاً بحرف قرص (مثل `D:\\Quran-Research`)؛ جذور UNC تُرفض حالياً. CORS localhost فقط. مقارنة التوكن ثابتة الزمن. سجل `.mufassir/operations.log` بلا محتوى/أسرار ويُعاد ضبطه عند تجاوز 2 MiB. تُخفى `.git`/`node_modules`/`.mufassir` من قوائم الفهرسة. 

## OpenCode المجاني عبر الجسر (`/mufassir-api/opencode/v1/*`)
نماذج OpenCode المجانية لا تقبل الطلبات المباشرة من المتصفح ولا من أي تطبيق غير برنامج OpenCode نفسه، لذلك يشغّل الجسر برنامج `opencode` المثبّت على جهازك ويرجّع الرد بصيغة OpenAI.
- المتطلبات: تثبيت OpenCode (`npm i -g opencode-ai`) وتشغيل الجسر على جهازك، وفتح المفسّر من عنوان الجسر (`http://127.0.0.1:8787/`).
- في المفسّر → الإعدادات: اختر «OpenCode المجاني — عبر الجسر المحلي»، وضع **X-Mufassir-Token** في حقل المفتاح، ثم «تحديث النماذج المتاحة» لتظهر كل النماذج التي يعرضها `opencode models opencode` (لا يوجد اسم نموذج ثابت)، واختر منها.
- الموجّه يُرسل عبر stdin (لا في سطر الأوامر)، ويُتحقَّق من معرّف النموذج، ويعمل CLI بوضع `--standalone` مع رفض جميع الأدوات/الصلاحيات وتعطيل الإضافات الافتراضية والمشاركة التلقائية. متغير `OPENCODE_BIN` يغيّر مسار البرنامج.
