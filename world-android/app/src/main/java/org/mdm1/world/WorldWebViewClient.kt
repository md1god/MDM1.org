package org.mdm1.world

import android.content.Context
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.ByteArrayInputStream

class WorldWebViewClient(
    private val adBlocker: AdBlocker,
    private val onOnionNavigation: (String) -> Unit = {},
    private val onPageError: (String?) -> Unit = {},
    private val navigationMode: () -> Boolean = { false } // false = WORLD kiosk shell; true = NATIVE_DIRECT WebView
) : WebViewClient() {

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        return if (adBlocker.shouldBlock(request.url.toString())) adBlocker.emptyResponse() else super.shouldInterceptRequest(view, request)
    }

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        val uri = request.url
        val url = uri.toString()

        /* `.onion` inside sandboxed iframes or native WebView: notify, never silently fall back to clearnet.
           network-security-config allows cleartext ONLY for `.onion`; no `handler.proceed`, no external app. */
        if (OrbotProxy.isOnionUrl(uri)) {
            try { onOnionNavigation(url) } catch (_: Throwable) { }
        }

        if (!request.isForMainFrame) return false       /* iframes in /world intentionally load apps; ads still blocked */
        if (url == "about:blank") return false

        if (navigationMode()) {
            /* NATIVE_DIRECT: still inside WebView. No external browser, no `ACTION_VIEW`, no `startActivity`, no JS/data/file. */
            if (isSafeDirectUrl(uri)) return false
            onPageError("Blocked unsafe navigation. Native WebView allows only HTTPS + `.onion` over Orbot. App not closed.")
            return true
        }

        /* WORLD mode: main WebView stays on https://mdm1.org/world/. Sites requiring no iframe use MDM1AndroidShell.openNative(). */
        if (isAllowedWorldUrl(uri)) return false
        onPageError("Blocked main-frame navigation. Main WebView stays on https://mdm1.org/world/; use native direct WebView. App not closed.")
        return true
    }

    override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
        super.onPageStarted(view, url, favicon)
        onPageError(null)
        if (OrbotProxy.isOnionUrl(Uri.parse(url))) {
            try { onOnionNavigation(url) } catch (_: Throwable) { }
        }
    }

    override fun onPageFinished(view: WebView, url: String) {
        super.onPageFinished(view, url)
        view.evaluateJavascript(adBlocker.hideAdsJavascript, null)
        if (!navigationMode() && isWorldPage(url)) {
            /* Runtime-only injection; `/world/` files are not modified. Adds a native fallback for X-Frame-Options/CSP. */
            view.evaluateJavascript(NATIVE_FALLBACK_JAVASCRIPT, null)
        }
    }

    override fun onReceivedSslError(view: WebView, handler: android.webkit.SslErrorHandler, error: android.net.http.SslError) {
        handler.cancel()                                /* never `proceed()`, never leave app, never startActivity */
        onPageError("SSL error; page blocked. " + safeMessage(error.toString()))
    }

    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
        super.onReceivedError(view, request, error)
        if (!request.isForMainFrame) return             /* iframe errors should not kick user out */
        view.stopLoading()
        onPageError(
            "Network error " + error.errorCode + ": " + safeMessage(error.description?.toString()) +
                " for " + safeMessage(request.url.toString())
        )
    }

    override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
        super.onReceivedHttpError(view, request, errorResponse)
        if (!request.isForMainFrame) return
        onPageError("HTTP " + errorResponse.statusCode + ": " + safeMessage(errorResponse.reasonPhrase) + " for " + safeMessage(request.url.toString()))
    }

    private fun safeMessage(value: String?): String = value.orEmpty().replace('\n', ' ').replace('\r', ' ').take(240)

    private fun isWorldPage(url: String): Boolean = try {
        val u = Uri.parse(url)
        u.scheme == "https" && u.host == WORLD_HOST && (u.path == "/world" || u.path.orEmpty().startsWith("/world/"))
    } catch (_: Throwable) {
        false
    }

    private fun isAllowedWorldUrl(uri: Uri): Boolean {
        if (uri.scheme != "https") return false
        if (uri.host != WORLD_HOST) return false
        val path = uri.path ?: ""
        return path == "/world" || path.startsWith("/world/")
    }

    /** Native direct mode still restricts scheme + host; it does not `startActivity` or open external apps. */
    private fun isSafeDirectUrl(uri: Uri): Boolean {
        val raw = uri.toString()
        if (raw.length > 2048 || CONTROL_CHARS.containsMatchIn(raw)) return false
        val scheme = uri.scheme?.lowercase() ?: return false
        val host = uri.host?.lowercase() ?: return false
        if (host.isEmpty() || uri.userInfo.orEmpty().isNotEmpty()) return false
        if (isPrivateHost(host)) return false
        if (scheme == "https") return true
        if (scheme == "http" && OrbotProxy.isOnionHost(host)) return true     // Tor onion; no clearnet fallback
        return false
    }

    private fun isPrivateHost(host: String): Boolean {
        val h = host.trim().lowercase().removePrefix("[").removeSuffix("]").removeSuffix(".")
        if (h.isEmpty()) return true
        if (h == "localhost" || h == "localhost.localdomain" || h == "::1" || h == "::" || h == "0.0.0.0" || h == "0177.0.0.1" || h == "2130706433") return true
        if (h == "0x7f000001" || h.startsWith("0x7f")) return true
        if (h.startsWith("127.") || h.startsWith("10.") || h.startsWith("0.") || h.startsWith("169.254.") || h.startsWith("192.168.") || h.startsWith("::ffff:")) return true
        if (h.startsWith("fc") && h.contains(':') || h.startsWith("fd") && h.contains(':') || h.startsWith("fe80:") || h.startsWith("fe90:") || h.startsWith("fea0:") || h.startsWith("feb0:")) return true
        val m = Regex("^172\\.(\\d{1,3})\\.").find(h)
        if (m != null && (m.groupValues[1].toIntOrNull() ?: -1) in 16..31) return true
        val m100 = Regex("^100\\.(\\d{1,3})\\.").find(h)
        if (m100 != null && (m100.groupValues[1].toIntOrNull() ?: -1) in 64..127) return true
        if (Regex("(^|\\.)(localhost|local|internal|intranet|lan|home|corp|test|invalid)$").containsMatchIn(h)) return true
        return false
    }

    companion object {
        private const val WORLD_HOST = "mdm1.org"
        private val CONTROL_CHARS = Regex("[\\u0000-\\u001F\\u007F]")

        private const val NATIVE_FALLBACK_JAVASCRIPT = """
            (function(){
              var frame=document.getElementById('world-frame');
              var help=document.getElementById('world-frame-help');
              if(!frame || !help || !window.MDM1AndroidShell) return;
              if(document.getElementById('mdm1-native-direct-fallback')) return;
              var b=document.createElement('button');
              b.id='mdm1-native-direct-fallback'; b.type='button'; b.textContent='فتح WebView مباشر';
              b.style.cssText='margin:8px 0;padding:8px 10px;background:#241D0D;color:#E8D5A3;border:1px solid #C9A84C;border-radius:8px';
              b.onclick=function(){var src=frame.src||'';if(src&&src!=='about:blank')window.MDM1AndroidShell.openNative(src);};
              help.appendChild(document.createElement('br')); help.appendChild(b);
              frame.addEventListener('error',function(){if(frame.src&&frame.src!=='about:blank')window.MDM1AndroidShell.openNative(frame.src);});
            })();
        """.trimIndent()
    }
}

class AdBlocker(context: Context) {
    private val blockedHosts: Set<String> = loadBlockedHosts(context)

    fun shouldBlock(urlString: String): Boolean {
        return try {
            val uri = Uri.parse(urlString)
            val scheme = uri.scheme?.lowercase() ?: ""
            if (scheme != "http" && scheme != "https") return false
            val host = uri.host?.lowercase() ?: return true
            if (isBlockedHost(host)) return true
            val lower = urlString.lowercase()
            if (lower.contains("googlesyndication") || lower.contains("doubleclick") || lower.contains("google-adservices")) return true
            if (lower.contains("google-analytics") || lower.contains("googletagmanager") || lower.contains("adsbygoogle")) return true
            if (lower.contains("analytics.tiktok.com") || lower.contains("ads.tiktok.com") || lower.contains("ads-api.tiktok.com")) return true
            if (lower.contains("/ads/") || lower.contains("/ad/") || lower.contains("advertising") || lower.contains("/analytics") || lower.contains("/tracking") || lower.contains("/pixel") || lower.contains("tracker")) return true
            false
        } catch (_: Throwable) {
            false
        }
    }

    private fun isBlockedHost(host: String): Boolean {
        val h = host.removePrefix("www.")
        return blockedHosts.any { h == it || h.endsWith(".$it") }
    }

    fun emptyResponse(): WebResourceResponse {
        return WebResourceResponse("text/plain", "utf-8", 200, "Blocked", emptyMap(), ByteArrayInputStream(ByteArray(0)))
    }

    private fun loadBlockedHosts(context: Context): Set<String> {
        return try {
            context.assets.open("adblock_hosts.txt").bufferedReader().use { reader ->
                reader.readLines().map { it.trim().lowercase() }.filter { it.isNotEmpty() && !it.startsWith("#") }.toSet()
            }
        } catch (_: Throwable) {
            DEFAULT_BLOCKED
        }
    }

    val hideAdsJavascript: String = """
        (function(){
          var SEL='.adsbygoogle, ins.adsbygoogle, [id^="google_ads_"], [id^="google_ad"], [id*="ad-slot"], [data-ad-slot], [data-ad-client], [data-ad], .advertisement, .advertising, .ad-banner, .ad-container, .ad-wrapper, .ads, .ad, .sponsored, [aria-label*="advertisement" i], iframe[src*="doubleclick"], iframe[src*="googlesyndication"], iframe[src*="googleadservices"], iframe[src*="analytics.tiktok.com"], iframe[src*="ads.tiktok.com"], iframe[src*="ads-api.tiktok.com"], #masthead-ad, ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-promoted-sparkles-web-renderer, ytd-promoted-video-renderer, ytd-display-ad-renderer, ytd-banner-promo-renderer, ytd-companion-slot-renderer, ytd-action-companion-ad-renderer, ytd-player-legacy-desktop-watch-ads-renderer, .ytp-ad-module, .ytp-ad-overlay-slot, .ytp-ad-overlay-container, .ytp-ad-image-overlay, .ytp-ad-text-overlay, .ytp-ad-player-overlay, .ytp-ad-progress-list, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-ad-button, .ytp-ad-preview-container, .ytp-ad-preview-text, [data-e2e="banner-ad"], [data-e2e="video-ad"], [data-e2e="ad"], [data-e2e*="ad-"], [data-e2e^="ad"], [data-e2e$="-ad"], .tiktok-ad, #tiktok-ad';
          function sweep(){
            try {
              var s=document.getElementById('mdm1-adblock-style');
              if(!s){ s=document.createElement('style'); s.id='mdm1-adblock-style'; (document.head||document.documentElement).appendChild(s); }
              s.textContent=SEL+'{display:none!important;visibility:hidden!important;height:0!important;width:0!important;overflow:hidden!important;}';
              document.querySelectorAll(SEL).forEach(function(el){ try{ el.remove(); }catch(e){ el.style.display='none'; } });
            } catch(e) {}
          }
          sweep(); setTimeout(sweep,400); setTimeout(sweep,1200);
          if(document.readyState!=='loading'){sweep();} else { document.addEventListener('DOMContentLoaded', sweep); }
        })();
    """.trimIndent()

    companion object {
        private val DEFAULT_BLOCKED = setOf(
            "doubleclick.net", "googlesyndication.com", "googleadservices.com", "google-analytics.com",
            "googletagmanager.com", "adservice.google.com", "connect.facebook.net", "facebook.net",
            "static.cloudflareinsights.com", "clarity.ms", "hotjar.com", "segment.com", "mixpanel.com",
            "amplitude.com", "plausible.io", "scorecardresearch.com", "adnxs.com", "taboola.com", "outbrain.com",
            "analytics.tiktok.com", "ads.tiktok.com", "ads-api.tiktok.com", "ads.google.com", "pagead2.googlesyndication.com"
        )
    }
}
