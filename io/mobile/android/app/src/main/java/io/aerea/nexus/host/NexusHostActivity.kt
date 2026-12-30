// Thin Android Host Adapter for Nexus-IO (`Android System WebView` + narrow binary ABI).
//
// Architectural boundary & threading/copy invariants:
// - ZERO Nexus application, database, mesh, IAM, or vault logic lives in Kotlin.
// - Rust (`libnexus_io.so` via `io/src/ffi_jni.rs` + `io/include/nexus_host_abi.h`) owns the
//   entire runtime, authorization, NexusDb, PQ E2EE vault, mesh client, and hardware policy.
// - Threading: ALL `NXHB` v1 dispatch executes on a dedicated background `HandlerThread`
//   (`nexus-nxhb-worker`), NEVER blocking the Android Main/UI thread. Interactive UI dialogs
//   (`DatePickerDialog`, `TimePickerDialog`, share sheet) are presented asynchronously on the
//   Main thread and reply via completion callback—NEVER blocking the worker thread either!
// - Binary WebView bridge: Uses `androidx.webkit:webkit:1.12.1` (`WebViewCompat.addWebMessageListener`
//   + `WebMessageCompat.TYPE_ARRAY_BUFFER` when `WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER` is
//   supported, `minSdk = 26`), eliminating Base64 and ISO-8859-1 string conversion.
//   Honest boundary note: WebView `ArrayBuffer` -> Kotlin `ByteArray` -> off-heap
//   `ByteBuffer.allocateDirect` -> Rust incurs one explicit WebView/JVM boundary copy.

package io.aerea.nexus.host

import android.app.Activity
import android.app.AlertDialog
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Calendar

object NexusNativeAbi {
    init {
        System.loadLibrary("nexus_io")
    }

    external fun hostAbiVersion(): Int
    external fun hostInit(configJson: ByteArray): Long
    external fun hostRegisterAdapter(handle: Long, adapterObj: Any): Int
    external fun hostNotifyLifecycle(handle: Long, state: Int): Int
    external fun hostDispatchBinary(handle: Long, reqFrame: ByteArray): ByteArray
    external fun hostDispatchDirectBuffer(
        handle: Long,
        reqBuf: ByteBuffer,
        reqLen: Int,
        respBuf: ByteBuffer
    ): Int
    external fun hostShutdown(handle: Long): Int

    // Stage 4: Narrow Android VpnService + Embedded Learner Node JNI hooks (Rust remains authoritative!)
    external fun hostPrepareOverlayIdentity(configJson: ByteArray): ByteArray
    external fun hostStartMeshNode(
        handle: Long,
        tunFd: Int,
        vpnServiceObj: Any,
        configJson: ByteArray
    ): ByteArray
    external fun hostNotifyNetworkChanged(handle: Long): Int
    external fun hostUpdateMobileResources(handle: Long, labelsJson: ByteArray): Int
    external fun hostStopMeshNode(handle: Long): Int
}

class NexusHostActivity : Activity() {
    companion object {
        private const val PERM_REQ_CODE = 4201
        private const val VPN_REQ_CODE = 4202
        private const val NXHB_HEADER_SIZE = 24
        private const val NXHB_ABI_VERSION: Short = 1
        private const val NXHB_OP_PRESENT_NATIVE_UI: Short = 3
        private const val NXHB_FLAG_JSON = 1 shl 1
        private const val LOCAL_CONSOLE_ORIGIN = "https://appassets.androidplatform.net"
        private const val DEFAULT_TRUSTED_URL = "$LOCAL_CONSOLE_ORIGIN/assets/index.html"
        private const val SHELL_URL = "https://nexus.aerea.co/"

        /**
         * Explicit trusted-origin allowlist for the native Rust capability bridge (`nexusHostChannel`).
         * NEVER use wildcard `"*"` and NEVER include remote origins in the native ABI bridge.
         */
        private val DEFAULT_TRUSTED_ORIGINS: Set<String> = setOf(
            LOCAL_CONSOLE_ORIGIN,
            "https://127.0.0.1:8443",
            "https://localhost:8443"
        )

        /** Origins permitted to navigate inside the host WebView (remote Shell has zero native ABI access). */
        private val NAVIGABLE_ORIGINS: Set<String> = DEFAULT_TRUSTED_ORIGINS + setOf(
            "https://nexus.aerea.co"
        )

        fun canonicalOrigin(rawUrl: String?): String? {
            if (rawUrl.isNullOrBlank()) return null
            val uri = try { Uri.parse(rawUrl) } catch (_: Exception) { return null }
            val scheme = uri.scheme?.lowercase() ?: return null
            if (scheme != "https") return null
            val host = uri.host?.lowercase() ?: return null
            val port = uri.port
            return if (port > 0 && port != 443) "$scheme://$host:$port" else "$scheme://$host"
        }
    }

    private var hostHandle: Long = 0L
    private lateinit var webView: WebView
    private lateinit var workerThread: HandlerThread
    private lateinit var workerHandler: Handler
    private var trustedOrigins: Set<String> = DEFAULT_TRUSTED_ORIGINS
    @Volatile
    private var currentWebOrigin: String = LOCAL_CONSOLE_ORIGIN

    // Reusable off-heap direct buffers accessed exclusively on `workerThread`.
    private val directReqBuf: ByteBuffer = ByteBuffer.allocateDirect(64 * 1024)
    private val directRespBuf: ByteBuffer = ByteBuffer.allocateDirect(256 * 1024)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        workerThread = HandlerThread("nexus-nxhb-worker").apply { start() }
        workerHandler = Handler(workerThread.looper)

        val initOverrides = JSONObject()
        intent.getStringExtra("mesh_api_url")?.takeIf { it.isNotBlank() }?.let {
            initOverrides.put("mesh_api_url", it)
        }
        intent.getStringExtra("mesh_tls_ca_pem")?.takeIf { it.isNotBlank() }?.let {
            initOverrides.put("mesh_tls_ca_pem", it)
        }
        intent.getStringExtra("mesh_key_id")?.takeIf { it.isNotBlank() }?.let {
            initOverrides.put("mesh_key_id", it)
        }
        intent.getStringExtra("mesh_privkey_b64")?.takeIf { it.isNotBlank() }?.let {
            initOverrides.put("mesh_privkey_b64", it)
        }

        hostHandle = NexusSharedHostRuntime.ensureInitialized(applicationContext, initOverrides)
        if (hostHandle > 0L) {
            NexusNativeAbi.hostRegisterAdapter(hostHandle, this)
            NexusNativeAbi.hostNotifyLifecycle(hostHandle, 0 /* LAUNCHING */)
        }

        // Handle explicit VPN consent or identity preparation when launched with mesh config.
        // Android 14 forbids startService() from a background UID (e.g. when launched while screen is off):
        // execute prepare_identity directly on workerHandler (no Service required) and guard Service starts.
        val actionMode = intent.getStringExtra("nexus_mesh_action")
        if (actionMode == "prepare_identity") {
            workerHandler.post {
                try {
                    val meshDir = java.io.File(filesDir, "nexus-mesh").apply { mkdirs() }
                    val cfgFile = java.io.File(meshDir, "mesh-config.json")
                    if (cfgFile.exists()) {
                        val cfg = JSONObject(cfgFile.readText(Charsets.UTF_8))
                        val prepReq = JSONObject()
                            .put("node_id", cfg.optString("node_id", "galaxy-a53"))
                            .put("org_id", cfg.optString("org_id", "org-aerea"))
                            .put("group_id", cfg.optString("group_id", "pool:aerea-mesh"))
                            .put("data_dir", cfg.optString("data_dir", java.io.File(meshDir, "data").absolutePath))
                            .put("overlay_ula_prefix", cfg.optString("overlay_ula_prefix", ""))
                            .put("occupied_ipv4", cfg.optJSONArray("occupied_ipv4") ?: org.json.JSONArray())
                        val respBytes = NexusNativeAbi.hostPrepareOverlayIdentity(
                            prepReq.toString().toByteArray(Charsets.UTF_8)
                        )
                        java.io.File(meshDir, "prepared-identity.json")
                            .writeText(String(respBytes, Charsets.UTF_8), Charsets.UTF_8)
                    }
                } catch (_: Exception) {
                    // Logged inside native JNI layer if identity preparation fails
                }
            }
        } else if (actionMode == "stop_vpn") {
            try {
                startService(Intent(this, NexusVpnService::class.java).apply {
                    action = NexusVpnService.ACTION_STOP
                })
            } catch (_: Exception) {
                // Ignore BackgroundServiceStartNotAllowedException if VPN service is not running
            }
        } else if (actionMode == "start_vpn" || (!NexusVpnService.isMeshActive && java.io.File(filesDir, "nexus-mesh/mesh-config.json").exists())) {
            requestMeshVpnConsentAndStart()
        }

        val abiVer = NexusNativeAbi.hostAbiVersion()
        @Suppress("DEPRECATION")
        window.statusBarColor = 0xFF070B14.toInt()
        @Suppress("DEPRECATION")
        window.navigationBarColor = 0xFF070B14.toInt()

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            setBackgroundColor(0xFF070B14.toInt())
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ): WebResourceResponse? {
                    return assetLoader.shouldInterceptRequest(request.url)
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean {
                    val targetOrigin = canonicalOrigin(request.url.toString())
                    if (targetOrigin != null && targetOrigin in NAVIGABLE_ORIGINS) {
                        return false // Allow navigation within explicitly trusted console or Aerea-Nexus Shell
                    }
                    // Route untrusted/external URLs to the system browser — never load in privileged WebView!
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, request.url))
                    } catch (_: Exception) {}
                    return true
                }

                override fun onPageFinished(view: WebView, url: String) {
                    val pageOrigin = canonicalOrigin(url) ?: ""
                    currentWebOrigin = pageOrigin
                    if (pageOrigin !in trustedOrigins) return
                    val bootstrap = """
                        (function() {
                          if (!window.nexusHostChannel || window.nexusNative) return;
                          const pending = new Map();
                          window.nexusHostChannel.onmessage = (ev) => {
                            const raw = ev.data;
                            if (!(raw instanceof ArrayBuffer)) return;
                            const bytes = new Uint8Array(raw);
                            if (bytes.byteLength >= 16) {
                              const rid = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(12, true);
                              const resolve = pending.get(rid);
                              if (resolve) { pending.delete(rid); resolve(bytes); }
                            }
                          };
                          window.nexusNative = {
                            platform: 'android',
                            abiVersion: $abiVer,
                            dispatchBinary: (frame) => new Promise((resolve) => {
                              const rid = new DataView(frame.buffer, frame.byteOffset, frame.byteLength).getUint32(12, true);
                              pending.set(rid, resolve);
                              const ab = frame.byteOffset === 0 && frame.byteLength === frame.buffer.byteLength
                                ? frame.buffer
                                : frame.slice().buffer;
                              window.nexusHostChannel.postMessage(ab);
                            })
                          };
                        })();
                    """.trimIndent()
                    view.evaluateJavascript(bootstrap, null)
                }
            }
        }

        // Attach genuine raw ArrayBuffer WebMessageListener restricted strictly to `trustedOrigins`
        // (NEVER wildcard `"*"`), with defense-in-depth `isMainFrame` + `sourceOrigin` validation!
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
            && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)
        ) {
            WebViewCompat.addWebMessageListener(
                webView,
                "nexusHostChannel",
                trustedOrigins
            ) { _, message, sourceOrigin, isMainFrame, replyProxy ->
                if (!isMainFrame) return@addWebMessageListener
                val originStr = canonicalOrigin(sourceOrigin.toString())
                if (originStr == null || originStr !in trustedOrigins) return@addWebMessageListener
                if (message.type != WebMessageCompat.TYPE_ARRAY_BUFFER) return@addWebMessageListener
                val reqBytes = message.arrayBuffer
                // Immediately hop off the Main thread onto `workerHandler`!
                workerHandler.post {
                    handleIncomingNxhbOnWorker(reqBytes, replyProxy)
                }
            }
        }

        // Ultra-thin local console bridge (strictly gated to LOCAL_CONSOLE_ORIGIN; zero business logic).
        webView.addJavascriptInterface(NexusAndroidConsoleBridge(abiVer), "nexusAndroidHost")

        setContentView(webView)
        // Validate `nexus_url` intent extra against `NAVIGABLE_ORIGINS` before loading!
        val requestedUrl = intent.getStringExtra("nexus_url")
        val safeUrl = if (canonicalOrigin(requestedUrl) in NAVIGABLE_ORIGINS) {
            requestedUrl!!
        } else {
            DEFAULT_TRUSTED_URL
        }
        webView.loadUrl(safeUrl)
    }

    @Deprecated("Deprecated in Android 13+")
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) {
            webView.goBack()
        } else if (::webView.isInitialized && currentWebOrigin != LOCAL_CONSOLE_ORIGIN) {
            webView.loadUrl(DEFAULT_TRUSTED_URL)
        } else {
            super.onBackPressed()
        }
    }

    /**
     * Ultra-thin UI bridge for the bundled Nexus-UX mobile console (`appassets.androidplatform.net`).
     * Refuses all calls unless the active page is on `LOCAL_CONSOLE_ORIGIN`. Never exposes secrets.
     */
    inner class NexusAndroidConsoleBridge(private val abiVer: Int) {
        private fun isLocalConsole(): Boolean = currentWebOrigin == LOCAL_CONSOLE_ORIGIN

        private fun readJsonSafe(file: java.io.File): JSONObject? {
            if (!file.isFile || !file.canRead()) return null
            return try { JSONObject(file.readText(Charsets.UTF_8)) } catch (_: Exception) { null }
        }

        @JavascriptInterface
        fun getHostSnapshot(): String {
            if (!isLocalConsole()) return "{}"
            val meshDir = java.io.File(filesDir, "nexus-mesh")
            val statusObj = readJsonSafe(java.io.File(meshDir, "mesh-status.json"))
            val prepObj = readJsonSafe(java.io.File(meshDir, "prepared-identity.json"))?.apply {
                remove("wg_privkey_b64")
                remove("pq_kem_sk_b64")
                remove("ed25519_privkey")
            }
            val cfgRaw = readJsonSafe(java.io.File(meshDir, "mesh-config.json"))
            val cfgSafe = JSONObject()
            val peersOut = JSONArray()
            if (cfgRaw != null) {
                cfgSafe.put("node_id", cfgRaw.optString("node_id", ""))
                cfgSafe.put("org_id", cfgRaw.optString("org_id", ""))
                cfgSafe.put("group_id", cfgRaw.optString("group_id", ""))
                val peersArr = cfgRaw.optJSONArray("static_peers") ?: cfgRaw.optJSONArray("peers")
                if (peersArr != null) {
                    for (i in 0 until peersArr.length()) {
                        val p = peersArr.optJSONObject(i) ?: continue
                        peersOut.put(
                            JSONObject()
                                .put("node_id", p.optString("node_id", ""))
                                .put("endpoint", p.optString("endpoint", ""))
                                .put("api_addr", p.optString("api_addr", ""))
                                .put("overlay_ipv4", p.optString("overlay_ipv4", ""))
                        )
                    }
                }
            }
            if (peersOut.length() == 0) {
                val clusterRaw = readJsonSafe(java.io.File(meshDir, "cluster.json"))
                val nodesObj = clusterRaw?.optJSONObject("nodes")
                if (nodesObj != null) {
                    val keys = nodesObj.keys()
                    while (keys.hasNext()) {
                        val nid = keys.next()
                        val n = nodesObj.optJSONObject(nid) ?: continue
                        peersOut.put(
                            JSONObject()
                                .put("node_id", n.optString("node_id", nid))
                                .put("endpoint", n.optString("overlay_wg_endpoint", n.optString("mesh_addr", "")))
                                .put("api_addr", n.optString("api_addr", ""))
                                .put("overlay_ipv4", n.optString("overlay_ipv4", ""))
                        )
                    }
                }
            }

            return JSONObject()
                .put("abi_version", abiVer)
                .put("vpn_summary", NexusVpnService.lastStatusSummary)
                .put("device_model", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
                .put("android_sdk", Build.VERSION.SDK_INT)
                .put("mesh_status", statusObj ?: JSONObject.NULL)
                .put("prepared_identity", prepObj ?: JSONObject.NULL)
                .put("mesh_config", cfgSafe)
                .put("peers", peersOut)
                .toString()
        }

        @JavascriptInterface
        fun startVpn() {
            if (!isLocalConsole()) return
            runOnUiThread { requestMeshVpnConsentAndStart() }
        }

        @JavascriptInterface
        fun stopVpn() {
            if (!isLocalConsole()) return
            runOnUiThread {
                try {
                    startService(Intent(this@NexusHostActivity, NexusVpnService::class.java).apply {
                        action = NexusVpnService.ACTION_STOP
                    })
                } catch (_: Exception) {}
            }
        }

        @JavascriptInterface
        fun openShell() {
            if (!isLocalConsole()) return
            runOnUiThread { webView.loadUrl(SHELL_URL) }
        }

        @JavascriptInterface
        fun openExternal(url: String) {
            if (!isLocalConsole()) return
            if (!url.startsWith("https://")) return
            runOnUiThread {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                } catch (_: Exception) {}
            }
        }
    }

    private fun handleIncomingNxhbOnWorker(reqBytes: ByteArray, replyProxy: JavaScriptReplyProxy) {
        if (hostHandle <= 0L || reqBytes.size < NXHB_HEADER_SIZE) return
        val hdr = ByteBuffer.wrap(reqBytes, 0, NXHB_HEADER_SIZE).order(ByteOrder.LITTLE_ENDIAN)
        val opcode = hdr.getShort(6)
        val reqId = hdr.getInt(12)
        val payloadLen = hdr.getInt(16)

        // 1. Rust ALWAYS authorizes (`CapabilitySet`, `ConsentProvider`, strategy negotiation) first!
        //    `nativeInvoke` never blocks; for interactive dialogs it returns `{"deferred_async":true}`.
        val respBytes = dispatchDirectOnWorker(reqBytes)

        // 2. If Rust authorized an interactive modal (`status == 0` + `deferred_async == true`),
        //    present the Android dialog asynchronously on the Main thread and reply on completion!
        if (opcode == NXHB_OP_PRESENT_NATIVE_UI
            && respBytes.size >= NXHB_HEADER_SIZE
            && NXHB_HEADER_SIZE + payloadLen == reqBytes.size
        ) {
            val rHdr = ByteBuffer.wrap(respBytes, 0, NXHB_HEADER_SIZE).order(ByteOrder.LITTLE_ENDIAN)
            val status = rHdr.getInt(8)
            val rLen = rHdr.getInt(16)
            if (status == 0 && NXHB_HEADER_SIZE + rLen == respBytes.size) {
                val rJson = try {
                    JSONObject(String(respBytes, NXHB_HEADER_SIZE, rLen, Charsets.UTF_8))
                } catch (_: Exception) {
                    null
                }
                val dataObj = rJson?.optJSONObject("data")
                val valObj = dataObj?.optJSONObject("value")
                if (valObj?.optBoolean("deferred_async", false) == true) {
                    val reqObj = try {
                        JSONObject(String(reqBytes, NXHB_HEADER_SIZE, payloadLen, Charsets.UTF_8))
                    } catch (_: Exception) {
                        JSONObject()
                    }
                    val capability = dataObj.optString("capability", reqObj.optString("capability", ""))
                    val strategy = dataObj.optString("requested_strategy", reqObj.optString("strategy", "auto"))
                    val paramsStr = reqObj.optJSONObject("params")?.toString() ?: "{}"
                    presentNativeUiAsync(capability, paramsStr) { outcomeJson ->
                        val envelope = JSONObject()
                            .put("status", "ok")
                            .put("op", "ui.present")
                            .put(
                                "data",
                                JSONObject()
                                    .put("capability", capability)
                                    .put("requested_strategy", strategy)
                                    .put("resolution", "native_adapter")
                                    .put("cancelled", outcomeJson.optBoolean("cancelled", false))
                                    .put("value", outcomeJson)
                                    .put("adapter_id", "android-jni-host")
                                    .put("platform", "android")
                            )
                            .toString()
                            .toByteArray(Charsets.UTF_8)
                        val frame = encodeNxhbJsonResponse(NXHB_OP_PRESENT_NATIVE_UI, 0, reqId, envelope)
                        runOnUiThread {
                            if (!isFinishing && !isDestroyed) {
                                replyProxy.postMessage(frame)
                            }
                        }
                    }
                    return
                }
            }
        }

        runOnUiThread {
            if (!isFinishing && !isDestroyed) {
                replyProxy.postMessage(respBytes)
            }
        }
    }

    private fun encodeNxhbJsonResponse(
        opcode: Short,
        status: Int,
        reqId: Int,
        payload: ByteArray
    ): ByteArray {
        val out = ByteArray(NXHB_HEADER_SIZE + payload.size)
        val bb = ByteBuffer.wrap(out).order(ByteOrder.LITTLE_ENDIAN)
        out[0] = 'N'.code.toByte()
        out[1] = 'X'.code.toByte()
        out[2] = 'H'.code.toByte()
        out[3] = 'B'.code.toByte()
        bb.putShort(4, NXHB_ABI_VERSION)
        bb.putShort(6, opcode)
        bb.putInt(8, status)
        bb.putInt(12, reqId)
        bb.putInt(16, payload.size)
        bb.putInt(20, NXHB_FLAG_JSON)
        System.arraycopy(payload, 0, out, NXHB_HEADER_SIZE, payload.size)
        return out
    }

    private val vpnStatusListener: () -> Unit = {
        pushConsoleRefresh()
    }

    private fun pushConsoleRefresh() {
        runOnUiThread {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized && currentWebOrigin == LOCAL_CONSOLE_ORIGIN) {
                webView.evaluateJavascript("window.__refreshHostState && window.__refreshHostState()", null)
            }
        }
    }

    override fun onStart() {
        super.onStart()
        NexusVpnService.addStatusListener(vpnStatusListener)
    }

    override fun onStop() {
        NexusVpnService.removeStatusListener(vpnStatusListener)
        super.onStop()
    }

    override fun onResume() {
        super.onResume()
        if (hostHandle > 0L) NexusNativeAbi.hostNotifyLifecycle(hostHandle, 1 /* FOREGROUND */)
        pushConsoleRefresh()
    }

    override fun onPause() {
        if (hostHandle > 0L) NexusNativeAbi.hostNotifyLifecycle(hostHandle, 2 /* BACKGROUND */)
        super.onPause()
    }

    private fun requestMeshVpnConsentAndStart() {
        if (NexusVpnService.isMeshActive) {
            pushConsoleRefresh()
            return
        }
        val prep = VpnService.prepare(this)
        if (prep != null) {
            @Suppress("DEPRECATION")
            startActivityForResult(prep, VPN_REQ_CODE)
        } else {
            ContextCompat.startForegroundService(
                this,
                Intent(this, NexusVpnService::class.java).apply {
                    action = NexusVpnService.ACTION_START
                }
            )
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == VPN_REQ_CODE && resultCode == RESULT_OK) {
            ContextCompat.startForegroundService(
                this,
                Intent(this, NexusVpnService::class.java).apply {
                    action = NexusVpnService.ACTION_START
                }
            )
        }
    }

    override fun onDestroy() {
        workerThread.quitSafely()
        if (hostHandle > 0L) {
            NexusNativeAbi.hostNotifyLifecycle(hostHandle, 4 /* TERMINATING */)
            // Keep shared HostSession alive while NexusVpnService owns the background mesh daemon.
            hostHandle = 0L
        }
        super.onDestroy()
    }

    private fun androidPermForCapability(capability: String): String? = when (capability) {
        "hw.camera" -> android.Manifest.permission.CAMERA
        "hw.audio" -> android.Manifest.permission.RECORD_AUDIO
        "hw.sensor" -> android.Manifest.permission.ACCESS_FINE_LOCATION
        "hw.bus" -> android.Manifest.permission.BLUETOOTH_CONNECT
        else -> null
    }

    /** Called directly by Rust (`ffi_jni.rs`) via `ConsentProvider::check_consent`. */
    fun checkOsPermission(capability: String): Int {
        val perm = androidPermForCapability(capability) ?: return 1 // GRANTED for non-dangerous caps
        return if (ContextCompat.checkSelfPermission(this, perm) == PackageManager.PERMISSION_GRANTED) 1 else 2
    }

    /** Called directly by Rust (`ffi_jni.rs`) via `ConsentProvider::request_consent`. */
    fun requestOsPermission(capability: String, rationale: String): Int {
        val perm = androidPermForCapability(capability) ?: return 1 // GRANTED
        if (ContextCompat.checkSelfPermission(this, perm) == PackageManager.PERMISSION_GRANTED) {
            return 1 // GRANTED
        }
        runOnUiThread {
            if (!isFinishing && !isDestroyed) {
                ActivityCompat.requestPermissions(this, arrayOf(perm), PERM_REQ_CODE)
            }
        }
        return 3 // PENDING (non-blocking OS permission prompt)
    }

    /**
     * Non-blocking synchronous adapter hook called by Rust (`ffi_jni.rs`) after Rust enforces
     * `CapabilitySet`, `ConsentProvider`, and strategy negotiation. Interactive modal dialogs
     * return `{"deferred_async":true}` immediately so neither Main nor `workerThread` ever blocks.
     */
    fun nativeInvoke(op: String, payload: ByteArray): ByteArray {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            return JSONObject()
                .put("error", "nativeInvoke must not execute on the Android Main thread")
                .toString()
                .toByteArray(Charsets.UTF_8)
        }
        if (op == "ui.present") {
            val req = try { JSONObject(String(payload, Charsets.UTF_8)) } catch (_: Exception) { JSONObject() }
            val cap = req.optString("capability", "")
            if (cap == "date-picker" || cap == "time-picker" || cap == "share-sheet"
                || cap == "alert-dialog" || cap == "confirm-dialog"
                || cap == "clipboard-write" || cap == "clipboard-read" || cap == "haptics"
            ) {
                return JSONObject()
                    .put("deferred_async", true)
                    .put("capability", cap)
                    .toString()
                    .toByteArray(Charsets.UTF_8)
            }
        }
        return JSONObject().put("ok", true).put("op", op).toString().toByteArray(Charsets.UTF_8)
    }

    /** Fully asynchronous native UI presentation on the Main thread (zero thread blocking). */
    fun presentNativeUiAsync(capability: String, paramsJson: String, onResult: (JSONObject) -> Unit) {
        runOnUiThread {
            if (isFinishing || isDestroyed) {
                onResult(JSONObject().put("cancelled", true))
                return@runOnUiThread
            }
            when (capability) {
                "date-picker" -> {
                    val cal = Calendar.getInstance()
                    DatePickerDialog(
                        this,
                        { _, y, m, d ->
                            val iso = "%04d-%02d-%02d".format(y, m + 1, d)
                            onResult(JSONObject().put("value", iso).put("cancelled", false))
                        },
                        cal.get(Calendar.YEAR),
                        cal.get(Calendar.MONTH),
                        cal.get(Calendar.DAY_OF_MONTH)
                    ).apply {
                        setOnCancelListener {
                            onResult(JSONObject().put("cancelled", true))
                        }
                    }.show()
                }
                "time-picker" -> {
                    val cal = Calendar.getInstance()
                    TimePickerDialog(
                        this,
                        { _, h, min ->
                            val hhmm = "%02d:%02d".format(h, min)
                            onResult(JSONObject().put("value", hhmm).put("cancelled", false))
                        },
                        cal.get(Calendar.HOUR_OF_DAY),
                        cal.get(Calendar.MINUTE),
                        true
                    ).apply {
                        setOnCancelListener {
                            onResult(JSONObject().put("cancelled", true))
                        }
                    }.show()
                }
                "share-sheet" -> {
                    val params = try { JSONObject(paramsJson) } catch (_: Exception) { JSONObject() }
                    val sendIntent = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_TEXT, params.optString("text", ""))
                    }
                    startActivity(Intent.createChooser(sendIntent, params.optString("title", "Share")))
                    onResult(JSONObject().put("dispatched", true).put("cancelled", false))
                }
                "alert-dialog", "confirm-dialog" -> {
                    val params = try { JSONObject(paramsJson) } catch (_: Exception) { JSONObject() }
                    val builder = AlertDialog.Builder(this)
                        .setTitle(params.optString("title", "Nexus"))
                        .setMessage(params.optString("message", ""))
                        .setPositiveButton("OK") { _, _ ->
                            onResult(JSONObject().put("confirmed", true).put("cancelled", false))
                        }
                        .setOnCancelListener {
                            onResult(JSONObject().put("confirmed", false).put("cancelled", true))
                        }
                    if (capability == "confirm-dialog") {
                        builder.setNegativeButton("Cancel") { _, _ ->
                            onResult(JSONObject().put("confirmed", false).put("cancelled", true))
                        }
                    }
                    builder.show()
                }
                "clipboard-write" -> {
                    val params = try { JSONObject(paramsJson) } catch (_: Exception) { JSONObject() }
                    val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                    cm?.setPrimaryClip(ClipData.newPlainText("nexus", params.optString("text", "")))
                    onResult(JSONObject().put("written", cm != null).put("cancelled", false))
                }
                "clipboard-read" -> {
                    val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                    val text = cm?.primaryClip?.getItemAt(0)?.coerceToText(this)?.toString() ?: ""
                    onResult(JSONObject().put("text", text).put("cancelled", false))
                }
                "haptics" -> {
                    @Suppress("DEPRECATION")
                    val vib = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                    vib?.vibrate(VibrationEffect.createOneShot(25L, VibrationEffect.DEFAULT_AMPLITUDE))
                    onResult(JSONObject().put("impact", vib != null).put("cancelled", false))
                }
                else -> onResult(JSONObject().put("unsupported", true).put("cancelled", true))
            }
        }
    }

    /** Executes strictly on `workerThread` using reusable off-heap direct ByteBuffers. */
    private fun dispatchDirectOnWorker(reqFrame: ByteArray): ByteArray {
        if (hostHandle <= 0L || reqFrame.isEmpty()) return ByteArray(0)
        if (reqFrame.size <= directReqBuf.capacity()) {
            directReqBuf.clear()
            directReqBuf.put(reqFrame)
            directRespBuf.clear()
            val n = NexusNativeAbi.hostDispatchDirectBuffer(
                hostHandle,
                directReqBuf,
                reqFrame.size,
                directRespBuf
            )
            if (n > 0) {
                val out = ByteArray(n)
                directRespBuf.position(0)
                directRespBuf.get(out)
                return out
            }
        }
        return NexusNativeAbi.hostDispatchBinary(hostHandle, reqFrame)
    }
}
