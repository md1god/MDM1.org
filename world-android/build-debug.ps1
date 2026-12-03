$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

Write-Host "== verify Gradle structure =="
foreach ($p in @(
  "settings.gradle.kts",
  "build.gradle.kts",
  "app/build.gradle.kts",
  "app/src/main/AndroidManifest.xml",
  "app/src/main/res/xml/network_security_config.xml",
  "app/src/main/res/xml/device_admin.xml"
)) {
  if (-not (Test-Path -LiteralPath $p)) { throw "Missing $p" }
}
Select-String -Path "build.gradle.kts" -Pattern 'id\("com.android.application"\)' -Quiet | Out-Null
Select-String -Path "app/build.gradle.kts" -Pattern 'androidx.webkit:webkit' -Quiet | Out-Null
Select-String -Path "app/src/main/AndroidManifest.xml" -Pattern 'android:networkSecurityConfig="@xml/network_security_config"' -Quiet | Out-Null
Select-String -Path "app/src/main/AndroidManifest.xml" -Pattern 'android:usesCleartextTraffic="false"' -Quiet | Out-Null

Write-Host "== verify XML well-formedness =="
$xmlFiles = Get-ChildItem -Recurse -Filter *.xml -File |
  Where-Object { $_.FullName -notmatch '[/\\]build[/\\]' -and $_.FullName -notmatch '[/\\]\.gradle[/\\]' }
foreach ($f in $xmlFiles) {
  $doc = New-Object System.Xml.XmlDocument
  $doc.Load($f.FullName)
}
Write-Host ("XML OK: {0} files" -f $xmlFiles.Count)

Write-Host "== verify Android toolchain =="
if (-not (Get-Command java -ErrorAction SilentlyContinue)) { throw "Java not found. Install JDK 17 and set JAVA_HOME." }
if (-not (Get-Command gradle -ErrorAction SilentlyContinue)) { throw "Gradle not found. Install Gradle 8.7+ (no gradlew wrapper in this skeleton)." }
if ([string]::IsNullOrWhiteSpace($env:ANDROID_HOME) -and [string]::IsNullOrWhiteSpace($env:ANDROID_SDK_ROOT) -and -not (Test-Path -LiteralPath "local.properties")) {
  throw "ANDROID_HOME/ANDROID_SDK_ROOT not set and no local.properties. Install Android SDK 35 + Build Tools."
}

Write-Host "== gradle :app:assembleDebug =="
gradle --no-daemon --stacktrace :app:assembleDebug

$Apk = Join-Path $Root "app/build/outputs/apk/debug/app-debug.apk"
if (-not (Test-Path -LiteralPath $Apk)) { throw "APK not found at $Apk" }
Write-Host "APK ready: $Apk"
