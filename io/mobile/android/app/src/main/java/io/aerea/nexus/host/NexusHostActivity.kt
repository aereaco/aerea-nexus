// Thin Android Host Adapter for Nexus-IO (`Android System WebView` + narrow binary ABI).
//
// Architectural boundary & threading/copy invariants:
// - ZERO Nexus application, database, mesh, IAM, or vault logic lives in Kotlin.
// - Rust (`libnexus_io.so` via `io/src/ffi_jni.rs` + `io/include/nexus_host_abi.h`) owns the
//   entire runtime, authorization, NexusDb, PQ E2EE vault, mesh client, and hardware policy.
// - Threading: ALL `NXHB` v1 dispatch executes on a dedicated background `HandlerThread`
//   (`nexus-nxhb-worker`), NEVER blocking the Android Main/UI thread. Interactive UI dialogs
//   (`DatePickerDialog`, `TimePickerDialog`, share sheet, alert/confirm) are presented
//   asynchronously on the Main thread with once-guarded completion callbacks.
// - Strict 3-layer separation:
//   * `ui.present` (opcode 3) -> Native UI Delegation modals/pickers (`date-picker`, `time-picker`,
//     `share-sheet`, `alert-dialog`, `confirm-dialog`).
//   * `InvokeOsCapability` (opcode 4) -> Native OS Capabilities (`os.clipboard.*`/`ui.clipboard.*`,
//     `os.haptics`/`ui.haptics.impact`, `os.notify`/`ui.notify.send`, `os.share`/`ui.share`).
//   * `ListPeripherals` / `CheckConsent` / `MeshOverlayStatus` -> Live Rust hardware & mesh plane.

package io.aerea.nexus.host

import android.app.Activity
import android.app.AlertDialog
import android.app.DatePickerDialog
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.TimePickerDialog
import android.content.ActivityNotFoundException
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
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import android.util.Log
import android.view.HapticFeedbackConstants
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Calendar
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import java.util.zip.ZipInputStream

object NexusNativeAbi {
    init {
        System.loadLibrary("nexus_io")
    }

    external fun hostAbiVersion(): Int
    external fun hostInit(configJson: ByteArray): Long
    external fun hostRegisterAdapter(handle: Long, adapterObj: Any): Int
    external fun hostUnregisterAdapter(handle: Long): Int
    external fun hostNotifyLifecycle(handle: Long, state: Int): Int
    external fun hostDispatchBinary(handle: Long, reqFrame: ByteArray): ByteArray
    external fun hostDispatchDirectBuffer(
        handle: Long,
        reqBuf: ByteBuffer,
        reqLen: Int,
        respBuf: ByteBuffer
    ): Int
    external fun hostTakePendingDirectResponse(handle: Long): ByteArray?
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
        private const val IMPORT_PROFILE_REQ_CODE = 4203
        private const val HOST_ALERT_CHANNEL_ID = "nexus_host_alerts"
        private const val NXHB_HEADER_SIZE = 24
        private const val NXHB_ABI_VERSION: Short = 1
        private const val NXHB_OP_PRESENT_NATIVE_UI: Short = 3
        private const val NXHB_OP_HOST_UPDATE: Short = 20
        private const val NXHB_FLAG_JSON = 1 shl 1
        private const val LOCAL_CONSOLE_ORIGIN = "https://appassets.androidplatform.net"
        private const val DEFAULT_TRUSTED_URL = "$LOCAL_CONSOLE_ORIGIN/index.html"
        private const val SHELL_URL = "https://nexus.aerea.co/"

        private val nextNotifId = AtomicInteger(8100)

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
    @Volatile
    private var pendingNotification: Pair<String, String>? = null

    // Reusable off-heap direct buffers accessed exclusively on `workerThread`.
    private val directReqBuf: ByteBuffer = ByteBuffer.allocateDirect(64 * 1024)
    private val directRespBuf: ByteBuffer = ByteBuffer.allocateDirect(256 * 1024)

    private fun buildBridgeBootstrapScript(abiVer: Int): String = """
        (function() {
          if (window.nexusNative) return;
          const pending = new Map();
          let nextReqId = 1;
          const encoder = new TextEncoder();
          const decoder = new TextDecoder();

          function attachListener() {
            if (!window.nexusHostChannel || window.nexusHostChannel.__nexusBound) return Boolean(window.nexusHostChannel);
            window.nexusHostChannel.__nexusBound = true;
            window.nexusHostChannel.onmessage = (ev) => {
              const raw = ev.data;
              if (!(raw instanceof ArrayBuffer)) return;
              const bytes = new Uint8Array(raw);
              if (bytes.byteLength >= 24) {
                const rid = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(12, true);
                const entry = pending.get(rid);
                if (entry) {
                  pending.delete(rid);
                  entry.resolve(bytes);
                }
              }
            };
            return true;
          }

          window.addEventListener('pagehide', () => {
            for (const [rid, entry] of pending.entries()) {
              pending.delete(rid);
              entry.reject(new Error('Native host bridge detached on pagehide'));
            }
          });

          function encodeJsonFrame(opcode, payloadObj, reqId) {
            const payload = payloadObj === undefined || payloadObj === null
              ? new Uint8Array(0)
              : encoder.encode(typeof payloadObj === 'string' ? payloadObj : JSON.stringify(payloadObj));
            const buf = new ArrayBuffer(24 + payload.byteLength);
            const u8 = new Uint8Array(buf);
            const dv = new DataView(buf);
            u8[0] = 0x4E; u8[1] = 0x58; u8[2] = 0x48; u8[3] = 0x42; // 'NXHB'
            dv.setUint16(4, 1, true);
            dv.setUint16(6, opcode, true);
            dv.setUint32(8, 0, true);
            dv.setUint32(12, reqId, true);
            dv.setUint32(16, payload.byteLength, true);
            dv.setUint32(20, 2, true); // HOST_FLAG_JSON
            u8.set(payload, 24);
            return u8;
          }

          function decodeJsonFrame(bytes) {
            if (!(bytes instanceof Uint8Array) || bytes.byteLength < 24) {
              return { status: -1, opcode: 0, reqId: 0, flags: 0, data: null };
            }
            const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const opcode = dv.getUint16(6, true);
            const status = dv.getUint32(8, true);
            const reqId = dv.getUint32(12, true);
            const len = dv.getUint32(16, true);
            const flags = dv.getUint32(20, true);
            const bodyBytes = bytes.subarray(24, Math.min(bytes.byteLength, 24 + len));
            let data = null;
            if ((flags & 2) !== 0 && bodyBytes.byteLength > 0) {
              try { data = JSON.parse(decoder.decode(bodyBytes)); } catch (_) { data = null; }
            }
            return { status, opcode, reqId, flags, data, raw: bodyBytes };
          }

          window.nexusNative = {
            platform: 'android',
            abiVersion: $abiVer,
            ops: Object.freeze({
              PING: 1,
              PLATFORM_CAPABILITIES: 2,
              PRESENT_NATIVE_UI: 3,
              INVOKE_OS_CAPABILITY: 4,
              COMMIT_UI_OPS: 5,
              LIST_PERIPHERALS: 6,
              CHECK_CONSENT: 7,
              AUTHORIZED_DB_QUERY: 8,
              NOTIFY_LIFECYCLE: 9,
              POLL_EVENTS: 10,
              MESH_OVERLAY_STATUS: 19
            }),
            dispatchBinary: (frame) => new Promise((resolve, reject) => {
              if (!attachListener()) {
                reject(new Error('nexusHostChannel unavailable on this origin'));
                return;
              }
              const rid = new DataView(frame.buffer, frame.byteOffset, frame.byteLength).getUint32(12, true);
              pending.set(rid, { resolve, reject });
              const ab = frame.byteOffset === 0 && frame.byteLength === frame.buffer.byteLength
                ? frame.buffer
                : frame.slice().buffer;
              window.nexusHostChannel.postMessage(ab);
            }),
            callJson: async (opcode, payloadObj) => {
              const reqId = nextReqId++;
              const frame = encodeJsonFrame(opcode, payloadObj, reqId);
              const resp = await window.nexusNative.dispatchBinary(frame);
              return decodeJsonFrame(resp);
            }
          };

          attachListener();
          window.dispatchEvent(new CustomEvent('nexus-native-ready', { detail: { platform: 'android', abiVersion: $abiVer } }));
        })();
    """.trimIndent()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        workerThread = HandlerThread("nexus-nxhb-worker").apply { start() }
        workerHandler = Handler(workerThread.looper)
        ensureHostAlertChannel()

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
                            .put("occupied_ipv4", cfg.optJSONArray("occupied_ipv4") ?: JSONArray())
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
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        val bootstrapScript = buildBridgeBootstrapScript(abiVer)

        webView = WebView(this).apply {
            setBackgroundColor(0xFF070B14.toInt())
            overScrollMode = WebView.OVER_SCROLL_NEVER
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            settings.setSupportZoom(false)
            settings.builtInZoomControls = false
            settings.displayZoomControls = false
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ): WebResourceResponse? {
                    val uri = request.url
                    // Serve root or client-side SPA routes on LOCAL_CONSOLE_ORIGIN via bundled assets
                    if (uri.host == "appassets.androidplatform.net") {
                        val p = uri.path ?: "/"
                        if (p == "/" || p.isEmpty()) {
                            return assetLoader.shouldInterceptRequest(Uri.parse("$LOCAL_CONSOLE_ORIGIN/index.html"))
                        }
                        assetLoader.shouldInterceptRequest(uri)?.let { return it }
                        // SPA history fallback for clean client routes without file extensions (e.g. /hardware, /native, /db)
                        if (!p.substringAfterLast('/').contains('.')) {
                            return assetLoader.shouldInterceptRequest(Uri.parse("$LOCAL_CONSOLE_ORIGIN/index.html"))
                        }
                    }
                    return assetLoader.shouldInterceptRequest(uri)
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean {
                    val targetOrigin = canonicalOrigin(request.url.toString())
                    if (targetOrigin != null && targetOrigin in NAVIGABLE_ORIGINS) {
                        return false
                    }
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, request.url))
                    } catch (_: Exception) {}
                    return true
                }

                override fun onPageFinished(view: WebView, url: String) {
                    val pageOrigin = canonicalOrigin(url) ?: ""
                    currentWebOrigin = pageOrigin
                    if (pageOrigin !in trustedOrigins) return
                    // Idempotent fallback if DOCUMENT_START_SCRIPT is unsupported on older WebViews
                    view.evaluateJavascript(bootstrapScript, null)
                }
            }
        }

        // Attach genuine raw ArrayBuffer WebMessageListener restricted strictly to `trustedOrigins`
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
                workerHandler.post {
                    handleIncomingNxhbOnWorker(reqBytes, replyProxy)
                }
            }
        }

        // Inject `window.nexusNative` deterministically BEFORE any document script executes!
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(webView, bootstrapScript, trustedOrigins)
        }

        // Ultra-thin OS-only bridge (VPN start/stop & external links; zero business logic or disk scraping).
        webView.addJavascriptInterface(NexusAndroidConsoleBridge(), "nexusAndroidHost")

        setContentView(webView)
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
        if (!::webView.isInitialized) {
            super.onBackPressed()
            return
        }
        // Let Nexus-Shell handle Back first (closing drawer/modals/context-menu or stepping back)
        if (currentWebOrigin == LOCAL_CONSOLE_ORIGIN) {
            webView.evaluateJavascript(
                "(function(){ return (typeof window.__nexusShellHandleBack === 'function') ? Boolean(window.__nexusShellHandleBack()) : false; })()"
            ) { result ->
                if (result != "true") {
                    if (webView.canGoBack()) {
                        webView.goBack()
                    } else {
                        super.onBackPressed()
                    }
                }
            }
        } else if (webView.canGoBack()) {
            webView.goBack()
        } else {
            webView.loadUrl(DEFAULT_TRUSTED_URL)
        }
    }

    /**
     * Ultra-thin OS-only Activity bridge for the bundled Nexus-Shell mobile host.
     * All Mesh, Hardware, Capability, Consent, and DB data flows strictly through live `NXHB` v1.
     */
    inner class NexusAndroidConsoleBridge {
        private fun isLocalConsole(): Boolean = currentWebOrigin == LOCAL_CONSOLE_ORIGIN

        @JavascriptInterface
        fun getVpnSummary(): String {
            if (!isLocalConsole()) return "{}"
            val (verName, verCode) = installedAppVersionInfo()
            val canInstall = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                try { packageManager.canRequestPackageInstalls() } catch (_: Exception) { false }
            } else {
                true
            }
            return JSONObject()
                .put("active", NexusVpnService.isMeshActive)
                .put("summary", NexusVpnService.lastStatusSummary)
                .put("device_model", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
                .put("android_sdk", Build.VERSION.SDK_INT)
                .put("app_version", verName)
                .put("app_version_code", verCode)
                .put("can_install_updates", canInstall)
                .put("has_mesh_profile", File(File(filesDir, "nexus-mesh"), "mesh-config.json").isFile)
                .toString()
        }

        @JavascriptInterface
        fun importMeshProfile() {
            if (!isLocalConsole()) return
            runOnUiThread {
                try {
                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                        putExtra(
                            Intent.EXTRA_MIME_TYPES,
                            arrayOf(
                                "application/zip",
                                "application/x-zip-compressed",
                                "application/octet-stream"
                            )
                        )
                    }
                    @Suppress("DEPRECATION")
                    startActivityForResult(intent, IMPORT_PROFILE_REQ_CODE)
                } catch (e: Exception) {
                    pushProfileImportResult(false, "Failed opening file picker: ${e.message}")
                }
            }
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
        fun openRemoteShell() {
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
                } catch (_: ActivityNotFoundException) {
                    // No browser installed
                } catch (_: Exception) {}
            }
        }
    }

    private fun installedAppVersionInfo(): Pair<String, Long> {
        return try {
            val pi = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                packageManager.getPackageInfo(packageName, 0)
            }
            val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                pi.longVersionCode
            } else {
                @Suppress("DEPRECATION")
                pi.versionCode.toLong()
            }
            Pair(pi.versionName ?: "0.1.0", code)
        } catch (_: Exception) {
            Pair("0.1.0", 1L)
        }
    }

    private fun handleHostUpdateOnWorker(
        reqBytes: ByteArray,
        reqId: Int,
        payloadLen: Int
    ): ByteArray {
        val reqObj = try {
            if (payloadLen > 0 && NXHB_HEADER_SIZE + payloadLen <= reqBytes.size) {
                JSONObject(String(reqBytes, NXHB_HEADER_SIZE, payloadLen, Charsets.UTF_8))
            } else {
                JSONObject()
            }
        } catch (_: Exception) {
            JSONObject()
        }
        val requestedAction = reqObj.optString("action", "check").trim().lowercase()
        val isInstall = requestedAction == "install"

        if (isInstall && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val allowed = try {
                packageManager.canRequestPackageInstalls()
            } catch (_: Exception) {
                false
            }
            if (!allowed) {
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        try {
                            val intent = Intent(
                                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:$packageName")
                            )
                            startActivity(intent)
                        } catch (e: Exception) {
                            Log.w("NexusHost", "Failed opening unknown app sources settings: ${e.message}")
                        }
                    }
                }
                val errPayload = JSONObject()
                    .put("ok", false)
                    .put("permission_requested", true)
                    .put(
                        "error",
                        "Enable 'Allow from this source' for Nexus-IO Host in Android Settings, then tap Download & Install again."
                    )
                    .toString()
                    .toByteArray(Charsets.UTF_8)
                return encodeNxhbJsonResponse(NXHB_OP_HOST_UPDATE, 6, reqId, errPayload)
            }
        }

        val (verName, verCode) = installedAppVersionInfo()
        val primaryAbi = Build.SUPPORTED_ABIS.firstOrNull()?.lowercase() ?: "arm64-v8a"
        val defaultTarget = if (primaryAbi.contains("x86_64")) "android-x86_64" else "android-arm64"
        if (!reqObj.has("target") || reqObj.optString("target").isBlank()) {
            reqObj.put("target", defaultTarget)
        }
        if (!reqObj.has("current_version") || reqObj.optString("current_version").isBlank()) {
            reqObj.put("current_version", verName)
        }
        if (!reqObj.has("current_version_code")) {
            reqObj.put("current_version_code", verCode)
        }
        val sourceApk = applicationInfo?.sourceDir
        if (!sourceApk.isNullOrBlank() && !reqObj.has("installed_artifact_path")) {
            reqObj.put("installed_artifact_path", sourceApk)
        }
        if (isInstall || requestedAction == "download") {
            reqObj.put("action", "download")
            val updatesDir = File(cacheDir, "updates")
            updatesDir.mkdirs()
            reqObj.put("dest_dir", updatesDir.absolutePath)
        }

        // Rebuild NXHB v1 frame and delegate 100% of TLS, Ed25519 manifest signature, BLAKE3,
        // and SHA-256 verification to the authoritative Rust runtime (`HostOpCode::HostUpdate`).
        val rustReqPayload = reqObj.toString().toByteArray(Charsets.UTF_8)
        val rustReqFrame = encodeNxhbJsonResponse(NXHB_OP_HOST_UPDATE, 0, reqId, rustReqPayload)
        val rustResp = dispatchDirectOnWorker(rustReqFrame)

        if (!isInstall || rustResp.size < NXHB_HEADER_SIZE) {
            return rustResp
        }

        val rHdr = ByteBuffer.wrap(rustResp, 0, NXHB_HEADER_SIZE).order(ByteOrder.LITTLE_ENDIAN)
        val status = rHdr.getInt(8)
        val rLen = rHdr.getInt(16)
        if (status != 0 || NXHB_HEADER_SIZE + rLen != rustResp.size) {
            return rustResp
        }
        val rJson = try {
            JSONObject(String(rustResp, NXHB_HEADER_SIZE, rLen, Charsets.UTF_8))
        } catch (_: Exception) {
            return rustResp
        }
        val savedPath = rJson.optString("saved_path", "")
        if (savedPath.isBlank()) {
            return rustResp
        }
        val apkFile = File(savedPath)
        if (!apkFile.isFile) {
            rJson.put("ok", false).put("error", "Verified APK file missing at $savedPath")
            return encodeNxhbJsonResponse(
                NXHB_OP_HOST_UPDATE,
                10,
                reqId,
                rJson.toString().toByteArray(Charsets.UTF_8)
            )
        }

        // Guard against Android INSTALL_FAILED_VERSION_DOWNGRADE before launching GooglePackageInstaller
        val archiveInfo = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getPackageArchiveInfo(
                    apkFile.absolutePath,
                    PackageManager.PackageInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                packageManager.getPackageArchiveInfo(apkFile.absolutePath, 0)
            }
        } catch (_: Exception) {
            null
        }
        if (archiveInfo != null) {
            val archiveVerCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                archiveInfo.longVersionCode
            } else {
                @Suppress("DEPRECATION")
                archiveInfo.versionCode.toLong()
            }
            rJson.put("remote_version_code", archiveVerCode)
            if (archiveInfo.packageName != packageName) {
                rJson.put("ok", false)
                    .put("error", "APK package mismatch: expected $packageName, got ${archiveInfo.packageName}")
                return encodeNxhbJsonResponse(
                    NXHB_OP_HOST_UPDATE,
                    10,
                    reqId,
                    rJson.toString().toByteArray(Charsets.UTF_8)
                )
            }
            if (archiveVerCode < verCode) {
                rJson.put("ok", true)
                    .put("action", "ahead_of_channel")
                    .put("update_available", false)
                    .put("installer_launched", false)
                    .put(
                        "message",
                        "Installed build (#$verCode) is already newer than published beta (#$archiveVerCode) — Android blocks downgrades."
                    )
                return encodeNxhbJsonResponse(
                    NXHB_OP_HOST_UPDATE,
                    0,
                    reqId,
                    rJson.toString().toByteArray(Charsets.UTF_8)
                )
            }
        }

        val launchErr = AtomicReference<String?>(null)
        val latch = CountDownLatch(1)
        runOnUiThread {
            try {
                if (!isFinishing && !isDestroyed) {
                    val apkUri = FileProvider.getUriForFile(
                        this,
                        "$packageName.updateprovider",
                        apkFile
                    )
                    val installIntent = Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(apkUri, "application/vnd.android.package-archive")
                        clipData = ClipData.newRawUri("nexus-update.apk", apkUri)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    startActivity(installIntent)
                }
            } catch (e: Exception) {
                launchErr.set(e.message ?: "Failed launching Android package installer")
            } finally {
                latch.countDown()
            }
        }
        latch.await(3, TimeUnit.SECONDS)
        val err = launchErr.get()
        if (err != null) {
            rJson.put("installer_launched", false).put("error", err)
        } else {
            rJson.put("installer_launched", true)
            rJson.put("action", "installer_launched")
        }
        return encodeNxhbJsonResponse(
            NXHB_OP_HOST_UPDATE,
            if (err == null) 0 else 10,
            reqId,
            rJson.toString().toByteArray(Charsets.UTF_8)
        )
    }

    private fun handleIncomingNxhbOnWorker(reqBytes: ByteArray, replyProxy: JavaScriptReplyProxy) {
        if (hostHandle <= 0L || reqBytes.size < NXHB_HEADER_SIZE) return
        val hdr = ByteBuffer.wrap(reqBytes, 0, NXHB_HEADER_SIZE).order(ByteOrder.LITTLE_ENDIAN)
        val opcode = hdr.getShort(6)
        val reqId = hdr.getInt(12)
        val payloadLen = hdr.getInt(16)

        if (opcode == NXHB_OP_HOST_UPDATE) {
            val respBytes = handleHostUpdateOnWorker(reqBytes, reqId, payloadLen)
            runOnUiThread {
                if (!isFinishing && !isDestroyed) {
                    replyProxy.postMessage(respBytes)
                }
            }
            return
        }

        val respBytes = dispatchDirectOnWorker(reqBytes)

        // If Rust authorized an interactive Native UI modal (`status == 0` + `deferred_async == true`),
        // present the Android dialog asynchronously on the Main thread and reply via once-guarded callback!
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
                val active = NexusVpnService.isMeshActive
                val summary = JSONObject.quote(NexusVpnService.lastStatusSummary)
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('nexus-vpn-status', { detail: { active: $active, summary: $summary } })); window.__refreshHostState && window.__refreshHostState();",
                    null
                )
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

    private fun pushProfileImportResult(ok: Boolean, message: String) {
        runOnUiThread {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized && currentWebOrigin == LOCAL_CONSOLE_ORIGIN) {
                val msgQ = JSONObject.quote(message)
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('nexus-profile-imported', { detail: { ok: $ok, message: $msgQ } }));",
                    null
                )
            }
            pushConsoleRefresh()
        }
    }

    /**
     * Securely import a Node Enrollment / Mesh Profile `.zip` selected via Android Storage Access
     * Framework (`ACTION_OPEN_DOCUMENT`) into app-private `<filesDir>/nexus-mesh/`.
     * Works on non-debuggable Release APKs with zero `adb run-as` and zero storage permissions.
     * Enforces strict Zip-Slip canonical path containment, entry count cap (512), and size cap (64 MiB).
     */
    private fun importMeshProfileZipOnWorker(uri: Uri) {
        val maxEntries = 512
        val maxTotalBytes = 64L * 1024L * 1024L
        val stagingDir = File(filesDir, "nexus-mesh.import-tmp")
        val targetDir = File(filesDir, "nexus-mesh")
        val backupDir = File(filesDir, "nexus-mesh.import-bak")
        try {
            if (NexusVpnService.isMeshActive) {
                try {
                    startService(Intent(this, NexusVpnService::class.java).apply {
                        action = NexusVpnService.ACTION_STOP
                    })
                } catch (_: Exception) {}
                Thread.sleep(400)
            }
            if (stagingDir.exists()) stagingDir.deleteRecursively()
            stagingDir.mkdirs()
            val stagingCanon = stagingDir.canonicalFile

            var entryCount = 0
            var totalBytes = 0L
            val buf = ByteArray(16 * 1024)

            val input = contentResolver.openInputStream(uri)
                ?: throw IllegalStateException("Unable to open selected file")
            ZipInputStream(input.buffered()).use { zis ->
                while (true) {
                    val entry = zis.nextEntry ?: break
                    entryCount += 1
                    if (entryCount > maxEntries) {
                        throw IllegalArgumentException("Archive exceeds max allowed entries ($maxEntries)")
                    }
                    var rel = entry.name.replace('\\', '/').trimStart('/')
                    // Support both full backup layouts (`files/nexus-mesh/...`, `nexus-mesh/...`) and flat bundles
                    if (rel.startsWith("files/nexus-mesh/")) {
                        rel = rel.removePrefix("files/nexus-mesh/")
                    } else if (rel.startsWith("nexus-mesh/")) {
                        rel = rel.removePrefix("nexus-mesh/")
                    } else if (rel == "files/" || rel == "files/nexus-mesh/" || rel == "nexus-mesh/") {
                        zis.closeEntry()
                        continue
                    } else if (rel.startsWith("files/")) {
                        // Ignore top-level `files/nexus.db` or `files/profileInstalled` outside `nexus-mesh/`
                        zis.closeEntry()
                        continue
                    }
                    val isDirEntry = entry.isDirectory || rel.endsWith("/")
                    val cleanRel = rel.trimEnd('/')
                    if (cleanRel.isEmpty() || cleanRel.split('/').any { it == ".." || it == "." }) {
                        zis.closeEntry()
                        continue
                    }
                    val outFile = File(stagingDir, cleanRel).canonicalFile
                    if (!outFile.path.startsWith(stagingCanon.path + File.separator)) {
                        throw SecurityException("Blocked Zip-Slip path escape: ${entry.name}")
                    }
                    if (isDirEntry) {
                        outFile.mkdirs()
                    } else {
                        outFile.parentFile?.mkdirs()
                        outFile.outputStream().use { fos ->
                            while (true) {
                                val n = zis.read(buf)
                                if (n <= 0) break
                                totalBytes += n.toLong()
                                if (totalBytes > maxTotalBytes) {
                                    throw IllegalArgumentException("Archive exceeds 64 MiB safety limit")
                                }
                                fos.write(buf, 0, n)
                            }
                        }
                    }
                    zis.closeEntry()
                }
            }

            val cfgFile = File(stagingDir, "mesh-config.json")
            if (!cfgFile.isFile) {
                throw IllegalArgumentException("ZIP does not contain mesh-config.json")
            }
            // Validate JSON parses cleanly before committing swap
            val cfgObj = JSONObject(cfgFile.readText(Charsets.UTF_8))
            val nodeId = cfgObj.optString("node_id", "mobile-node")

            // When re-importing a profile for the SAME node_id (e.g. rotating TLS certs / ca.crt),
            // preserve existing runtime state (`state.db`, `nexus.db`, `overlay_psks.json`, `cas`)
            // unless explicitly supplied in the ZIP so a live OpenRaft Learner never reverts its log.
            val oldCfgFile = File(targetDir, "mesh-config.json")
            val sameNodeId = try {
                oldCfgFile.isFile && JSONObject(oldCfgFile.readText(Charsets.UTF_8)).optString("node_id", "") == nodeId
            } catch (_: Exception) {
                false
            }
            val dataSubdirRel = run {
                val rawDataDir = cfgObj.optString("data_dir", "").replace('\\', '/').trimEnd('/')
                val marker = "/nexus-mesh/"
                val idx = rawDataDir.indexOf(marker)
                if (idx >= 0) rawDataDir.substring(idx + marker.length) else "data"
            }

            if (backupDir.exists()) backupDir.deleteRecursively()
            if (targetDir.exists() && !targetDir.renameTo(backupDir)) {
                throw IllegalStateException("Failed staging existing mesh directory")
            }
            if (!stagingDir.renameTo(targetDir)) {
                if (backupDir.exists()) backupDir.renameTo(targetDir)
                throw IllegalStateException("Failed activating imported mesh profile")
            }
            if (sameNodeId && dataSubdirRel.isNotEmpty() && !dataSubdirRel.contains("..")) {
                val oldDataDir = File(backupDir, dataSubdirRel)
                val newDataDir = File(targetDir, dataSubdirRel)
                if (oldDataDir.isDirectory) {
                    newDataDir.mkdirs()
                    for (name in listOf("state.db", "nexus.db", "overlay_psks.json", "cas")) {
                        val src = File(oldDataDir, name)
                        val dst = File(newDataDir, name)
                        if (src.exists() && !dst.exists()) {
                            src.renameTo(dst)
                        }
                    }
                }
            }
            if (backupDir.exists()) backupDir.deleteRecursively()

            pushProfileImportResult(
                true,
                if (sameNodeId) {
                    "Updated mesh profile '$nodeId' ($entryCount entries, preserved Raft/DB state). Tap Connect Mesh VPN to resume!"
                } else {
                    "Imported mesh profile '$nodeId' ($entryCount entries). Tap Connect Mesh VPN to join!"
                }
            )
        } catch (e: Exception) {
            Log.e("NexusHost", "Mesh profile ZIP import failed: ${e.message}", e)
            if (stagingDir.exists()) stagingDir.deleteRecursively()
            pushProfileImportResult(false, "Import failed: ${e.message ?: "invalid archive"}")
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
        } else if (requestCode == IMPORT_PROFILE_REQ_CODE && resultCode == RESULT_OK) {
            val uri = data?.data ?: return
            workerHandler.post { importMeshProfileZipOnWorker(uri) }
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == PERM_REQ_CODE) {
            val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
            val notifPerm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                permissions.contains(android.Manifest.permission.POST_NOTIFICATIONS)
            } else false
            if (granted && notifPerm) {
                pendingNotification?.let { (title, body) ->
                    pendingNotification = null
                    postAndroidNotification(title, body)
                }
            }
        }
    }

    override fun onDestroy() {
        NexusVpnService.removeStatusListener(vpnStatusListener)
        if (hostHandle > 0L) {
            NexusNativeAbi.hostNotifyLifecycle(hostHandle, 4 /* TERMINATING */)
            // Detach Activity GlobalRef from Rust while keeping shared HostSession + NexusVpnService alive!
            NexusNativeAbi.hostUnregisterAdapter(hostHandle)
            hostHandle = 0L
        }
        workerThread.quitSafely()
        if (::webView.isInitialized) {
            (webView.parent as? ViewGroup)?.removeView(webView)
            webView.stopLoading()
            webView.removeJavascriptInterface("nexusAndroidHost")
            webView.destroy()
        }
        super.onDestroy()
    }

    private fun ensureHostAlertChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            val channel = NotificationChannel(
                HOST_ALERT_CHANNEL_ID,
                "Nexus-IO Host Alerts",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Notifications delivered via Nexus-IO Native Host ABI"
                enableVibration(true)
            }
            nm.createNotificationChannel(channel)
        }
    }

    private fun postAndroidNotification(title: String, body: String): Int? {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return null
        val notif = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, HOST_ALERT_CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
            .setContentTitle(title)
            .setContentText(body)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setAutoCancel(true)
            .build()
        val id = nextNotifId.incrementAndGet()
        nm.notify(id, notif)
        return id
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
        val perm = androidPermForCapability(capability) ?: return 1
        if (ContextCompat.checkSelfPermission(this, perm) == PackageManager.PERMISSION_GRANTED) {
            return 1
        }
        runOnUiThread {
            if (!isFinishing && !isDestroyed) {
                ActivityCompat.requestPermissions(this, arrayOf(perm), PERM_REQ_CODE)
            }
        }
        return 3 // PENDING (non-blocking OS permission prompt)
    }

    private fun triggerHaptics(style: String): Boolean {
        val lower = style.lowercase()
        val durationMs = when (lower) {
            "heavy" -> 50L
            "medium" -> 30L
            "tick", "selection" -> 15L
            else -> 22L
        }
        val amp = when (lower) {
            "heavy" -> 255
            "medium" -> 185
            "tick", "selection" -> 120
            else -> VibrationEffect.DEFAULT_AMPLITUDE
        }
        // Trigger immediate UI-view haptic feedback so Samsung One UI honors touch haptics even in silent mode
        val viewConst = when (lower) {
            "heavy" -> HapticFeedbackConstants.LONG_PRESS
            "tick", "selection" -> HapticFeedbackConstants.CLOCK_TICK
            else -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                HapticFeedbackConstants.CONFIRM
            } else {
                HapticFeedbackConstants.VIRTUAL_KEY
            }
        }
        runOnUiThread {
            if (::webView.isInitialized && !isFinishing && !isDestroyed) {
                @Suppress("DEPRECATION")
                webView.performHapticFeedback(viewConst, HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING)
            }
        }
        val vib: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
            vm?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
        if (vib == null || !vib.hasVibrator()) return false
        val effect = VibrationEffect.createOneShot(durationMs, amp)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val attrs = VibrationAttributes.Builder()
                .setUsage(VibrationAttributes.USAGE_TOUCH)
                .build()
            vib.vibrate(effect, attrs)
        } else {
            vib.vibrate(effect)
        }
        return true
    }

    private fun runOnUiThreadSync(block: () -> JSONObject): JSONObject {
        if (isFinishing || isDestroyed) {
            return JSONObject().put("ok", false).put("error", "Activity is finishing")
        }
        val resultRef = AtomicReference<JSONObject>(JSONObject().put("ok", false))
        val latch = CountDownLatch(1)
        runOnUiThread {
            try {
                resultRef.set(block())
            } catch (e: Exception) {
                resultRef.set(JSONObject().put("ok", false).put("error", e.message ?: "UI error"))
            } finally {
                latch.countDown()
            }
        }
        latch.await(2, TimeUnit.SECONDS)
        return resultRef.get()
    }

    /**
     * Strict 3-layer native adapter hook called by Rust (`ffi_jni.rs`) after Rust enforces
     * `CapabilitySet`, `ConsentProvider`, and strategy negotiation.
     * - Interactive modals (`ui.present`) return `{"deferred_async":true}` immediately.
     * - Native OS capabilities (`os.*` / `ui.clipboard.*` / `ui.haptics.*` / `ui.notify.*` / `ui.share`)
     *   execute directly and return real structured results.
     * - Unknown operations fail closed (`null` -> Rust `HardwareStatus::Error`).
     */
    fun nativeInvoke(op: String, payload: ByteArray): ByteArray? {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            return null
        }
        val req = try {
            if (payload.isEmpty()) JSONObject() else JSONObject(String(payload, Charsets.UTF_8))
        } catch (_: Exception) {
            JSONObject()
        }
        val lowerOp = op.trim().lowercase()
        return when (lowerOp) {
            "ui.present" -> {
                val cap = req.optString("capability", "")
                if (cap == "date-picker" || cap == "time-picker" || cap == "share-sheet"
                    || cap == "alert-dialog" || cap == "confirm-dialog"
                ) {
                    JSONObject()
                        .put("deferred_async", true)
                        .put("capability", cap)
                        .toString()
                        .toByteArray(Charsets.UTF_8)
                } else {
                    null // Fail closed for non-UI or unsupported native UI capability
                }
            }
            "ui.clipboard.write", "os.clipboard.write" -> {
                val text = req.optString("text", "")
                val res = runOnUiThreadSync {
                    val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                    cm?.setPrimaryClip(ClipData.newPlainText("nexus", text))
                    JSONObject().put("ok", cm != null).put("written", cm != null).put("length", text.length)
                }
                res.toString().toByteArray(Charsets.UTF_8)
            }
            "ui.clipboard.read", "os.clipboard.read" -> {
                val res = runOnUiThreadSync {
                    val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                    val item = cm?.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)
                    val text = item?.coerceToText(this)?.toString() ?: ""
                    JSONObject().put("ok", cm != null).put("text", text)
                }
                res.toString().toByteArray(Charsets.UTF_8)
            }
            "ui.haptics.impact", "os.haptics" -> {
                val style = req.optString("style", "medium")
                val ok = try { triggerHaptics(style) } catch (_: Exception) { false }
                JSONObject().put("ok", ok).put("impact", ok).put("style", style)
                    .toString().toByteArray(Charsets.UTF_8)
            }
            "ui.notify.send", "os.notify" -> {
                val title = req.optString("title", "Nexus-IO")
                val body = req.optString("body", req.optString("message", ""))
                val canNotify = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                    || ContextCompat.checkSelfPermission(
                        this,
                        android.Manifest.permission.POST_NOTIFICATIONS
                    ) == PackageManager.PERMISSION_GRANTED
                if (!canNotify) {
                    pendingNotification = Pair(title, body)
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        runOnUiThread {
                            if (!isFinishing && !isDestroyed) {
                                ActivityCompat.requestPermissions(
                                    this,
                                    arrayOf(android.Manifest.permission.POST_NOTIFICATIONS),
                                    PERM_REQ_CODE
                                )
                            }
                        }
                    }
                    JSONObject()
                        .put("ok", false)
                        .put("permission_requested", true)
                        .put("error", "POST_NOTIFICATIONS permission requested — approve prompt to deliver notification")
                        .toString()
                        .toByteArray(Charsets.UTF_8)
                } else {
                    val id = postAndroidNotification(title, body)
                    JSONObject().put("ok", id != null).put("notification_id", id ?: -1)
                        .toString().toByteArray(Charsets.UTF_8)
                }
            }
            "ui.share", "os.share" -> {
                val text = req.optString("text", "")
                val title = req.optString("title", "Share")
                val res = runOnUiThreadSync {
                    try {
                        val sendIntent = Intent(Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(Intent.EXTRA_TEXT, text)
                        }
                        startActivity(Intent.createChooser(sendIntent, title))
                        JSONObject().put("ok", true).put("dispatched", true)
                    } catch (e: ActivityNotFoundException) {
                        JSONObject().put("ok", false).put("error", "No share handler available")
                    }
                }
                res.toString().toByteArray(Charsets.UTF_8)
            }
            else -> null // Fail closed on unrecognized ops (never fake {"ok":true}!)
        }
    }

    /** Fully asynchronous native UI presentation on the Main thread with once-guarded completion. */
    fun presentNativeUiAsync(capability: String, paramsJson: String, onResult: (JSONObject) -> Unit) {
        val replied = AtomicBoolean(false)
        val finishOnce: (JSONObject) -> Unit = { res ->
            if (replied.compareAndSet(false, true)) {
                onResult(res)
            }
        }
        runOnUiThread {
            if (isFinishing || isDestroyed) {
                finishOnce(JSONObject().put("cancelled", true))
                return@runOnUiThread
            }
            when (capability) {
                "date-picker" -> {
                    val cal = Calendar.getInstance()
                    DatePickerDialog(
                        this,
                        { _, y, m, d ->
                            val iso = "%04d-%02d-%02d".format(y, m + 1, d)
                            finishOnce(JSONObject().put("value", iso).put("cancelled", false))
                        },
                        cal.get(Calendar.YEAR),
                        cal.get(Calendar.MONTH),
                        cal.get(Calendar.DAY_OF_MONTH)
                    ).apply {
                        setOnCancelListener { finishOnce(JSONObject().put("cancelled", true)) }
                        setOnDismissListener { finishOnce(JSONObject().put("cancelled", true)) }
                    }.show()
                }
                "time-picker" -> {
                    val cal = Calendar.getInstance()
                    TimePickerDialog(
                        this,
                        { _, h, min ->
                            val hhmm = "%02d:%02d".format(h, min)
                            finishOnce(JSONObject().put("value", hhmm).put("cancelled", false))
                        },
                        cal.get(Calendar.HOUR_OF_DAY),
                        cal.get(Calendar.MINUTE),
                        true
                    ).apply {
                        setOnCancelListener { finishOnce(JSONObject().put("cancelled", true)) }
                        setOnDismissListener { finishOnce(JSONObject().put("cancelled", true)) }
                    }.show()
                }
                "share-sheet" -> {
                    val params = try { JSONObject(paramsJson) } catch (_: Exception) { JSONObject() }
                    try {
                        val sendIntent = Intent(Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(Intent.EXTRA_TEXT, params.optString("text", ""))
                        }
                        startActivity(Intent.createChooser(sendIntent, params.optString("title", "Share")))
                        finishOnce(JSONObject().put("dispatched", true).put("cancelled", false))
                    } catch (_: ActivityNotFoundException) {
                        finishOnce(JSONObject().put("dispatched", false).put("cancelled", true).put("error", "No share handler"))
                    }
                }
                "alert-dialog", "confirm-dialog" -> {
                    val params = try { JSONObject(paramsJson) } catch (_: Exception) { JSONObject() }
                    val builder = AlertDialog.Builder(this)
                        .setTitle(params.optString("title", "Nexus"))
                        .setMessage(params.optString("message", ""))
                        .setPositiveButton("OK") { _, _ ->
                            finishOnce(JSONObject().put("confirmed", true).put("cancelled", false))
                        }
                        .setOnCancelListener {
                            finishOnce(JSONObject().put("confirmed", false).put("cancelled", true))
                        }
                    if (capability == "confirm-dialog") {
                        builder.setNegativeButton("Cancel") { _, _ ->
                            finishOnce(JSONObject().put("confirmed", false).put("cancelled", true))
                        }
                    }
                    val dlg = builder.create()
                    dlg.setOnDismissListener {
                        finishOnce(JSONObject().put("confirmed", false).put("cancelled", true))
                    }
                    dlg.show()
                }
                else -> finishOnce(JSONObject().put("unsupported", true).put("cancelled", true))
            }
        }
    }

    /**
     * Executes strictly on `workerThread` using reusable off-heap direct ByteBuffers.
     * If the response exceeds `directRespBuf.capacity()`, Rust stages the ALREADY-COMPUTED
     * response bytes and returns `-required_len`; we drain them via `hostTakePendingDirectResponse`
     * so mutating opcodes are NEVER executed twice!
     */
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
            if (n < 0) {
                return NexusNativeAbi.hostTakePendingDirectResponse(hostHandle) ?: ByteArray(0)
            }
            return ByteArray(0)
        }
        return NexusNativeAbi.hostDispatchBinary(hostHandle, reqFrame)
    }
}
