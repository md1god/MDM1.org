# المفسّر — جسر ملفات محلي آمن

جسر Node (بدون تبعيات) يربط التطبيق بمجلداتك المحلية المصرّحة فقط.

```
node bridge/mufassir-bridge.js --root "D:\Quran-Research" [--root <مجلد2>] [--readonly] [--port 8787] [--host 127.0.0.1]
```

يطبع `X-Mufassir-Token` عشوائياً مرة واحدة محلياً (ليس في المستودع). ضعه في حقل Token في المفسّر → المصادر → جسر ملفات محلي آمن. `rootId` = `root0`, `root1`, ...

## API (`/mufassir-api/*`, `X-Mufassir-Token`)
`roots`, `health`, `list`, `read`, `write`, `mkdir`, `delete`, `operations`. 
- `list`/`read`: `?root=&path=`.
- `write`: `{root,path,base64,overwrite,confirm}` — إنشاء جديد افتراضياً؛ **الاستبدال يتطلب `overwrite:true` + `confirm:true`**. كتابة ذرّية. منع symlink.
- `mkdir`: `{root,path}`.
- `delete`: `{root,path,confirm:true,recursive?}` — **`confirm` إلزامي**؛ منع حذف الجذر؛ منع symlink.
- `--readonly` يرفض الكتابة/الحذف.

## الأمان
لا وصول خارج المجلدات المصرّحة. منع Path Traversal + مطلق + drive + UNC + NUL + محارف تحكم + أسماء Windows محجوزة + محاولات مشفّرة. **منع Symlink escape** (`lstat` كل مكوّن + `realpath` داخل الجذر + `O_NOFOLLOW`). CORS localhost فقط. توكن ثابت الزمن. سجل `.mufassir/operations.log` بدون محتوى/أسرار. منع `.git`/`node_modules`/`.mufassir` في الفهرسة. 
