package org.mdm1.world

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.ByteArrayInputStream

class WorldWebViewClient(private val adBlocker: AdBlocker) : WebViewClient() {

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        return if (adBlocker.shouldBlock(request.url.toString())) adBlocker.emptyResponse() else super.shouldInterceptRequest(view, request)
    }

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        val url = request.url.toString()
        if (!request.isForMainFrame) return false       /* iframes in /world intentionally load apps; ads still blocked */
        if (url == "about:blank") return false
        if (isAllowedWorldUrl(request.url)) return false
        return true                                     /* main WebView stays on https://mdm1.org/world/ */
    }

    override fun onPageFinished(view: WebView, url: String) {
        super.onPageFinished(view, url)
        view.evaluateJavascript(adBlocker.hideAdsJavascript, null)
    }

    override fun onReceivedSslError(view: WebView, handler: android.webkit.SslErrorHandler, error: android.net.http.SslError) {
        handler.cancel()
    }

    private fun isAllowedWorldUrl(uri: Uri): Boolean {
        if (uri.scheme != "https") return false
        if (uri.host != WorldActivity.START_URL.let { Uri.parse(it).host }) return false
        val path = uri.path ?: ""
        return path == "/world" || path.startsWith("/world/")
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
          var SEL='.adsbygoogle, ins.adsbygoogle, [id^="google_ads_"], [id^="google_ad"], [id*="ad-slot"], [data-ad-slot], [data-ad-client], [data-ad], .advertisement, .advertising, .ad-banner, .ad-container, .ad-wrapper, .ads, .ad, .sponsored, [aria-label*="advertisement" i], iframe[src*="doubleclick"], iframe[src*="googlesyndication"], iframe[src*="googleadservices"]';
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
            "amplitude.com", "plausible.io", "scorecardresearch.com", "adnxs.com", "taboola.com", "outbrain.com"
        )
    }
}
