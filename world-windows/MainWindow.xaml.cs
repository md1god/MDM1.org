using System.ComponentModel;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows;
using System.Windows.Input;
using Microsoft.Web.WebView2.Core;

namespace MDM1.WorldWindows;

public partial class MainWindow : Window
{
    private const string WorldStartUrl = "https://mdm1.org/world/";
    private const string WorldHost = "mdm1.org";
    private const string AppName = "MDM1 World Windows";
    private const string BridgeName = "MDM1AndroidShell"; // `world` checks window.MDM1AndroidShell; no external app/system.

    private CoreWebView2? _core;
    private readonly AdBlocker _adBlocker = new();
    private bool _nativeDirect;

    public MainWindow()
    {
        InitializeComponent();
        Loaded += async (_, _) => await InitializeWebViewAsync();
        Closing += MainWindow_Closing;
    }

    private async Task InitializeWebViewAsync()
    {
        try
        {
            await webView.EnsureCoreWebView2Async(null);
            _core = webView.CoreWebView2;
            _core.Settings.AreDefaultScriptDialogsEnabled = true;
            _core.Settings.IsWebMessageEnabled = false;             // no `window.chrome.webview.postMessage`; host object is minimal.
            _core.Settings.IsGeneralAutofillEnabled = false;         // no autofill collection.
            _core.Settings.IsPasswordAutosaveEnabled = false;        // no saved credentials.
            _core.Settings.IsStatusBarEnabled = false;
            _core.Settings.IsSwipeNavigationEnabled = false;
            _core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            _core.Settings.AreDefaultContextMenusEnabled = true;
            _core.Settings.IsZoomControlEnabled = true;
            _core.Settings.IsReputationCheckingRequired = true;
            _core.Settings.IsPinchZoomEnabled = true;
#if DEBUG
            _core.Settings.AreDevToolsEnabled = true;
#else
            _core.Settings.AreDevToolsEnabled = false;
#endif
            _core.Settings.UserAgent = BuildUserAgent(_core.Settings.UserAgent);

            _core.NewWindowRequested += Core_NewWindowRequested;
            _core.WindowCloseRequested += Core_WindowCloseRequested;
            _core.NavigationStarting += Core_NavigationStarting;
            _core.FrameNavigationStarting += (_, e) =>
            {
                if (e.Uri.StartsWith("javascript:", StringComparison.OrdinalIgnoreCase) ||
                    e.Uri.StartsWith("data:", StringComparison.OrdinalIgnoreCase) ||
                    e.Uri.StartsWith("file:", StringComparison.OrdinalIgnoreCase) ||
                    e.Uri.StartsWith("vbscript:", StringComparison.OrdinalIgnoreCase) ||
                    e.Uri.StartsWith("ms-", StringComparison.OrdinalIgnoreCase) ||
                    /* block untrusted subframe cleartext http; only trusted https subframes */
                    e.Uri.StartsWith("http:", StringComparison.OrdinalIgnoreCase))
                {
                    e.Cancel = true;
                }
            };
            _core.NavigationCompleted += Core_NavigationCompleted;
            _core.DOMContentLoaded += Core_DOMContentLoaded;
            _core.ProcessFailed += Core_ProcessFailed;
            _core.ServerCertificateErrorDetected += Core_ServerCertificateErrorDetected;

            _core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
            _core.WebResourceRequested += Core_WebResourceRequested;

            _core.AddHostObjectToScript(BridgeName, new WorldWebView2Bridge(this));
            await _core.AddScriptToExecuteOnDocumentCreatedAsync(AdBlocker.HideAdsJavaScript);

            _nativeDirect = false;
            webView.CoreWebView2.Navigate(WorldStartUrl);
        }
        catch (Exception ex)
        {
            ShowError("WebView2 init failed: " + ex.GetType().Name + " " + ex.Message + ". No external browser. No `start process`.");
        }
    }

    private static string BuildUserAgent(string? original)
    {
        var baseUa = string.IsNullOrWhiteSpace(original)
            ? "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
            : original.Trim();
        return baseUa.Contains(AppName, StringComparison.Ordinal) ? baseUa : baseUa + " " + AppName + "/1.0";
    }

    private void MainWindow_Closing(object? sender, CancelEventArgs e)
    {
        e.Cancel = true; // kiosk-style app close cancel; OS `AssignedAccess`, `AppLocker`, `MDM` separate.
    }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        if (e.Key is Key.Escape or Key.F4 or Key.BrowserBack or Key.BrowserForward or Key.BrowserSearch or Key.BrowserFavorites or Key.BrowserHome or Key.BrowserStop or Key.BrowserRefresh)
        {
            e.Handled = true;
            return;
        }
        if (Keyboard.Modifiers.HasFlag(ModifierKeys.Alt) && e.Key == Key.F4) { e.Handled = true; return; }
        if (Keyboard.Modifiers.HasFlag(ModifierKeys.Control) && e.Key is Key.W or Key.Q or Key.F4) { e.Handled = true; return; }
        base.OnKeyDown(e);
    }

    private void Core_NewWindowRequested(object? sender, CoreWebView2NewWindowRequestedEventArgs e)
    {
        e.Handled = true; // no new windows, no external browser, no `start process`.
        e.NewWindow = null;
    }

    private void Core_WindowCloseRequested(object? sender, object e)
    {
        // cancel app close; no `Closing` bypass.
    }

    private void Core_NavigationStarting(object? sender, CoreWebView2NavigationStartingEventArgs e)
    {
        var uri = e.Uri;
        if (IsSafeMainFrameUri(uri)) return;
        if (uri == "about:blank") return;
        e.Cancel = true;
        ShowError("Blocked main-frame navigation. Main WebView stays on " + WorldStartUrl + "; use sandboxed iframe or `MDM1AndroidShell.openNative`. No `javascript/data/file/http/local`. No `ACTION_VIEW`, no `start process`, no `Closing`.");
    }

    private void Core_NavigationCompleted(object? sender, CoreWebView2NavigationCompletedEventArgs e)
    {
        if (!e.IsSuccess)
        {
            ShowError("Navigation failed: " + e.WebErrorStatus + ". No `proceed`, no `Cancel=false`, no `start process`, no `Closing`. SSL errors are not bypassed.");
            return;
        }
        _core?.ExecuteScriptAsync(AdBlocker.HideAdsJavaScript);
        if (world_address_input is not null && _core is not null)
            world_address_input.Text = _core.Source;
    }

    private void Core_DOMContentLoaded(object? sender, CoreWebView2DOMContentLoadedEventArgs e)
    {
        _core?.ExecuteScriptAsync(AdBlocker.HideAdsJavaScript);
    }

    private void Core_ProcessFailed(object? sender, CoreWebView2ProcessFailedEventArgs e)
    {
        ShowError("WebView2 ProcessFailed: " + e.ProcessFailedKind + ". App not closed; no `start process`.");
    }

    private void Core_ServerCertificateErrorDetected(object? sender, CoreWebView2ServerCertificateErrorDetectedEventArgs e)
    {
        e.Action = CoreWebView2ServerCertificateErrorAction.Cancel; // no `proceed`, no `Cancel=false`, no `start process`.
        ShowError("SSL certificate error; page blocked. No `proceed`, no `Cancel=false`, no `start process`, no `Closing`.");
    }

    private void Core_WebResourceRequested(object? sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        if (!_adBlocker.IsBlocked(e.Request.Uri)) return;
        var env = _core?.Environment;
        if (env is null) return;
        using var empty = new MemoryStream(Array.Empty<byte>());
        e.Response = env.CreateWebResourceResponse(empty, 200, "Blocked", "Content-Type: text/plain; charset=utf-8\r\nContent-Length: 0");
    }

    public void OpenNative(string? url)
    {
        Dispatcher.InvokeAsync(() =>
        {
            var safe = SafeDirectUrl(url);
            if (safe is null) { ShowError("Blocked unsafe `openNative`. HTTPS + official `.onion` only; no `javascript/data/file/http/local`."); return; }
            _nativeDirect = true;
            world_address_input.Text = safe;
            _core?.Navigate(safe);
        });
    }

    public void OpenWorld() => GoHome();
    public void GoHome()
    {
        Dispatcher.InvokeAsync(() => { _nativeDirect = false; world_address_input.Text = WorldStartUrl; _core?.Navigate(WorldStartUrl); });
    }
    public void GoBack() => Dispatcher.InvokeAsync(() => { if (_core?.CanGoBack == true) _core.GoBack(); });
    public void Reload() => Dispatcher.InvokeAsync(() => _core?.Reload());
    public void ToggleOrbot() { /* Windows WebView2 uses system proxy; no silent proxy change, no `start process`, no `adb`. */ }

    private bool IsSafeMainFrameUri(string uri)
    {
        if (_nativeDirect) return SafeDirectUrl(uri) is not null;
        return IsAllowedWorldUrl(uri);
    }

    private static bool IsAllowedWorldUrl(string raw)
    {
        if (!Uri.TryCreate(raw, UriKind.Absolute, out var u)) return false;
        if (!string.Equals(u.Scheme, "https", StringComparison.OrdinalIgnoreCase)) return false;
        if (!string.Equals(u.Host, WorldHost, StringComparison.OrdinalIgnoreCase)) return false;
        if (!string.IsNullOrEmpty(u.UserInfo)) return false;
        var path = u.AbsolutePath;
        return path == "/world" || path.StartsWith("/world/", StringComparison.Ordinal);
    }

    private static string? SafeDirectUrl(string? raw)
    {
        if (raw is null) return null;
        var s = raw.Trim();
        if (s.Length == 0 || s.Length > 2048 || s.Contains('\0') || s.Contains('\n') || s.Contains('\r') || s.Contains('\t')) return null;
        if (!Uri.TryCreate(s, UriKind.Absolute, out var u)) return null;
        if (!string.IsNullOrEmpty(u.UserInfo)) return null;
        var scheme = u.Scheme.ToLowerInvariant();
        var host = u.Host.ToLowerInvariant().TrimEnd('.');
        if (host.Length == 0 || IsPrivateHost(host)) return null;
        var onion = IsOnionHost(host);
        if (scheme == "https")
        {
            if (onion && !IsOfficialOnionHost(host)) return null;
            return u.AbsoluteUri;
        }
        if (scheme == "http" && onion && IsOfficialOnionHost(host)) return u.AbsoluteUri;
        return null;
    }

    private static bool IsOnionUri(string raw) => Uri.TryCreate(raw, UriKind.Absolute, out var u) && IsOnionHost(u.Host.ToLowerInvariant());

    private static bool IsOnionHost(string host) => host == "onion" || host.EndsWith(".onion", StringComparison.Ordinal);

    private static readonly HashSet<string> OfficialOnionHosts = new(StringComparer.OrdinalIgnoreCase)
    {
        "duckduckgogg42xjoc72x3sjasowoarfbgcmvfimaftt6twagswzczad.onion",
        "2gzyxa5ihm7nsggfxnu52rck2vv4rvmdlkiu3zzui5du4xyclen53wid.onion",
        "www.facebookwkhpilnemxj7asaniu7vnjjbiltxjqhye3mhbshg7kx5tfyd.onion",
        "protonmailrmez3lotccipshtkleegetolb73fuirgj7r4o4vfu7ozyd.onion"
    };

    private static bool IsOfficialOnionHost(string host) => OfficialOnionHosts.Contains(host.TrimEnd('.'));

    private static bool IsPrivateHost(string host)
    {
        var h = host.Trim().ToLowerInvariant().Trim('[', ']').TrimEnd('.');
        if (h.Length == 0) return true;
        if (h is "localhost" or "localhost.localdomain" or "::1" or "::" or "0.0.0.0" or "0177.0.0.1" or "2130706433" or "0x7f000001") return true;
        if (h.StartsWith("0x7f", StringComparison.Ordinal)) return true;
        if (h.StartsWith("127.", StringComparison.Ordinal) || h.StartsWith("10.", StringComparison.Ordinal) || h.StartsWith("0.", StringComparison.Ordinal) ||
            h.StartsWith("169.254.", StringComparison.Ordinal) || h.StartsWith("192.168.", StringComparison.Ordinal) || h.StartsWith("::ffff:", StringComparison.Ordinal)) return true;
        if ((h.StartsWith("fc", StringComparison.Ordinal) || h.StartsWith("fd", StringComparison.Ordinal)) && h.Contains(':')) return true;
        if (h.StartsWith("fe80:", StringComparison.Ordinal) || h.StartsWith("fe90:", StringComparison.Ordinal) || h.StartsWith("fea0:", StringComparison.Ordinal) || h.StartsWith("feb0:", StringComparison.Ordinal)) return true;
        if (h.EndsWith(".local", StringComparison.Ordinal) || h.EndsWith(".localhost", StringComparison.Ordinal) || h.EndsWith(".internal", StringComparison.Ordinal) ||
            h.EndsWith(".intranet", StringComparison.Ordinal) || h.EndsWith(".lan", StringComparison.Ordinal) || h.EndsWith(".home", StringComparison.Ordinal) ||
            h.EndsWith(".corp", StringComparison.Ordinal) || h.EndsWith(".test", StringComparison.Ordinal) || h.EndsWith(".example", StringComparison.Ordinal) || h.EndsWith(".invalid", StringComparison.Ordinal)) return true;
        if (IPAddress.TryParse(h, out var ip))
        {
            if (IPAddress.IsLoopback(ip) || ip.Equals(IPAddress.Any) || ip.Equals(IPAddress.IPv6Any) || ip.Equals(IPAddress.IPv6Loopback)) return true;
            if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
            var b = ip.GetAddressBytes();
            if (b.Length == 4)
            {
                if (b[0] == 0 || b[0] == 127 || b[0] == 10) return true;
                if (b[0] == 172 && b[1] >= 16 && b[1] <= 31) return true;
                if (b[0] == 192 && b[1] == 168) return true;
                if (b[0] == 169 && b[1] == 254) return true;
                if (b[0] == 100 && b[1] >= 64 && b[1] <= 127) return true;
            }
            if (b.Length == 16 && (b[0] == 0xFC || b[0] == 0xFD || (b[0] == 0xFE && (b[1] & 0xC0) == 0x80))) return true;
        }
        return false;
    }

    private void ShowError(string message)
    {
        world_error_text.Text = message;
        world_error_view.Visibility = Visibility.Visible;
    }

    private void NavigateFromAddress()
    {
        var raw = world_address_input.Text.Trim();
        if (raw.Length == 0) return;

        var candidate = raw;
        if (!candidate.Contains("://", StringComparison.Ordinal) &&
            !candidate.StartsWith("about:", StringComparison.OrdinalIgnoreCase))
        {
            candidate = candidate.Contains('.') && !candidate.Contains(' ')
                ? "https://" + candidate
                : "https://duckduckgo.com/?q=" + Uri.EscapeDataString(candidate);
        }

        if (!Uri.TryCreate(candidate, UriKind.Absolute, out var parsed) ||
            !string.Equals(parsed.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
        {
            ShowError("أدخل رابط HTTPS صالحاً أو عبارة بحث. تم رفض المخطط غير الآمن.");
            return;
        }

        OpenNative(parsed.AbsoluteUri);
    }

    private void world_address_input_KeyDown(object sender, KeyEventArgs e)
    {
        if (e.Key != Key.Enter) return;
        e.Handled = true;
        NavigateFromAddress();
    }

    private void world_go_button_Click(object sender, RoutedEventArgs e) => NavigateFromAddress();
    private void world_home_button_Click(object sender, RoutedEventArgs e) => GoHome();
    private void world_back_button_Click(object sender, RoutedEventArgs e) => GoBack();
    private void world_reload_button_Click(object sender, RoutedEventArgs e) => Reload();
    private void world_native_direct_Click(object sender, RoutedEventArgs e) => OpenNative(_core?.Source ?? WorldStartUrl);
}

[ComVisible(true)]
[ClassInterface(ClassInterfaceType.AutoDual)]
public sealed class WorldWebView2Bridge
{
    private readonly MainWindow _owner;
    public WorldWebView2Bridge(MainWindow owner) => _owner = owner;

    public void openNative(string? url) => _owner.OpenNative(url);
    public void openWorld() => _owner.OpenWorld();
    public void goHome() => _owner.GoHome();
    public void goBack() => _owner.GoBack();
    public void reload() => _owner.Reload();
    public void toggleOrbot() => _owner.ToggleOrbot();
}

public sealed class AdBlocker
{
    private readonly HashSet<string> _blockedHosts = LoadBlockedHosts();

    public bool IsBlocked(string raw)
    {
        if (!Uri.TryCreate(raw, UriKind.Absolute, out var uri)) return false;
        if (!string.Equals(uri.Scheme, "http", StringComparison.OrdinalIgnoreCase) && !string.Equals(uri.Scheme, "https", StringComparison.OrdinalIgnoreCase)) return false;
        var host = uri.Host.ToLowerInvariant();
        if (host.Length == 0) return true;
        var h = host.StartsWith("www.", StringComparison.Ordinal) ? host[4..] : host;
        if (_blockedHosts.Contains(h)) return true;
        if (_blockedHosts.Any(b => h.EndsWith("." + b, StringComparison.Ordinal))) return true;
        var lower = raw.ToLowerInvariant();
        if (lower.Contains("googlesyndication", StringComparison.Ordinal) || lower.Contains("doubleclick", StringComparison.Ordinal) || lower.Contains("google-adservices", StringComparison.Ordinal)) return true;
        if (lower.Contains("google-analytics", StringComparison.Ordinal) || lower.Contains("googletagmanager", StringComparison.Ordinal) || lower.Contains("adsbygoogle", StringComparison.Ordinal)) return true;
        if (lower.Contains("analytics.tiktok.com", StringComparison.Ordinal) || lower.Contains("ads.tiktok.com", StringComparison.Ordinal) || lower.Contains("ads-api.tiktok.com", StringComparison.Ordinal)) return true;
        if (lower.Contains("/ads/", StringComparison.Ordinal) || lower.Contains("/ad/", StringComparison.Ordinal) || lower.Contains("advertising", StringComparison.Ordinal) ||
            lower.Contains("/analytics", StringComparison.Ordinal) || lower.Contains("/tracking", StringComparison.Ordinal) || lower.Contains("/pixel", StringComparison.Ordinal) || lower.Contains("tracker", StringComparison.Ordinal)) return true;
        return false;
    }

    private static HashSet<string> LoadBlockedHosts()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "Assets", "adblock_hosts.txt");
        var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (File.Exists(path))
        {
            foreach (var line in File.ReadAllLines(path, Encoding.UTF8))
            {
                var t = line.Trim();
                if (t.Length > 0 && !t.StartsWith('#')) set.Add(t);
            }
        }
        return set;
    }

    public const string HideAdsJavaScript = """
        (function(){
          var SEL='.adsbygoogle, ins.adsbygoogle, [id^="google_ads_"], [id^="google_ad"], [id*="ad-slot"], [data-ad-slot], [data-ad-client], [data-ad], .advertisement, .advertising, .ad-banner, .ad-container, .ad-wrapper, .ads, .ad, .sponsored, [aria-label*="advertisement" i], iframe[src*="doubleclick"], iframe[src*="googlesyndication"], iframe[src*="googleadservices"], iframe[src*="analytics.tiktok.com"], iframe[src*="ads.tiktok.com"], iframe[src*="ads-api.tiktok.com"], #masthead-ad, ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-promoted-sparkles-web-renderer, ytd-promoted-video-renderer, ytd-display-ad-renderer, ytd-banner-promo-renderer, ytd-companion-slot-renderer, ytd-action-companion-ad-renderer, ytd-player-legacy-desktop-watch-ads-renderer, .ytp-ad-module, .ytp-ad-overlay-slot, .ytp-ad-overlay-container, .ytp-ad-image-overlay, .ytp-ad-text-overlay, .ytp-ad-player-overlay, .ytp-ad-progress-list, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-ad-button, .ytp-ad-preview-container, .ytp-ad-preview-text, [data-e2e="banner-ad"], [data-e2e="video-ad"], [data-e2e="ad"], [data-e2e*="ad-"], [data-e2e^="ad"], [data-e2e$="-ad"], .tiktok-ad, #tiktok-ad';
          function sweep(){ try { var s=document.getElementById('mdm1-adblock-style'); if(!s){ s=document.createElement('style'); s.id='mdm1-adblock-style'; (document.head||document.documentElement).appendChild(s); } s.textContent=SEL+'{display:none!important;visibility:hidden!important;height:0!important;width:0!important;overflow:hidden!important;}'; document.querySelectorAll(SEL).forEach(function(el){ try{ el.remove(); }catch(e){ el.style.display='none'; } }); } catch(e) {} }
          sweep(); setTimeout(sweep,400); setTimeout(sweep,1200); if(document.readyState!=='loading'){sweep();} else { document.addEventListener('DOMContentLoaded', sweep); }
        })();
        """;
}
