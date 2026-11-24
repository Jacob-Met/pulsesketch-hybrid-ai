package studio.pulsesketch

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.webkit.WebMessageCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.mlkit.genai.common.FeatureStatus
import com.google.mlkit.genai.prompt.Generation
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject

class MainActivity : Activity() {
    private val origin = "https://appassets.androidplatform.net"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val model = lazy { Generation.getClient() }
    private lateinit var web: WebView
    private val exports by lazy { ExportBridge(this, scope, origin) }
    private var generating = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        setContentView(web)
        val assets = WebViewAssetLoader.Builder()
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        web.webViewClient = object : WebViewClientCompat() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                assets.shouldInterceptRequest(request.url)
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) &&
            WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addWebMessageListener(web, "NativeNano", setOf(origin), ::onMessage)
            WebViewCompat.addDocumentStartJavaScript(web, BRIDGE, setOf(origin))
            WebViewCompat.addWebMessageListener(web, "NativeFiles", setOf(origin), exports::onMessage)
            WebViewCompat.addDocumentStartJavaScript(web, ExportBridge.SCRIPT, setOf(origin))
        }
        web.loadUrl("$origin/index.html")
    }

    private fun onMessage(view: WebView, message: WebMessageCompat, sourceOrigin: Uri,
                          mainFrame: Boolean, reply: JavaScriptReplyProxy) {
        if (!mainFrame || sourceOrigin.toString().trimEnd('/') != origin ||
            message.type != WebMessageCompat.TYPE_STRING) return
        val raw = message.data ?: return
        if (raw.length > 32768) return
        val request = runCatching { JSONObject(raw) }.getOrNull() ?: return
        val op = request.optString("op")
        val id = request.optString("id")
        val prompt = request.optString("prompt")
        fun send(key: String, value: String) {
            if (!isDestroyed) reply.postMessage(JSONObject().put("id", id).put(key, value).toString())
        }
        if (op == "status") {
            scope.launch {
                val available = runCatching { model.value.checkStatus() == FeatureStatus.AVAILABLE }.getOrDefault(false)
                send("status", if (available) "ready" else "unavailable")
            }
            return
        }
        if (op != "generate" || !id.matches(Regex("[A-Za-z0-9._:-]{1,100}"))) return
        if (prompt.isBlank() || prompt.length > 24000 || generating) {
            send("error", "Invalid request or model busy")
            return
        }
        generating = true
        scope.launch {
            try {
                val text = withTimeoutOrNull(30000) {
                    if (model.value.checkStatus() == FeatureStatus.AVAILABLE)
                        model.value.generateContent(prompt).candidates.firstOrNull()?.text else null
                }
                if (text.isNullOrBlank()) send("error", "No on-device response") else send("text", text)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                send("error", "On-device inference unavailable")
            } finally {
                generating = false
            }
        }
    }

    @Deprecated("Activity document picker callback")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == ExportBridge.PICK_DOCUMENT) exports.selected(resultCode, data?.data)
    }

    override fun onDestroy() {
        scope.cancel()
        exports.close()
        if (model.isInitialized()) model.value.close()
        web.destroy()
        super.onDestroy()
    }

    private companion object {
        const val BRIDGE = """
          if (window.top === window && window.NativeNano) {
            let readiness = 'checking';
            NativeNano.onmessage = event => {
              const result = JSON.parse(event.data);
              if (result.status) readiness = result.status;
              else window.dispatchEvent(new CustomEvent('pulse-nano-result', {detail: result}));
            };
            window.PulseNano = Object.freeze({
              status: () => readiness,
              generate: (id, prompt) => NativeNano.postMessage(JSON.stringify({op:'generate', id, prompt}))
            });
            NativeNano.postMessage(JSON.stringify({op:'status'}));
          }
        """
    }
}
