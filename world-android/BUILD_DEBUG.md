# Build a test APK (`assembleDebug`)

No secrets. This project is a skeleton; no `gradlew` wrapper is committed.

## Prerequisites

- JDK **17**
- Gradle **8.7+** on `PATH` (`gradle --version`)
- Android SDK **35** + Build Tools; `ANDROID_HOME` or `ANDROID_SDK_ROOT`, or `local.properties` with `sdk.dir=...`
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
- `actions/checkout@v4`, `actions/setup-java@v4` JDK **17** temurin, `gradle/actions/setup-gradle@v4` Gradle **8.7**, `android-actions/setup-android@v3` Android SDK **35** + `platforms;android-35`, `build-tools;34.0.0`, `build-tools;35.0.0`, `platform-tools`, `app buildToolsVersion=35.0.0`.
- `permissions: contents: read`, no `pull_request_target`, no secrets.
- `./world-android/build-debug.sh`.
- `actions/upload-artifact@v4`, artifact `mdm1-world-android-debug-apk`, path `world-android/app/build/outputs/apk/debug/app-debug.apk`, `if-no-files-found: error`, `retention-days: 14`, `overwrite: false`, `if: success()`.
- Download: open repo **Actions** → **Build MDM1 World Android** → `workflow_dispatch` **Run workflow** (or wait for `push`/`pull_request`) → successful run → **Artifacts** → `mdm1-world-android-debug-apk` → download `app-debug.apk`. Unsigned debug; `adb install -r app-debug.apk`.
- CI cannot prove Kotlin/Android `ProxyController`, Tor, kiosk; only `assembleDebug` + XML.

## What `build-debug.sh` / `build-debug.ps1` verifies

1. `settings.gradle.kts`, root `build.gradle.kts`, `app/build.gradle.kts`, `app/src/main/AndroidManifest.xml` exist.
2. Android plugin `com.android.application` + `org.jetbrains.kotlin.android`; `namespace=org.mdm1.world`; `applicationId=org.mdm1.world`; `compileSdk=35`; `buildToolsVersion=35.0.0`; `minSdk=26`; `targetSdk=35`; `androidx.webkit`.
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

No API keys, tokens, passwords, Device Owner keys, or Orbot secrets are written. `adb shell dpm set-device-owner ...` and Kiosk provisioning are manual OS steps, not in the build script.
