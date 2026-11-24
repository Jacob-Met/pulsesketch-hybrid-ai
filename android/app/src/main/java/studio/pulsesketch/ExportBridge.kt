package studio.pulsesketch

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.util.Base64
import android.webkit.WebView
import android.widget.Toast
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.OutputStream

/** Stream local Blob downloads into a document explicitly selected by the musician. */
class ExportBridge(private val activity: Activity, private val scope: CoroutineScope, private val origin: String) {
    private var pending: JavaScriptReplyProxy? = null
    private var stream: OutputStream? = null
    private var size = 0L
    private var written = 0L
    private var writing = false

    fun onMessage(view: WebView, message: WebMessageCompat, source: Uri,
                  mainFrame: Boolean, reply: JavaScriptReplyProxy) {
        if (!mainFrame || source.toString().trimEnd('/') != origin ||
            message.type != WebMessageCompat.TYPE_STRING) return
        val raw = message.data ?: return
        if (raw.length > 90000) return
        val request = runCatching { JSONObject(raw) }.getOrNull() ?: return
        when (request.optString("op")) {
            "open" -> {
                val name = request.optString("name")
                val mime = when (name.substringAfterLast('.')) {
                    "wav" -> "audio/wav"
                    "mid" -> "audio/midi"
                    "json" -> "application/json"
                    else -> return reply.postMessage("error")
                }
                if (pending != null || !name.matches(Regex("[A-Za-z0-9._-]{1,160}"))) {
                    reply.postMessage("error")
                    return
                }
                size = request.optLong("size", -1)
                if (size !in 1..4294967295L) return reply.postMessage("error")
                pending = reply
                written = 0
                try {
                    activity.startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = mime
                        putExtra(Intent.EXTRA_TITLE, name)
                    }, PICK_DOCUMENT)
                } catch (_: Exception) { finish(false) }
            }
            "chunk" -> {
                val out = stream ?: return
                if (writing || pending !== reply) return
                val data = runCatching { Base64.decode(request.getString("data"), Base64.NO_WRAP) }.getOrNull()
                if (data == null || data.isEmpty() || data.size > 65536 || written + data.size > size) {
                    finish(false)
                    return
                }
                writing = true
                scope.launch {
                    try {
                        withContext(Dispatchers.IO) { out.write(data) }
                        written += data.size
                        reply.postMessage("next")
                    } catch (_: Exception) { finish(false) }
                    finally { writing = false }
                }
            }
            "done" -> if (!writing && pending === reply) finish(written == size)
            "cancel" -> if (pending === reply) finish(false)
        }
    }

    fun selected(result: Int, uri: Uri?) {
        if (pending == null) return
        if (result != Activity.RESULT_OK || uri == null) {
            pending?.postMessage("cancelled")
            pending = null
            return
        }
        scope.launch {
            try {
                stream = withContext(Dispatchers.IO) { activity.contentResolver.openOutputStream(uri, "wt") }
                if (stream == null) finish(false) else pending?.postMessage("next")
            } catch (_: Exception) { finish(false) }
        }
    }

    private fun finish(success: Boolean) {
        val saved = runCatching { stream?.close() }.isSuccess && success
        stream = null
        pending?.postMessage(if (saved) "saved" else "error")
        pending = null
        Toast.makeText(activity, if (saved) "Export saved" else "Export did not finish", Toast.LENGTH_SHORT).show()
    }

    fun close() {
        runCatching { stream?.close() }
        stream = null
        pending = null
    }

    companion object {
        const val PICK_DOCUMENT = 74
        const val SCRIPT = """
          if (window.top === window && window.NativeFiles) {
            let active = false, acknowledge;
            NativeFiles.onmessage = event => { if (acknowledge) acknowledge(event.data); };
            function send(data) {
              return new Promise(resolve => {
                acknowledge = resolve;
                NativeFiles.postMessage(JSON.stringify(data));
              });
            }
            window.PulseFiles = Object.freeze({
              async save(blob, name) {
                if (active) throw new Error('Another export is in progress.');
                active = true;
                try {
                  const opened = await send({op:'open',name,size:blob.size});
                  if (opened === 'cancelled') throw new Error('Export cancelled.');
                  if (opened !== 'next') throw new Error('Could not open the destination.');
                  for (let i=0; i<blob.size; i+=49152) {
                    const chunk = new Uint8Array(await blob.slice(i,i+49152).arrayBuffer());
                    const data = btoa(String.fromCharCode(...chunk));
                    if (await send({op:'chunk',data}) !== 'next') throw new Error('Could not write the document.');
                  }
                  if (await send({op:'done'}) !== 'saved') throw new Error('Could not finish the document.');
                } catch (error) {
                  NativeFiles.postMessage(JSON.stringify({op:'cancel'}));
                  throw error;
                } finally { active=false; acknowledge=null; }
              }
            });
          }
        """
    }
}
