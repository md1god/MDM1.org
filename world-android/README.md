# MDM1 World — Android WebView Kiosk Shell

هذا هيكل **Android WebView** منفصل تحت `world-android/` ولا يُنشر كجزء من موقع `/world/`. يفتح صفحة **https://mdm1.org/world/** في WebView حقيقي مع:

- `javaScriptEnabled = true`
- `domStorageEnabled = true` (و`databaseEnabled = true`) لـ`localStorage`, `/world/pwa.js`, `/world/sw.js`, `mdm1_world_custom_links_v1`, ومفاتيح `mdm1_*`
- `mixedContentMode = MIXED_CONTENT_NEVER_ALLOW`, `allowFileAccess=false`, `allowUniversalAccessFromFileURLs=false`, `networkSecurityConfig` `base-config cleartextTrafficPermitted=false`, `.onion`-only `domain-config cleartextTrafficPermitted=true`, `usesCleartextTraffic=false`. **Optional Orbot** `ProxyController` `socks5://127.0.0.1:9050`, `androidx.webkit`, native `world_orbot_toggle`, no clearnet fallback.
- User-Agent Android WebView الحقيقي + `wv` + `MDM1WorldAndroid/1.0`; `/world/pwa.js` يرصد `wv` في `inWebView`
- **حجب إعلانات**: `WorldWebViewClient.shouldInterceptRequest` يعيد `WebResourceResponse` فارغاً لـ`AdBlocker`, و`adblock_hosts.txt`, وCSS/JS `hideAdsJavascript` لعناصر `.adsbygoogle`, `[data-ad-slot]`, `.advertisement`, YouTube ads, TikTok ads, `doubleclick.net`, `googlesyndication.com`, `googleadservices.com`, `analytics.tiktok.com`, `ads.tiktok.com`, `ads-api.tiktok.com`, etc.; `setSupportMultipleWindows=false`; `world/sw.js` لا يلمس طرفاً ثالثاً. الفيديو نفسه (`googlevideo.com`, `tiktok.com` video hosts) لا يُحجب.
- **Kiosk / Lock Task**: `startLockTask()`، `LOCK_TASK_FEATURE_NONE` عندما يكون التطبيق Device Owner، `singleInstance`, `taskAffinity=""`, `BACK/HOME/APP_SWITCH/MENU/ESCAPE/SEARCH` محجوبة، لا `finish()`, لا `stopLockTask()`. `android.intent.category.HOME` اختياري لاستبدال اللانشر. التطبيق **لا** يمنع `POWER`, `VOLUME`, `RECENTS` على مستوى OS إلا عبر إدارة الجهاز.
- **التشغيل عند الإقلاع**: `BootReceiver` لـ`BOOT_COMPLETED` + `LOCKED_BOOT_COMPLETED` + `RECEIVE_BOOT_COMPLETED`, `FLAG_ACTIVITY_NEW_TASK`. لا يمكن ضمان بدء النشاط من الخلفية على Android 10+ بدون استثناء/جهاز مُدار.

## ما لم يُكسر في PWA الحالية

- `/world/pwa.js` غير معدّل. `navigator.serviceWorker.register('/world/sw.js', {scope:'/world/'})` يبقى؛ الفشل اختياري `.catch`.
- `/world/sw.js` نفس المسار `/world/sw.js`, scope `/world/`, `SHELL` نفسه؛ `VERSION` في ملف الويب `20261203worldapps4`، ليس في Android.
- `#installAppBtn` / `.install-app-btn` يبقى بالمعرّف نفسه. `beforeinstallprompt` لا يظهر في WebView المخصص؛ `pwa.js` `inWebView` يعرض تعليمات، و`#installAppBtn` يبقى مربوطاً. في Kiosk المخصص لا يعني تثبيت PWA من Chrome.
- `world/manifest.webmanifest`: `lang=ar`, `dir=rtl`, `id=/world/`, `start_url=/world/?utm_source=pwa`, `scope=/world/`, `display=standalone`. `<html lang="ar" dir="rtl">` متطابق.
- `WorldWebViewClient` WORLD mode يبقي Main WebView على `https://mdm1.org/world/`, ويسمح `iframe` لتطبيقات `/world` (بلا `allow-popups`, بلا `allow-top-navigation`, بلا `allow-same-origin` على `#world-frame`)؛ الحجب يطبق على الطلبات.
- **Native direct WebView** `NATIVE_DIRECT`: المواقع التي ترفض iframe (YouTube/TikTok/X-Frame-Options/CSP frame-ancestors) تُفتح في `WebView` أصلي، لا متصفح خارجي. Top native toolbar `world_home_button`, `world_back_button`, `world_reload_button`, `world_orbot_toggle`, `world_native_direct`, `world_error_view`. home `https://mdm1.org/world/`. `canGoBack`/`goBack`, reload. no `finish`, no `ACTION_VIEW`, no `startActivity` external, no `handler.proceed`, no `javascript/data/file/http/localhost/private` main. HTTPS + `.onion` over Orbot. `WebChromeClient` no popups. **AdBlocker + hideAdsJavascript** في direct mode.
- **Safe `window.MDM1AndroidShell`**: `@JavascriptInterface` minimal `openNative(url)`, `openWorld`, `goHome`, `goBack`, `reload`, `toggleOrbot`. `openNative` safe URL + `safeNativeUrl`. **no dangerous shell commands**, no `eval`, no arbitrary `evaluateJavascript`, no secrets. `removeJavascriptInterface` in NATIVE_DIRECT; re-add on home. Runtime-only native fallback injection on `/world` without modifying `/world`; `mdm1-native-direct-fallback`.

## GitHub Actions

`.github/workflows/build-world-android.yml`: `workflow_dispatch`, `push`, `pull_request` `world-android/**`, JDK17, Gradle8.7, Android SDK35, `./world-android/build-debug.sh`, `actions/upload-artifact@v4`, artifact `mdm1-world-android-debug-apk`, `app-debug.apk`, `contents: read`, no secrets. راجع `BUILD_DEBUG.md`.

## البناء

لا يوجد `gradlew`. تحتاج Android SDK + Java 17 + Gradle + Kotlin Android plugin. هذا هيكل، لم يُشغّل `gradle :app:assembleDebug` هنا ولم تُختبر على جهاز/محاكي. راجع `BUILD_DEBUG.md`.

```sh
cd world-android
chmod +x build-debug.sh
./build-debug.sh          # أو Windows: .\build-debug.ps1
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

مباشرة:

```sh
cd world-android
gradle --no-daemon :app:assembleDebug
```

السكربت يتحقق XML + Gradle + `network_security_config` + toolchain ثم `:app:assembleDebug`.

لا تُدخل أسراراً في الملفات. `adblock_hosts.txt` نطاقات عامة.

## ضبط يدوي على مستوى نظام التشغيل / الجهاز

1. **Android SDK/JDK**: ثبّت Android SDK 35, Build Tools, Java 17, Gradle; `ANDROID_HOME`, `JAVA_HOME`; وجهة `org.mdm1.world`. لا `gradlew`. `./build-debug.sh`.
2. **WebView runtime**: تحديث Android System WebView (Chrome WebView)؛ DOM Storage وService Worker يعتمدان على نسخة WebView؛ لا `setWebContentsDebuggingEnabled` في release. `networkSecurityConfig` يتطلب `@xml/network_security_config`.
3. **الأذونات**: `INTERNET`, `ACCESS_NETWORK_STATE`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `REQUEST_LOCK_TASK`. الكاميرا/الميكروفون/الموقع غير مضافة في Manifest ولا `CAMERA`/`RECORD_AUDIO`/`ACCESS_FINE_LOCATION`. `#world-frame` `allow` لا يمنح أذونات OS؛ `WebChromeClient` لا يمنح. لو أضفت ميزة لاحقاً، أضف Manifest permission + runtime request + `onPermissionRequest`.
4. **Kiosk**: لضمان منع الخروج بلا إذن حقيقي، اجعل التطبيق **Device Owner** على جهاز نظيف: `adb shell dpm set-device-owner org.mdm1.world/.WorldDeviceAdminReceiver`; لا يعمل إذا كانت هناك حسابات/مستخدمون؛ أو استخدم **Android Enterprise / Knox / Provisioning** / **Assigned Access**. `startLockTask()` وحده يطلب **Screen Pinning** يدوياً أو يتجاهل. `LOCK_TASK_FEATURE_NONE`. قفل الإقلاع، منع `factory reset`, `safe boot`, `add user`, `uninstall`, `mount physical media`, `system error dialogs` يتم كـ`UserRestrictions`/`DevicePolicyManager` مستوى الجهاز وليس من WebView. `POWER`/`VOLUME`/`RECENTS` قد تتطلب أجهزة/OS.
5. **التشغيل عند الإقلاع**: `RECEIVE_BOOT_COMPLETED` + `BOOT_COMPLETED`; `LOCKED_BOOT_COMPLETED` + `directBootAware` إذا استخدمتها; قد يتطلب Android 10+ `SYSTEM_ALERT_WINDOW`/`exemptFromBackgroundStart`/`Device Owner` للسماح ببدء النشاط. اختبر بعد الإقلاع. `android.intent.category.HOME` لاستبدال launcher يتطلب اختياره يدوياً.
6. **HOME/BACK**: `BACK/HOME/APP_SWITCH/MENU/ESCAPE/SEARCH` محجوبة، لكن `KEYCODE_HOME` قد يتعامل OS قبل التطبيق؛ الحجب الحقيقي لـHome يتطلب Kiosk/Device Owner وتعيين التطبيق Home. `recents` يتطلب Lock Task. لا تعتبر `singleInstance` أماناً كافياً.
7. **الإعلانات**: قائمة النطاقات ليست كاملة ولا تكفي لكل tracker؛ `shouldInterceptRequest` + CSS لا يلمس same-origin shell الذي يبدأ `/world`، لكن `AD_HOSTS` التي تبدأ `mdm1.org` لا يجب إضافتها. التطبيقات المضمّنة قد تحمل إعلاناتها؛ الحجب best-effort. لا يمكن قراءة `X-Frame-Options`/CSP `frame-ancestors` من `iframe` أصل مختلف؛ `#world-frame-status`.
8. **WebRTC/permissions/geo**: WebRTC لا يمنع تماماً عبر `shouldInterceptRequest`; لا `RECORD_AUDIO`/`CAMERA` في Manifest. أذونات الموقع للتطبيقات المضمّنة تحتاج سياسة `WebChromeClient`. الصفحات المضمّنة تحت sandbox لا `allow-same-origin`, لكن سياسة الموقع نفسه قد تمنع التضمين.
9. **DOM Storage**: `allowFileAccess=false`; البيانات تبقى في دليل WebView المحلي. `localStorage` لا يزال يحتاج ثبات app `applicationId`, `networkSecurityConfig`, عدم مسح بيانات التطبيق. `allowBackup=false`. لا أسرار في `localStorage`.
10. **PWA**: في WebView المخصص `beforeinstallprompt` غالباً لا يُطلق; `#installAppBtn` لا يُخفى هنا ويعرض تعليمات `inWebView`. PWA standalone الحقيقي يعمل في Chrome/Edge، وليس داخل WebView. `world/sw.js` `caches` يتطلب Service Worker مدعوماً وHTTPS. هذا Android shell لا يغني عن PWA في المتصفح.

## ملاحظة لـ`world/index.html`

`#world-frame` `sandbox` لا يحتوي `allow-popups`, `allow-top-navigation`, `allow-same-origin`; `allow` فقط `clipboard-read; clipboard-write; fullscreen; autoplay; encrypted-media; picture-in-picture`. العارض المضمّن لا يزال يحمل موقعاً خارجياً؛ الحماية لا تضمن عدم وجود تتبع داخل الموقع المضمّن. `safeUrl`/`validWebUrl` يسمح HTTPS غير محلي، وHTTP **فقط** لروابط `.onion`، ولا `javascript:`, `data:`, `blob:`, `file:`, `mailto:`, `tel:`, `localhost`, private IP, userinfo, `.local`/`.internal`, و`customLinks` يُطهّر من `localStorage`. روابط `.onion` تتطلب Tor Browser أو Orbot + proxy ولا تُفتح عبر متصفح عادي. هذا Android shell `networkSecurityConfig` `cleartextTrafficPermitted=false` لكل شيء إلا `.onion`, **optional** `OrbotProxy` `ProxyController.setProxyOverride(socks5://127.0.0.1:9050)`, `native world_orbot_toggle`, `OrbotPackage org.torproject.android`, `.onion` alert + `onReceivedError`/`onReceivedSslError`; لا يضمن `.onion` داخل Android WebView بدون Orbot يعمل.
