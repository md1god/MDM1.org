package org.mdm1.world

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.widget.Button
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback

class WorldActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private lateinit var adBlocker: AdBlocker
    private lateinit var orbotToggle: Button
    private lateinit var nativeDirectButton: Button
    private lateinit var pageErrorView: TextView

    private var orbotEnabled: Boolean = false
    private var orbotBusy: Boolean = false
    private var directMode: Boolean = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContentView(R.layout.activity_world)

        adBlocker = AdBlocker(applicationContext)
        webView = findViewById(R.id.world_web_view)
        orbotToggle = findViewById(R.id.world_orbot_toggle)
        nativeDirectButton = findViewById(R.id.world_native_direct)
        pageErrorView = findViewById(R.id.world_error_view)
        configureWebView(webView)

        findViewById<Button>(R.id.world_home_button).setOnClickListener { goHome() }
        findViewById<Button>(R.id.world_back_button).setOnClickListener { goBackInside() }
        findViewById<Button>(R.id.world_reload_button).setOnClickListener { reloadPage() }
        nativeDirectButton.setOnClickListener { openCurrentNative() }
        orbotToggle.setOnClickListener {
            if (orbotBusy) return@setOnClickListener
            if (orbotEnabled) disableOrbotProxy() else enableOrbotProxy()
        }
        orbotToggle.visibility = View.VISIBLE
        nativeDirectButton.visibility = View.VISIBLE

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    /* Kiosk: consume back. Only navigate inside the WebView; never finish(). */
                    goBackInside()
                }
            }
        )

        webView.loadUrl(START_URL)
        enableKiosk()
    }

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private fun configureWebView(webView: WebView) {
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        webView.settings.apply {
            javaScriptEnabled = true                 /* PWA + /world/pwa.js + /world/sw.js + safe MDM1AndroidShell */
            domStorageEnabled = true                 /* localStorage: mdm1_world_custom_links_v1, mdm1_* PWA keys */
            databaseEnabled = true                    /* legacy DOM storage; harmless for WebView compatibility */
            allowFileAccess = false
            allowFileAccessFromFileURLs = false
            allowUniversalAccessFromFileURLs = false
            allowContentAccess = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            safeBrowsingEnabled = true
            cacheMode = WebSettings.LOAD_DEFAULT
            saveFormData = false
            userAgentString = buildUserAgent(userAgentString)
            setSupportMultipleWindows(false)         /* no popups; /world sandbox has no allow-popups */
            javaScriptCanOpenWindowsAutomatically = false
            loadsImagesAutomatically = true
            mediaPlaybackRequiresUserGesture = true
            displayZoomControls = false
            setSupportZoom(true)
        }

        webView.webViewClient = WorldWebViewClient(
            adBlocker = adBlocker,
            onOnionNavigation = { url -> runOnUiThread { handleOnionNavigation(url) } },
            onPageError = { message -> runOnUiThread { if (message == null) hidePageError() else showPageError(message) } },
            navigationMode = { directMode }
        )
        webView.webChromeClient = WebChromeClient()   /* default: no new windows */
        webView.isLongClickable = true
        /* Safe minimal bridge; removed in native direct mode. */
        webView.addJavascriptInterface(AndroidShellBridge(this), JS_BRIDGE_NAME)
    }

    /* Native WebView direct mode: sites that refuse iframe embedding are loaded in app, not external browser. */
    fun openNative(url: String?) {
        runOnUiThread {
            val safe = safeNativeUrl(url)
            if (safe == null) {
                showPageError("Blocked unsafe URL. Native WebView allows only HTTPS + `.onion` over Orbot; no javascript/data/file/http/local. App not closed.")
                return@runOnUiThread
            }
            setDirectMode(true)
            webView.stopLoading()
            hidePageError()
            webView.loadUrl(safe)
        }
    }

    fun goHome() {
        runOnUiThread {
            setDirectMode(false)
            webView.stopLoading()
            hidePageError()
            webView.loadUrl(START_URL)
        }
    }

    fun goBackInside() {
        runOnUiThread {
            if (webView.canGoBack()) webView.goBack()
        }
    }

    fun reloadPage() {
        runOnUiThread { webView.reload() }
    }

    fun toggleOrbot() {
        if (orbotBusy) return
        if (orbotEnabled) disableOrbotProxy() else enableOrbotProxy()
    }

    private fun openCurrentNative() {
        /* Runtime JS only; static `/world/` is not modified. `world-frame` current app wins when open. */
        webView.evaluateJavascript(
            "(function(){var f=document.getElementById('world-frame');var v=document.getElementById('world-viewer');var active=v&&v.classList&&v.classList.contains('active');return (active&&f&&f.src&&f.src!=='about:blank')?f.src:document.URL;})();"
        ) { result -> openNative(decodeJsString(result)) }
    }

    private fun decodeJsString(value: String?): String? {
        if (value == null || value == "null") return null
        val trimmed = value.trim()
        return try {
            org.json.JSONArray("[$trimmed]").optString(0).takeIf { it.isNotBlank() }
        } catch (_: Throwable) {
            trimmed.removePrefix("\"").removeSuffix("\"").replace("\\\"", "\"").replace("\\\\", "\\").takeIf { it.isNotBlank() }
        }
    }

    private fun setDirectMode(enabled: Boolean) {
        directMode = enabled
        try {
            if (enabled) webView.removeJavascriptInterface(JS_BRIDGE_NAME)
            else webView.addJavascriptInterface(AndroidShellBridge(this), JS_BRIDGE_NAME)
        } catch (_: Throwable) { }
        nativeDirectButton.text = if (enabled) "عارض مباشر" else "WebView مباشر"
    }

    /** Only scheme + host + no userinfo + no localhost/private + no javascript/data/blob/file/http/intent/content. */
    private fun safeNativeUrl(raw: String?): String? {
        if (raw == null) return null
        val s = raw.trim()
        if (s.isEmpty() || s.length > 2048 || Regex("[\\u0000-\\u001F\\u007F]").containsMatchIn(s)) return null
        return try {
            val u = Uri.parse(s)
            val scheme = u.scheme?.lowercase() ?: return null
            val host = u.host?.lowercase() ?: return null
            if (host.isEmpty() || u.userInfo.orEmpty().isNotEmpty()) return null
            if (isPrivateHost(host)) return null
            if (scheme == "https") return s
            if (scheme == "http" && OrbotProxy.isOnionHost(host)) return s
            null
        } catch (_: Throwable) {
            null
        }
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

    /* Optional Orbot: no proxy until user presses native `world_orbot_toggle`. */
    private fun enableOrbotProxy() {
        orbotBusy = true
        orbotToggle.isEnabled = false
        orbotToggle.text = "Orbot..."
        OrbotProxy.enableOrbotProxy { success, message ->
            runOnUiThread {
                orbotBusy = false
                orbotToggle.isEnabled = true
                if (success) {
                    orbotEnabled = true
                    orbotToggle.text = "Orbot ON"
                    hidePageError()
                } else {
                    orbotEnabled = false
                    orbotToggle.text = "Orbot / Tor"
                    showPageError("Orbot / Tor not enabled: " + (message ?: "unknown") + ". Install/start Orbot (SOCKS5 127.0.0.1:9050). App not closed.")
                }
            }
        }
    }

    private fun disableOrbotProxy() {
        orbotBusy = true
        orbotToggle.isEnabled = false
        OrbotProxy.clearOrbotProxy {
            runOnUiThread {
                orbotBusy = false
                orbotToggle.isEnabled = true
                orbotEnabled = false
                orbotToggle.text = "Orbot / Tor"
            }
        }
    }

    private fun handleOnionNavigation(url: String) {
        OrbotProxy.isSocksReachableAsync { reachable ->
            runOnUiThread {
                if (!reachable) showOrbotPrompt(url)
            }
        }
    }

    private fun showOrbotPrompt(url: String) {
        try {
            AlertDialog.Builder(this)
                .setTitle("Tor / Orbot required")
                .setMessage(
                    "هذا رابط .onion ولا يبدو أن Orbot يعمل على 127.0.0.1:9050.\n\n" +
                        url + "\n\nثبّت Orbot وشغّله، ثم اضغط «Orbot / Tor». لن تُغادر التطبيق."
                )
                .setPositiveButton("OK", null)
                .setNegativeButton("Cancel", null)
                .setCancelable(true)
                .show()
        } catch (_: Throwable) {
            showPageError("`.onion` requires Orbot SOCKS5 127.0.0.1:9050. App not closed.")
        }
    }

    private fun showPageError(message: String) {
        pageErrorView.text = message
        pageErrorView.visibility = View.VISIBLE
    }

    private fun hidePageError() {
        pageErrorView.visibility = View.GONE
        pageErrorView.text = ""
    }

    override fun onResume() {
        super.onResume()
        enableKiosk()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) enableKiosk()
    }

    private fun enableKiosk() {
        try {
            startLockTask()
            val dpm = getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
            if (dpm.isDeviceOwnerApp(packageName)) {
                val admin = ComponentName(this, WorldDeviceAdminReceiver::class.java)
                dpm.setLockTaskPackages(admin, arrayOf(packageName))
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    dpm.setLockTaskFeatures(admin, DevicePolicyManager.LOCK_TASK_FEATURE_NONE)
                }
            }
            startLockTask()
        } catch (_: Throwable) {
            /* Without Device Owner/provisioning Android shows Screen Pinning prompt; cannot force silently. */
        }
    }

    override fun onKeyEvent(event: KeyEvent): Boolean {
        if (event.action != KeyEvent.ACTION_DOWN) return super.onKeyEvent(event)
        return when (event.keyCode) {
            KeyEvent.KEYCODE_BACK,
            KeyEvent.KEYCODE_HOME,
            KeyEvent.KEYCODE_APP_SWITCH,
            KeyEvent.KEYCODE_MENU,
            KeyEvent.KEYCODE_ESCAPE,
            KeyEvent.KEYCODE_SEARCH,
            KeyEvent.KEYCODE_ALL_APPS -> true
            else -> super.onKeyEvent(event)
        }
    }

    override fun onDestroy() {
        try {
            webView.loadUrl("about:blank")
            webView.stopLoading()
            webView.webChromeClient = null
            webView.webViewClient = android.webkit.WebViewClient()
            webView.removeJavascriptInterface(JS_BRIDGE_NAME)
            webView.destroy()
        } catch (_: Throwable) { }
        super.onDestroy()
    }

    companion object {
        const val START_URL = "https://mdm1.org/world/"
        const val SHELL_UA_TOKEN = "MDM1WorldAndroid"
        const val JS_BRIDGE_NAME = "MDM1AndroidShell"

        fun buildUserAgent(original: String?): String {
            /* Real Android WebView token `wv` + app token. pwa.js detects WebView via `wv`. */
            val base = original?.trim().orEmpty().ifEmpty { "Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.0.0 Mobile Safari/537.36" }
            return if (base.contains(SHELL_UA_TOKEN)) base else "$base $SHELL_UA_TOKEN/1.0"
        }

        fun start(context: Context, kiosk: Boolean = true) {
            val intent = Intent(context, WorldActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                putExtra("kiosk", kiosk)
            }
            context.startActivity(intent)
        }
    }
}

class AndroidShellBridge(private val activity: WorldActivity) {
    @JavascriptInterface
    fun openNative(url: String?) { activity.openNative(url) }

    @JavascriptInterface
    fun openWorld() { activity.goHome() }

    @JavascriptInterface
    fun goHome() { activity.goHome() }

    @JavascriptInterface
    fun goBack() { activity.goBackInside() }

    @JavascriptInterface
    fun reload() { activity.reloadPage() }

    @JavascriptInterface
    fun toggleOrbot() { activity.toggleOrbot() }
}
