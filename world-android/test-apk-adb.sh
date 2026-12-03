#!/usr/bin/env bash
# Prepared ADB smoke test. No system files, no `adb shell pm clear`, no `adb root`, no `adb remount`, no force.
set -euo pipefail

APK_PATH=""
SKIP_INSTALL=0
REMOVE_DEVICE_OWNER=0
LOGCAT_SECONDS=5

while [[ $# -gt 0 ]]; do
  case "$1" in
    --apk|-a) APK_PATH="${2:-}"; shift 2 ;;
    --skip-install) SKIP_INSTALL=1; shift ;;
    --remove-device-owner) REMOVE_DEVICE_OWNER=1; shift ;;
    --logcat-seconds) LOGCAT_SECONDS="${2:-5}"; shift 2 ;;
    -h|--help) echo "usage: $0 --apk app-debug.apk [--skip-install] [--logcat-seconds N] [--remove-device-owner]"; exit 0 ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
done

[[ -n "$APK_PATH" ]] || { echo "--apk required" >&2; exit 2; }

if ! command -v adb >/dev/null 2>&1; then
  echo "ADB_NOT_FOUND: adb not on PATH. Install Android SDK Platform-Tools manually; nothing installed." >&2
  echo "NOT_RUN: no adb"
  exit 0
fi

[[ -f "$APK_PATH" ]] || { echo "APK not found: $APK_PATH" >&2; exit 1; }

if ! adb devices | awk 'NR>1 && $2=="device" {found=1} END{exit !found}'; then
  echo "NO_DEVICE: adb devices shows no connected device/emulator in device state. Nothing installed." >&2
  echo "NOT_RUN: no device"
  exit 0
fi

if [[ "$SKIP_INSTALL" -eq 0 ]]; then
  adb install -r "$APK_PATH"
fi

adb logcat -c
adb shell am start -n org.mdm1.world/.WorldActivity
if [[ "$LOGCAT_SECONDS" -gt 0 ]]; then sleep "$LOGCAT_SECONDS"; fi

LOG="$(adb logcat -d -v time AndroidRuntime:E WorldActivity:* '*:E' || true)"
printf '%s\n' "$LOG"

if printf '%s' "$LOG" | grep -Eq 'FATAL EXCEPTION|E AndroidRuntime|Process org\.mdm1\.world.*died|ANR in org\.mdm1\.world'; then
  echo "logcat shows a crash/ANR for org.mdm1.world" >&2
  exit 1
fi

if [[ "$REMOVE_DEVICE_OWNER" -eq 1 ]]; then
  echo "Removing Device Owner after test (not disabling Orbot; not removing Orbot app)."
  adb shell dpm clear-device-owner-app org.mdm1.world
  adb shell dpm remove-active-admin org.mdm1.world/.WorldDeviceAdminReceiver
fi

echo "ADB smoke test completed. app=org.mdm1.world activity=org.mdm1.world/.WorldActivity"
