@echo off
setlocal
set SCRIPT_DIR=%~dp0
set ROOT=%SCRIPT_DIR%..
where dotnet >nul 2>&1 || (
  echo dotnet SDK 8+ not found. Install .NET 8 SDK manually; no system install.
  exit /b 1
)
dotnet restore "%ROOT%\world-windows\WorldWindows.csproj" || exit /b 1
dotnet build "%ROOT%\world-windows\WorldWindows.csproj" -c Debug --no-restore || exit /b 1
echo Build output: %ROOT%\world-windows\bin\Debug\net8.0-windows10.0.17763.0\MDM1WorldWindows.exe
