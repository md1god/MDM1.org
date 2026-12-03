[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$ApkPath,
    [switch]$SkipInstall,
    [switch]$RemoveDeviceOwner,
    [int]$LogcatSeconds = 5
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

function Fail([string]$Message) { throw $Message }

$adb = Get-Command adb -ErrorAction SilentlyContinue
if (-not $adb) {
    Write-Warning "ADB_NOT_FOUND: adb not on PATH. Install Android SDK Platform-Tools manually, connect a device/emulator, then rerun. Nothing installed."
    Write-Output "NOT_RUN: no adb"
    exit 0
}

$ApkPath = Resolve-Path -LiteralPath $ApkPath -ErrorAction SilentlyContinue
if (-not $ApkPath -or -not (Test-Path -LiteralPath $ApkPath.Path -PathType Leaf)) { Fail "APK not found: $ApkPath" }

$devicesOutput = & $adb.Source devices
if ($LASTEXITCODE -ne 0) { Fail "adb devices failed: $devicesOutput" }
$connected = @($devicesOutput | Select-String -Pattern '\sdevice$')
if ($connected.Count -eq 0) {
    Write-Warning "NO_DEVICE: `adb devices` shows no connected device/emulator in `device` state. Nothing installed."
    Write-Output "NOT_RUN: no device"
    exit 0
}

if (-not $SkipInstall) {
    & $adb.Source install -r $ApkPath.Path
    if ($LASTEXITCODE -ne 0) { Fail "adb install -r failed" }
}

& $adb.Source logcat -c
if ($LASTEXITCODE -ne 0) { Fail "adb logcat -c failed" }

& $adb.Source shell am start -n org.mdm1.world/.WorldActivity
if ($LASTEXITCODE -ne 0) { Fail "adb shell am start failed" }

if ($LogcatSeconds -gt 0) { Start-Sleep -Seconds $LogcatSeconds }

$log = & $adb.Source logcat -d -v time AndroidRuntime:E 'WorldActivity:*' '*:E'
if ($LASTEXITCODE -ne 0) { Fail "adb logcat -d failed" }
$log | ForEach-Object { Write-Output $_ }

if ($log -match 'FATAL EXCEPTION|E AndroidRuntime|Process org\.mdm1\.world.*died|ANR in org\.mdm1\.world') {
    Fail "logcat shows a crash/ANR for org.mdm1.world"
}

if ($RemoveDeviceOwner) {
    Write-Output "Removing Device Owner after test (not disabling Orbot; not removing Orbot app)."
    & $adb.Source shell dpm clear-device-owner-app org.mdm1.world
    if ($LASTEXITCODE -ne 0) { Fail "adb shell dpm clear-device-owner-app org.mdm1.world failed" }
    & $adb.Source shell dpm remove-active-admin org.mdm1.world/.WorldDeviceAdminReceiver
    if ($LASTEXITCODE -ne 0) { Fail "adb shell dpm remove-active-admin org.mdm1.world/.WorldDeviceAdminReceiver failed" }
}

Write-Output "ADB smoke test completed. app=org.mdm1.world activity=org.mdm1.world/.WorldActivity"

