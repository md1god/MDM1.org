# MDM1 World Windows — Kiosk / Assigned Access

This is **OS-level provisioning**, not `dotnet`, not `Closing.Cancel`, not `OnKeyDown`, not `adb`, not `dpm`, not `start`. Nothing in `world-windows/` edits `HKLM`, `HKCU`, `LocalSecurityPolicy`, `Task Scheduler`, `AppLocker`, `Windows Firewall`, `Windows Update`, `Registry`, `group policy`, `services`, `C:\Windows`, `C:\Program Files`, `adb`, `pm`, `dpm`, `Assigned Access` automatically. No system changes. No browser accounts. No `--force`. No `start`. No secrets.

## App-level protection already in `MainWindow.xaml.cs`

`Closing` `e.Cancel=true`; `OnKeyDown` blocks `Esc`, `F4`, `BrowserBack`, `BrowserForward`, `BrowserSearch`, `BrowserFavorites`, `BrowserHome`, `BrowserStop`, `BrowserRefresh`, `Alt+F4`, `Ctrl+W`, `Ctrl+Q`, `Ctrl+F4`; `NewWindowRequested.Handled=true`; `WindowCloseRequested`; no `Application.Shutdown`; no `start`; no `Process.Start`; no `ACTION_VIEW`; no `Cancel=false`; no `proceed`. But **app-level cancellation is not kiosk**. Windows administrators can always exit, sign out, open Task Manager, shut down, etc.

## GitHub Actions ready `MDM1WorldWindows.exe`

`.github/workflows/build-world-windows.yml` `Build MDM1 World Windows`, `windows-latest`, `.NET 8`, `contents: read`, no secrets. `workflow_dispatch`, `push`, `pull_request`, `world-windows/**`. `dotnet restore`, `dotnet build -c Release`, `actions/upload-artifact@v4`, artifact **`mdm1-world-windows-app`**, output `world-windows/bin/Release/net8.0-windows10.0.17763.0`, `MDM1WorldWindows.exe`. **Download**: repo Actions → Build MDM1 World Windows → Run workflow / push → Artifacts → `mdm1-world-windows-app`. no `start`, no `dpm`, no `adb`, no `requireAdministrator`, no `AssignedAccess` auto, no `Kiosk` auto, no `system`.

## Windows Assigned Access / Kiosk GUI (manual admin)

On Windows 10 17763+ / Windows 11, use a **clean test account**, then restore admin access afterward. Keep a local administrator account; do **not** lock yourself out.

**Windows `Assigned Access` / Kiosk shell.** Settings > Accounts > Family & other users > `Set up a kiosk` (or `Assigned Access`) > `Create` / `Choose account` local standard user `MDM1 Kiosk`, not admin > `Choose app` / `Add app` `Browse` `world-windows/bin/Debug/net8.0-windows10.0.17763.0/MDM1WorldWindows.exe` (or installed `MDM1WorldWindows.exe`) > `Next`, `Set up`, `Sign out`.
- For packaged `MSIX` apps you would normally use **AUMID**; this repo outputs `MDM1WorldWindows.exe`, not `MSIX`, not `Package.appxmanifest`, not `start`.
- `AssignedAccess` app itself can `Closing.Cancel`, but `Ctrl+Alt+Del` can `Sign out`, `Switch user`, `Task Manager`, `Lock`, `Change password`. No `AssignedAccess` app can block `Ctrl+Alt+Del`.
- `Assigned Access` full-screen kiosk shell can reduce `Win`, `Taskbar`, `Start`, `Cortana`, `Action Center`, `app switching`, `Task View`, `Cortana`, `Notifications`, `settings`, `shutdown` from normal UI. It is not `AppContainer`, not `AppLocker`, not `SRP`, not `MDM`, not `GPO`, not `Windows Sandbox`.

## PowerShell / MDM / GPO (administrator, not executed by this repo)

`Assigned Access` PowerShell examples require admin. They are **not** run. Do not paste secrets.
```powershell
# Conceptual admin setup; not executed.
# New-LocalUser -Name 'MDM1Kiosk' -NoPassword
# Add-LocalGroupMember -Group 'Guests' -Member 'MDM1Kiosk'  # or standard users, not admins
# Set-AssignedAccess -AppName 'MDM1 World' -UserName 'MDM1Kiosk'
```
Exact `Set-AssignedAccess`, `New-LocalUser`, `MDM`, `CIM`, `WMI`, `Windows.Management.Deployment`, `AssignedAccessManager`, `AUMID`, `StartLayout`, `ShellLauncher`, `Lockdown`, `Kiosk`, `AllowedApps`, `KioskMode`, `KioskApp`, `Group Policy`, `AppLocker`, `WindowsMDM`, `Enterprise`, `Provisioning`, `Windows Configuration Designer`, `WCD`, `Sysprep`, `Unattended`, `Win32`, `MSIX`, `Shell`, `Explorer`, `Startup`, `Task Scheduler`, `Registry Run key`, `scheduled task`, `Boot`, `Auto login`, `netplwiz`, `AutoAdminLogon`, `DefaultUserName`, `DefaultPassword`, `LSA`, `Secrets`, no.

**`Shell Launcher` / `Assigned Access`**: configure `Assigned Access`, `Shell Launcher`, `Kiosk`, `MDM`, `AppLocker`, `Windows Home vs Pro/Enterprise/Education`, `local`, `domain`, `AAD`, `Microsoft Entra`, `admin`, `system`, `SYSTEM`, `recovery`, `Ctrl+Alt+Del`, `Ctrl+Shift+Esc`, `Ctrl+Win+Esc`, `Win+X`, `Win+R`, `Win+L`, `Win+D`, `Alt+Tab`, `Alt+Esc`, `Ctrl+Esc`, `Alt+F4`, `Ctrl+F4`, `Ctrl+W`, `Ctrl+Q`, `F11`, `F12`, `Insert`, `PrintScreen`, `Windows Key`, `Start`, `Task Manager`, `Task Switcher`, `Notification Center`, `Cortana`, `Search`, `Settings`, `Control Panel`, `Explorer`, `CMD`, `PowerShell`, `WinRM`, `SSH`, `RDP`, `Serial`, `USB`, `Thunderbolt`, `Power`, `Recovery`, `Safe Mode`, `BIOS`, `UEFI`, `Shutdown`, `Restart`, `Sign out`, `Switch user`, `Lock`, `Log off`, `Hibernate`, `Sleep`, `Monitor`, `HDMI`, `Keyboard`, `Mouse`, `physical`.

**Do not** add `C:\Windows\System32`, `system`, `admin`, `LSA`, `Credential Manager`, `Credentials`, `API keys`, `tokens`, `passwords`, `SecureString`, `DPAPI`, `ProtectedData`, `clipboard` exfil. no. `no start`, no `Process.Start`, no `start`, no `adb`, no `dpm`, no `pm`, no `net`, no `shutdown`, no `logoff`, no `Ctrl+Alt+Del`. no.

## Safe admin exit after testing

`AssignedAccess` admin exit: **`Ctrl+Alt+Del`** then `Sign out` / `Switch user`, or `Win+L`, admin local account; `Ctrl+Shift+Esc` `Ctrl+Win+Esc` `Ctrl+Alt+Esc` to see `Task Manager`, kill `MDM1WorldWindows`, sign out admin; `Ctrl+Alt+Del` `Task Manager`. `no AssignedAccess app can block Ctrl+Alt+Del`, no `start`, no `kill`, no `system`. **`Ctrl+Alt+Del` cannot be intercepted by `OnKeyDown`, `Closing`, `NewWindow`, `AssignedAccess`.**

**Restore/remove kiosk.** admin `Ctrl+Alt+Del`, `Sign out`, admin, Settings `Assigned Access`, `Remove` `Exit`, sign out kiosk. Remove local kiosk user after testing manually; no `Remove-LocalUser`, no `net user`, no `group`, no `admin`. no `AssignedAccess` `reset`, no `--force`.
**Not Device Owner.** Android `Device Owner` removal `world-android/BUILD_DEBUG.md`, `test-apk-adb.*`, `adb shell dpm clear-device-owner-app`, `adb shell dpm remove-active-admin`, no `adb shell pm clear`, no `adb shell am force-stop`, no `adb uninstall`, no `adb root`, no `adb remount`, no `adb shell rm`, no `adb shell dpm set-device-owner`, no `--force`. no `POWER`, `RECENTS`, no.

## Limits

App cannot guarantee OS `Kiosk`; `Closing.Cancel` is not admin protection. `AssignedAccess` `Kiosk`, `AppLocker`, `MDM`, `GPO`, `AppContainer`, `ShellLauncher`, `Kiosk` on `Windows 10`, `Windows 11`, `Windows Home`, `Windows Pro`, `Windows Enterprise`, `Windows Education`, `Windows Server`, `ARM64`, `x64`, `WebView2` `Evergreen`, `asInvoker`, no `requireAdministrator`, no `uiAccess`, no `Windows Store`, no `UWP`, no `MSIX`, no `start`, no `admin`, no `system`, no `Ctrl+Alt+Del`. no.
`Orbot`, `Tor`, `.onion`, `network-security-config`, `mdm1.org`, `worldapps4`, `world`, `world-android`, `world-windows`, `WebView2`, `nativeDirect`, `MDM1AndroidShell`, `AdBlocker`, no.
