$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    throw "dotnet SDK 8+ not found. Install .NET 8 SDK manually; this script does not install Windows components, `winget`, `WebView2` Evergreen Runtime, or touch system files."
}

Write-Host "== restore + build `MDM1WorldWindows` =="
dotnet restore "$Root/world-windows/WorldWindows.csproj"
if ($LASTEXITCODE -ne 0) { throw "dotnet restore failed" }
dotnet build "$Root/world-windows/WorldWindows.csproj" -c Debug --no-restore
if ($LASTEXITCODE -ne 0) { throw "dotnet build failed" }

$Exe = Join-Path $Root "world-windows/bin/Debug/net8.0-windows10.0.17763.0/MDM1WorldWindows.exe"
Write-Host "Build output: $Exe"
Write-Host "Requires Windows 10 17763+ + Microsoft Edge WebView2 Evergreen Runtime. No `dotnet run` external browser."
