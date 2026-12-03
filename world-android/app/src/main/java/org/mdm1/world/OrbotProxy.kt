package org.mdm1.world

import android.os.Handler
import android.os.Looper
import android.net.Uri
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.Executor

/**
 * Optional Orbot proxy support. Nothing is sent to Orbot unless [enableOrbotProxy] is called.
 *
 * Orbot's default local SOCKS5 proxy is 127.0.0.1:9050. Android WebView `ProxyController`
 * applies a global proxy; `.onion` is not scoped by `network-security-config`, so this optional
 * rule can route app traffic through Orbot. `mdm1.org`, localhost and local hosts are bypassed.
 * Orbot must be installed/running separately; a reachable TCP socket is only a hint, not a guarantee.
 */
object OrbotProxy {
    const val ORBOT_PACKAGE = "org.torproject.android"
    const val ORBOT_SOCKS_HOST = "127.0.0.1"
    const val ORBOT_SOCKS_PORT = 9050
    const val ORBOT_SOCKS_PROXY_RULE = "socks5://127.0.0.1:9050"
    const val ORBOT_TCP_TIMEOUT_MS = 500

    private val mainHandler = Handler(Looper.getMainLooper())
    private val mainExecutor = Executor { command -> mainHandler.post(command) }

    fun isOnionHost(host: String?): Boolean {
        val h = host.orEmpty().trim().lowercase().removePrefix("[").removeSuffix("]").removeSuffix(".")
        return h.isNotEmpty() && (h == "onion" || h.endsWith(".onion"))
    }

    fun isOnionUrl(uri: Uri): Boolean {
        val scheme = uri.scheme?.lowercase() ?: return false
        if (scheme != "http" && scheme != "https") return false
        return isOnionHost(uri.host)
    }

    fun isSocksReachable(timeoutMs: Int = ORBOT_TCP_TIMEOUT_MS): Boolean {
        return try {
            Socket().use { socket ->
                socket.connect(InetSocketAddress(ORBOT_SOCKS_HOST, ORBOT_SOCKS_PORT), timeoutMs)
                true
            }
        } catch (_: Throwable) {
            false
        }
    }

    fun isSocksReachableAsync(timeoutMs: Int = ORBOT_TCP_TIMEOUT_MS, callback: (Boolean) -> Unit) {
        Thread {
            val reachable = isSocksReachable(timeoutMs)
            mainHandler.post { callback(reachable) }
        }.start()
    }

    fun proxySupported(): Boolean = try {
        WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)
    } catch (_: Throwable) {
        false
    }

    fun enableOrbotProxy(onResult: (success: Boolean, message: String?) -> Unit) {
        if (!proxySupported()) {
            onResult(false, "WebView ProxyController PROXY_OVERRIDE not supported")
            return
        }

        Thread {
            if (!isSocksReachable()) {
                mainHandler.post { onResult(false, "Orbot SOCKS5 $ORBOT_SOCKS_HOST:$ORBOT_SOCKS_PORT not reachable") }
                return@Thread
            }

            mainHandler.post {
                try {
                    val proxyConfig = ProxyConfig.Builder()
                        .addProxyRule(ORBOT_SOCKS_PROXY_RULE)
                        /* Keep first-party World PWA + local Orbot/localhost direct. ProxyController has no per-TLD rule. */
                        .addBypassRule("mdm1.org")
                        .addBypassRule("*.mdm1.org")
                        .addBypassRule("127.0.0.1")
                        .addBypassRule("localhost")
                        .addBypassRule("*.local")
                        .build()

                    ProxyController.getInstance().setProxyOverride(
                        proxyConfig,
                        mainExecutor
                    ) {
                        mainHandler.post { onResult(true, null) }
                    }
                } catch (t: Throwable) {
                    mainHandler.post { onResult(false, t.message ?: t.javaClass.simpleName) }
                }
            }
        }.start()
    }

    fun clearOrbotProxy(onDone: () -> Unit = {}) {
        try {
            if (proxySupported()) {
                ProxyController.getInstance().clearProxyOverride(mainExecutor) { mainHandler.post { onDone() } }
            } else {
                mainHandler.post { onDone() }
            }
        } catch (_: Throwable) {
            mainHandler.post { onDone() }
        }
    }
}
