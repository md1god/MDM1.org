$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

function Assert-Contains {
  param([string]$Path, [string]$Pattern)
  if (-not (Test-Path -LiteralPath $Path)) { throw "Missing $Path" }
  if (-not (Select-String -Path $Path -Pattern $Pattern -Quiet)) { throw "$Path does not contain pattern: $Pattern" }
}

Write-Host "== verify Gradle structure =="
foreach ($p in @(
  "settings.gradle.kts",
  "build.gradle.kts",
  "app/build.gradle.kts",
  "gradle.properties",
  "app/src/main/AndroidManifest.xml",
  "app/src/main/res/xml/network_security_config.xml",
  "app/src/main/res/xml/device_admin.xml"
)) {
  if (-not (Test-Path -LiteralPath $p)) { throw "Missing $p" }
}
Assert-Contains "build.gradle.kts" 'id\("com.android.application"\)'
Assert-Contains "build.gradle.kts" 'id\("org.jetbrains.kotlin.android"\)'
Assert-Contains "gradle.properties" '(?m)^android\.useAndroidX=true$'
Assert-Contains "app/build.gradle.kts" 'namespace = "org\.mdm1\.world"'
Assert-Contains "app/build.gradle.kts" 'applicationId = "org\.mdm1\.world"'
Assert-Contains "app/build.gradle.kts" 'compileSdk = 35'
Assert-Contains "app/build.gradle.kts" 'buildToolsVersion = "35\.0\.0"'
Assert-Contains "app/build.gradle.kts" 'minSdk = 26'
Assert-Contains "app/build.gradle.kts" 'targetSdk = 35'
Assert-Contains "app/build.gradle.kts" 'androidx\.webkit:webkit'
Assert-Contains "app/src/main/AndroidManifest.xml" 'android:networkSecurityConfig="@xml/network_security_config"'
Assert-Contains "app/src/main/AndroidManifest.xml" 'android:usesCleartextTraffic="false"'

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
  throw "ANDROID_HOME/ANDROID_SDK_ROOT not set and no local.properties. Install Android SDK 35 + Build Tools 35.0.0."
}

Write-Host "== gradle :app:assembleDebug =="
gradle --no-daemon --stacktrace :app:assembleDebug

$Apk = Join-Path $Root "app/build/outputs/apk/debug/app-debug.apk"
if (-not (Test-Path -LiteralPath $Apk)) { throw "APK not found at $Apk" }
Write-Host "APK ready: $Apk"
