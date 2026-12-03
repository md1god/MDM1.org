# Build a test APK (`assembleDebug`)

No secrets. This project is a skeleton; no `gradlew` wrapper is committed.

## Prerequisites

- JDK **17**
- Gradle **8.7+** on `PATH` (`gradle --version`)
- Android SDK **35** + Build Tools **35.0.0**; `ANDROID_HOME` or `ANDROID_SDK_ROOT`, or `local.properties` with `sdk.dir=...`
- Android WebView runtime on device; **Android System WebView/Chrome WebView** updated
- For `.onion`: **Orbot** installed/started; SOCKS5 `127.0.0.1:9050`; native **Orbot / Tor** button; `ProxyController` `PROXY_OVERRIDE`; `network-security-config` allows cleartext **only** `.onion`. No clearnet fallback. `network-security-config` does not scope proxy rules; `ProxyController` is global with bypasses.
- Kiosk is separate OS provisioning; see `README.md`.

## Linux/macOS/WSL

```sh
cd world-android
chmod +x build-debug.sh
./build-debug.sh
```

## Windows PowerShell

```powershell
cd world-android
.\build-debug.ps1
```

## GitHub Actions: build APK artifact (no local Android SDK needed)

Workflow `.github/workflows/build-world-android.yml` (`Build MDM1 World Android`):
- triggers `workflow_dispatch`, `push`, `pull_request` with `paths: world-android/**`, `.github/workflows/build-world-android.yml`.
- `actions/checkout@v4`, `actions/setup-java@v4` JDK **17** temurin, `gradle/actions/setup-gradle@v4` Gradle **8.7**, `android-actions/setup-android@v3` Android SDK **35** + `platforms;android-35`, `build-tools;35.0.0`, `platform-tools`, `accept-android-sdk-licenses`, `packages`, `app buildToolsVersion=35.0.0`.
- `permissions: contents: read`, no `pull_request_target`, no secrets.
- `./world-android/build-debug.sh`.
- `actions/upload-artifact@v4`, artifact `mdm1-world-android-debug-apk`, path `world-android/app/build/outputs/apk/debug/app-debug.apk`, `if-no-files-found: error`, `retention-days: 14`, `overwrite: false`, `if: success()`.
- Download: open repo **Actions** → **Build MDM1 World Android** → `workflow_dispatch` **Run workflow** (or wait for `push`/`pull_request`) → successful run → **Artifacts** → `mdm1-world-android-debug-apk` → download `app-debug.apk`. Unsigned debug; `adb install -r app-debug.apk`.
- CI cannot prove Kotlin/Android `ProxyController`, Tor, kiosk; only `assembleDebug` + XML.

## What `build-debug.sh` / `build-debug.ps1` verifies

1. `settings.gradle.kts`, root `build.gradle.kts`, `app/build.gradle.kts`, `gradle.properties`, `app/src/main/AndroidManifest.xml` exist.
2. Android plugin `com.android.application` **8.6.1** + `org.jetbrains.kotlin.android`; `namespace=org.mdm1.world`; `applicationId=org.mdm1.world`; `compileSdk=35`; `buildToolsVersion=35.0.0`; `minSdk=26`; `targetSdk=35`; `androidx.webkit`; `world-android/gradle.properties` `android.useAndroidX=true`, `android.enableJetifier=false`.
3. `android:networkSecurityConfig="@xml/network_security_config"`; `android:usesCleartextTraffic="false"`; `network_security_config.xml` `base-config cleartextTrafficPermitted="false"`; `.onion` `domain-config`; `device_admin.xml`.
4. Every XML under `world-android` (except `build/`, `.gradle/`) is well-formed XML. This is syntax validation, not Android schema/lint.
5. `java`, `gradle`, Android SDK env/`local.properties`.
6. `gradle --no-daemon --stacktrace :app:assembleDebug`.
7. `app/build/outputs/apk/debug/app-debug.apk` exists.

Direct equivalent without the wrapper script:

```sh
cd world-android
gradle --no-daemon :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

No API keys, tokens, passwords, Device Owner keys, or Orbot secrets are written. `adb shell dpm set-device-owner ...` and Kiosk provisioning are manual OS steps, not in the build script. Latest `main` `Build MDM1 World Android`: run `47084307332`, `mdm1-world-android-debug-apk`, `app-debug.apk`, `https://github.com/md1god/MDM1.org/actions/runs/47084307332`, `archive_download_url=https://api.github.com/repos/md1god/MDM1.org/actions/artifacts/15707333244/zip`.

## ADB smoke test + remove Device Owner after testing

Prepared scripts `world-android/test-apk-adb.ps1` and `world-android/test-apk-adb.sh`. They do **not** install anything if `adb` or a device/emulator is missing, do not use `adb root`, `adb remount`, `adb shell pm clear`, `adb shell rm`, `adb shell dpm set-device-owner`, `adb reboot`, `adb uninstall`, `adb push`, system files, browser data, or accounts, and do not use `--force`.

```powershell
adb devices
.\world-android\test-apk-adb.ps1 -ApkPath .\app-debug.apk
.\world-android\test-apk-adb.ps1 -ApkPath .\app-debug.apk -RemoveDeviceOwner
```

```sh
adb devices
./world-android/test-apk-adb.sh --apk app-debug.apk
./world-android/test-apk-adb.sh --apk app-debug.apk --remove-device-owner
```

The test resolves `adb`, checks a `device` state, `adb install -r app-debug.apk`, `adb logcat -c`, `adb shell am start -n org.mdm1.world/.WorldActivity`, `adb logcat -d -v time AndroidRuntime:E WorldActivity:* *:E`, fails on `FATAL EXCEPTION` / `E AndroidRuntime` / `ANR in org.mdm1.world`. No browser, no `adb shell am` external intent, no `startActivity` outside app, no `dpm` setting by script. `-SkipInstall`/`--skip-install`, `-LogcatSeconds`/`--logcat-seconds`, `-RemoveDeviceOwner`/`--remove-device-owner`.

**Remove Device Owner after testing** (not `adb shell pm clear`, not removing Orbot, not disabling Orbot proxy, not `adb shell am force-stop`, not `adb uninstall`, not `--force`):

```sh
adb shell dpm clear-device-owner-app org.mdm1.world
adb shell dpm remove-active-admin org.mdm1.world/.WorldDeviceAdminReceiver
```

`-RemoveDeviceOwner` / `--remove-device-owner` runs those after smoke. Depending on Android version, `clear-device-owner-app` may remove active admin; `remove-active-admin` output must be checked. Device Owner was provisioned manually; cleanup is manual. Re-enable only on a clean test device. No API keys/secrets.

## Practical smoke test after installing `app-debug.apk`

CI `assembleDebug` proves build only; not runtime. On a real device/emulator:

```sh
adb install -r app-debug.apk
```

1. **Load `https://mdm1.org/world/`.** JavaScript `javaScriptEnabled`, DOM Storage `domStorageEnabled`, `databaseEnabled`, `mixedContentMode=MIXED_CONTENT_NEVER_ALLOW`, `allowFileAccess=false`, `allowFileAccessFromFileURLs=false`, `allowUniversalAccessFromFileURLs=false`, `safeBrowsingEnabled`, `network-security-config`. `mdm1.org`, `/world`, `/world/`, `/world/pwa.js`, `/world/sw.js`, `manifest.webmanifest`, `#installAppBtn`, `#world-frame`. `world/sw.js`, `serviceWorker.register('/world/sw.js',{scope:'/world/'})`, `localStorage`. No external browser. `world` not modified.
2. **`X-Frame-Options` / CSP `frame-ancestors`.** `#world-frame` `sandbox` `allow-scripts allow-forms allow-downloads allow-modals allow-presentation`, no `allow-popups`, no `allow-top-navigation`, no `allow-same-origin`. `world-frame-status`, `world-frame-help`. `world-frame-help` `#mdm1-native-direct-fallback`.
3. **Native direct WebView.** `NATIVE_DIRECT`. `world_native_direct`. Press `world_native_direct` or `MDM1AndroidShell.openNative(url)`. Test YouTube/TikTok or site with `X-Frame-Options: DENY` / `frame-ancestors 'none'`. Should stay in app; no `ACTION_VIEW`, no `startActivity` external, no `handler.proceed`, no `finish`, no `javascript:`, no `data:`, no `file:`, no `http:`, no localhost/private. **Top toolbar**: `world_home_button`, `world_back_button`, `world_reload_button`, `world_orbot_toggle`, `world_native_direct`, `world_error_view`. `world_home_button` returns `https://mdm1.org/world/` WORLD; `world_back_button` `canGoBack`/`goBack`, no `finish`; `world_reload_button` `reload`.
4. **`window.MDM1AndroidShell`.** `openNative(url)`, `openWorld`, `goHome`, `goBack`, `reload`, `toggleOrbot`. `@JavascriptInterface`. no `eval`, no arbitrary `evaluateJavascript`, no `javascript:`, no `startActivity`, no `ACTION_VIEW`, no `finish`, no `stopLockTask`, no shell, no `proceed`, no `stop`, no secrets. `removeJavascriptInterface` `NATIVE_DIRECT`.
5. **Ad blocking.** `AdBlocker`, `adblock_hosts.txt`, `shouldInterceptRequest`, `hideAdsJavascript`. `doubleclick.net`, `googlesyndication.com`, `googleadservices.com`, `analytics.tiktok.com`, `ads.tiktok.com`, `ads-api.tiktok.com`. No `googlevideo.com`/TikTok video host block; video still plays. Visible ads removed. `world/sw.js` no third-party.
6. **Orbot `.onion`.** Install/start Orbot `org.torproject.android`; SOCKS5 `127.0.0.1:9050`. Press `world_orbot_toggle`. `OrbotProxy`, `ProxyController`, `ProxyConfig`, `PROXY_OVERRIDE`, `socks5://127.0.0.1:9050`. `.onion` in `network-security-config`, no clearnet. `.onion` test `http://...onion`. Without Orbot reachable `.onion` `AlertDialog`, no `startActivity`. TCP reachable is not proof.
7. **Kiosk / Lock Task.** On clean device no accounts/users.
```sh
adb shell dpm set-device-owner org.mdm1.world/.WorldDeviceAdminReceiver
```
`startLockTask`, `setLockTaskPackages(org.mdm1.world)`, `setLockTaskFeatures(LOCK_TASK_FEATURE_NONE)`, `singleInstance`, `taskAffinity=""`, `android.intent.category.HOME`, `BACK/HOME/APP_SWITCH/MENU/ESCAPE/SEARCH`, no `finish`, no `stopLockTask`. Without Device Owner/Enterprise, Screen Pinning may be manual. OS restrictions `POWER`, `VOLUME`, `RECENTS`, factory reset/safe boot/add user/uninstall/mount/status bar `UserRestrictions`, `DevicePolicyManager`, not guaranteed.
8. **Boot.** `RECEIVE_BOOT_COMPLETED`, `BOOT_COMPLETED`, `LOCKED_BOOT_COMPLETED`, `WorldActivity`, `FLAG_ACTIVITY_NEW_TASK`. OS `Device Owner`, `SYSTEM_ALERT_WINDOW`, `exemptFromBackgroundStart`, `directBootAware`. No `SYSTEM_ALERT_WINDOW` in manifest.
9. **Console/Network.** `world_error_view`, `pageError`, `Network error`, `HTTP`, `SSL error`, `Blocked...`, `chrome://inspect`, `WebView.setWebContentsDebuggingEnabled(true)` DEBUG. No `proceed`, no `startActivity`, no `ACTION_VIEW`, no `finish`, no `stopLockTask`. `mixedContent`, `network-security`, `X-Frame-Options`, `CSP`, `WorldWebViewClient`, `AdBlocker`.
10. **No `world/` changes.** Nothing to check in `/world`.

No API keys, tokens, passwords, Device Owner keys, or Orbot secrets are written. `adb shell dpm set-device-owner ...` and Kiosk provisioning are manual OS steps, not in the build script.


## Native WebView hardening

safeNativeUrl allows only https + .onion over Orbot; rejects http, javascript, data, file, content, intent, ms-*, userinfo, private/loopback hosts, control chars; no startActivity, no ACTION_VIEW, no external browser, no handler.proceed. allowContentAccess=false, allowFileAccess=false, allowFileAccessFromFileURLs=false, allowUniversalAccessFromFileURLs=false, mixedContentMode=MIXED_CONTENT_NEVER_ALLOW, safeBrowsingEnabled, setSupportMultipleWindows=false. network-security-config base cleartext false; only .onion cleartext inside Tor; official .onion preserved. No pm clear, no adb root, no uninstall, no remount, no Device Owner by default; optional test-device Device Owner removed via dpm clear-device-owner-app / remove-active-admin / -RemoveDeviceOwner / --remove-device-owner. worldapps4 unchanged.
