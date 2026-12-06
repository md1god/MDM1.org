#!/usr/bin/env bash
# Build an unsigned debug APK. No secrets are read or written.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

echo "== MDM1 World Android: verify Gradle structure =="
test -f settings.gradle.kts
test -f build.gradle.kts
test -f app/build.gradle.kts
test -f gradle.properties
test -f app/src/main/AndroidManifest.xml
test -f app/src/main/res/xml/network_security_config.xml
test -f app/src/main/res/xml/device_admin.xml
grep -q 'id("com.android.application")' build.gradle.kts
grep -q 'id("org.jetbrains.kotlin.android")' build.gradle.kts
grep -q '^android.useAndroidX=true$' gradle.properties
grep -q 'namespace = "org.mdm1.world"' app/build.gradle.kts
grep -q 'applicationId = "org.mdm1.world"' app/build.gradle.kts
grep -q 'compileSdk = 35' app/build.gradle.kts
grep -q 'buildToolsVersion = "35.0.0"' app/build.gradle.kts
grep -q 'minSdk = 26' app/build.gradle.kts
grep -q 'targetSdk = 35' app/build.gradle.kts
grep -q 'androidx.webkit:webkit' app/build.gradle.kts
grep -q 'android:networkSecurityConfig="@xml/network_security_config"' app/src/main/AndroidManifest.xml
grep -q 'android:usesCleartextTraffic="false"' app/src/main/AndroidManifest.xml

echo "== verify every XML file is well-formed (not XSD validation) =="
if command -v python3 >/dev/null 2>&1; then
    PY=python3
elif command -v py >/dev/null 2>&1; then
    PY=py
elif command -v python >/dev/null 2>&1; then
    PY=python
else
    echo "python3/py not found for XML validation" >&2
    exit 1
fi

"$PY" - "$ROOT" <<'PY'
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

root = Path(sys.argv[1])
checked = 0
for p in sorted(root.rglob("*.xml")):
    if "build" in p.parts or ".gradle" in p.parts:
        continue
    ET.parse(p)
    checked += 1
if checked == 0:
    raise SystemExit("no XML files checked")
print(f"XML OK: {checked} files")
PY

# Explicitly validate the security XML and manifest paths.
"$PY" - "$ROOT" <<'PY'
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

root = Path(sys.argv[1])
ns = {"android": "http://schemas.android.com/apk/res/android"}
nsc = ET.parse(root / "app/src/main/AndroidManifest.xml").getroot()
app = nsc.find("application")
assert app is not None
assert app.attrib["{http://schemas.android.com/apk/res/android}networkSecurityConfig"] == "@xml/network_security_config"
assert app.attrib["{http://schemas.android.com/apk/res/android}usesCleartextTraffic"] == "false"
net = ET.parse(root / "app/src/main/res/xml/network_security_config.xml").getroot()
base = net.find("base-config")
assert base is not None and base.attrib["cleartextTrafficPermitted"] == "false"
print("network-security-config + manifest XML attributes OK")
PY

echo "== verify Android toolchain =="
command -v java >/dev/null 2>&1 || { echo "Java not found. Install JDK 17 and set JAVA_HOME." >&2; exit 1; }
command -v gradle >/dev/null 2>&1 || { echo "Gradle not found. Install Gradle 8.7+ (no gradlew wrapper in this skeleton)." >&2; exit 1; }

if [[ -z "${ANDROID_HOME:-}" && -z "${ANDROID_SDK_ROOT:-}" ]]; then
    if [[ -f "$ROOT/local.properties" ]]; then
        echo "Using local.properties sdk.dir"
    else
        echo "ANDROID_HOME/ANDROID_SDK_ROOT not set and no local.properties" >&2
        echo "Install Android SDK 35 + Build Tools 35.0.0, then: export ANDROID_HOME=/path/to/sdk" >&2
        exit 1
    fi
fi

echo "== gradle :app:assembleDebug =="
gradle --no-daemon --stacktrace :app:assembleDebug

APK="$ROOT/app/build/outputs/apk/debug/app-debug.apk"
if [[ ! -f "$APK" ]]; then
    echo "APK not found at $APK" >&2
    exit 1
fi

echo "APK ready: $APK"
