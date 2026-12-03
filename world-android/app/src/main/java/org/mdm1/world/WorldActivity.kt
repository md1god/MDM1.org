package org.mdm1.world

import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback

class WorldActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private lateinit var adBlocker: AdBlocker

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContentView(R.layout.activity_world)

        adBlocker = AdBlocker(applicationContext)
        webView = findViewById(R.id.world_web_view)
        configureWebView(webView)

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    /* Kiosk: consume back. Only navigate inside the WebView; never finish(). */
                    if (webView.canGoBack()) webView.goBack()
                }
            }
        )

        webView.loadUrl(START_URL)
        enableKiosk()
    }

    private fun configureWebView(webView: WebView) {
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        webView.settings.apply {
            javaScriptEnabled = true                 /* PWA + /world/pwa.js + /world/sw.js need JS */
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

        webView.webViewClient = WorldWebViewClient(adBlocker)
        webView.webChromeClient = WebChromeClient()   /* default: no new windows */
        webView.isLongClickable = true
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
            webView.destroy()
        } catch (_: Throwable) { }
        super.onDestroy()
    }

    companion object {
        const val START_URL = "https://mdm1.org/world/"
        const val SHELL_UA_TOKEN = "MDM1WorldAndroid"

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
