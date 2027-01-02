//! Device-native modern web rendering engine integration for Nexus-IO (`--features gui`).
//!
//! Zero Electron, zero bundled Chromium, zero third-party browser shells:
//! - **Windows:** OS-provided `WebView2` (Edge Chromium engine)
//! - **macOS:** OS-provided `WKWebView` (Apple WebKit)
//! - **Linux:** OS-provided `WebKitGTK`
//! - **Android:** OS-provided `Android System WebView` (`android.webkit.WebView`)
//! - **iOS:** OS-provided `WKWebView` (Apple WebKit, `W^X` compliant)

use anyhow::Result;
use serde::{Deserialize, Serialize};

/// Device-native modern web rendering engine bound to the host operating system.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NativeWebViewEngine {
    /// Windows OS WebView2 (Microsoft Edge Chromium runtime)
    WebView2,
    /// Apple macOS / iOS WKWebView (WebKit)
    WKWebView,
    /// Linux WebKitGTK
    WebKitGtk,
    /// Android System WebView (android.webkit.WebView)
    AndroidWebView,
    /// Fallback for exotic / headless-only targets
    Unsupported,
}

impl NativeWebViewEngine {
    /// Returns the device-native web rendering engine for the current compilation target.
    pub const fn current() -> Self {
        #[cfg(target_os = "windows")]
        {
            Self::WebView2
        }
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        {
            Self::WKWebView
        }
        #[cfg(target_os = "linux")]
        {
            Self::WebKitGtk
        }
        #[cfg(target_os = "android")]
        {
            Self::AndroidWebView
        }
        #[cfg(not(any(
            target_os = "windows",
            target_os = "macos",
            target_os = "ios",
            target_os = "linux",
            target_os = "android"
        )))]
        {
            Self::Unsupported
        }
    }

    pub const fn as_str(&self) -> &'static str {
        match self {
            Self::WebView2 => "WebView2 (Windows Native)",
            Self::WKWebView => "WKWebView (Apple Native)",
            Self::WebKitGtk => "WebKitGTK (Linux Native)",
            Self::AndroidWebView => "Android System WebView (Android Native)",
            Self::Unsupported => "Unsupported (Headless Only)",
        }
    }
}

/// Configuration for launching a device-native GUI window pointing at a Nexus-IO gateway or cell.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NativeWindowConfig {
    pub title: String,
    pub url: String,
    pub width: f64,
    pub height: f64,
    pub resizable: bool,
    pub decorations: bool,
    pub transparent: bool,
    pub devtools: bool,
}

impl Default for NativeWindowConfig {
    fn default() -> Self {
        Self {
            title: "Nexus-IO".to_string(),
            url: "http://127.0.0.1:8080".to_string(),
            width: 1280.0,
            height: 800.0,
            resizable: true,
            decorations: true,
            transparent: false,
            devtools: cfg!(debug_assertions),
        }
    }
}

/// Diagnostic descriptor exposed by `CapabilityRegistry` and mobile host bridges.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NativeGuiDescriptor {
    pub compiled: bool,
    pub target_os: &'static str,
    pub engine: NativeWebViewEngine,
    pub engine_label: &'static str,
}

impl NativeGuiDescriptor {
    pub const fn current() -> Self {
        let engine = NativeWebViewEngine::current();
        Self {
            compiled: cfg!(feature = "gui-webview"),
            target_os: std::env::consts::OS,
            engine,
            engine_label: engine.as_str(),
        }
    }
}

/// Launch a device-native OS WebView window (`WebView2` / `WKWebView` / `WebKitGTK`).
///
/// Must be called on the main OS thread on desktop platforms.
#[cfg(all(feature = "gui-webview", not(any(target_os = "android", target_os = "ios"))))]
pub fn launch_native_window(config: NativeWindowConfig) -> Result<()> {
    use tao::dpi::LogicalSize;
    use tao::event::{Event, WindowEvent};
    use tao::event_loop::{ControlFlow, EventLoop};
    use tao::window::WindowBuilder;
    use wry::WebViewBuilder;

    let event_loop = EventLoop::new();
    let window = WindowBuilder::new()
        .with_title(&config.title)
        .with_inner_size(LogicalSize::new(config.width, config.height))
        .with_resizable(config.resizable)
        .with_decorations(config.decorations)
        .with_transparent(config.transparent)
        .build(&event_loop)
        .map_err(|e| anyhow::anyhow!("Failed to create native OS window: {}", e))?;

    let _webview = WebViewBuilder::new()
        .with_url(&config.url)
        .with_devtools(config.devtools)
        .with_transparent(config.transparent)
        .build(&window)
        .map_err(|e| {
            anyhow::anyhow!(
                "Failed to initialize native {} webview: {}",
                NativeWebViewEngine::current().as_str(),
                e
            )
        })?;

    println!(
        "🖥️  Native GUI launched via {} -> {}",
        NativeWebViewEngine::current().as_str(),
        config.url
    );

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        if let Event::WindowEvent {
            event: WindowEvent::CloseRequested,
            ..
        } = event
        {
            *control_flow = ControlFlow::Exit;
        }
    });
}

/// On Android and iOS, the mobile OS Activity / UIViewController owns the main UI thread
/// and attaches its native `WebView` / `WKWebView` to `config.url`.
#[cfg(all(feature = "gui-webview", any(target_os = "android", target_os = "ios")))]
pub fn launch_native_window(config: NativeWindowConfig) -> Result<()> {
    println!(
        "📱 Native mobile WebView host bridge ready ({}) -> {}",
        NativeWebViewEngine::current().as_str(),
        config.url
    );
    Ok(())
}

/// Headless build stub when `--features gui` is not enabled.
#[cfg(not(feature = "gui-webview"))]
pub fn launch_native_window(_config: NativeWindowConfig) -> Result<()> {
    anyhow::bail!(
        "Native GUI is not compiled into this binary. Rebuild with `--features gui` to enable {}.",
        NativeWebViewEngine::current().as_str()
    )
}

/// Configuration for the optional desktop System Tray + Native WebView Mesh Dashboard (`nexus tray`).
#[derive(Debug, Clone)]
pub struct DesktopTrayConfig {
    /// Local Nexus-IO daemon management API URL (e.g. `https://100.92.10.250:8443`).
    pub api_url: String,
    /// ClusterAdmin / Operator local key JSON used by the loopback proxy (never exposed to JS).
    pub operator_key_id: String,
    pub operator_privkey: String,
    pub operator_sig_alg: crate::security::SignatureAlgorithm,
    /// Optional TLS CA PEM for communicating with the local daemon over HTTPS.
    pub tls_ca_pem: Option<Vec<u8>>,
    /// Start hidden in the system tray (no initial window popup; click tray icon to open).
    pub start_hidden: bool,
}

#[cfg(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios"))))]
include!(concat!(env!("OUT_DIR"), "/embedded_shell_assets.rs"));

/// Inject the thin loopback `window.nexusNative` + `window.nexusAndroidHost` bridge into the
/// exact shared Nexus-Shell `index.html` (identical UI/pages/components to the Android host).
#[cfg(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios"))))]
fn build_desktop_shell_index_html(token: &str, initial_summary_json: &str) -> String {
    let base_html = lookup_embedded_shell_asset("/index.html")
        .map(|(_, bytes)| String::from_utf8_lossy(bytes).into_owned())
        .unwrap_or_else(|| {
            "<!DOCTYPE html><html><head><title>Aerea-Nexus</title></head><body><h1>Nexus-Shell assets missing</h1></body></html>".to_string()
        });
    let token_js = serde_json::to_string(token).unwrap_or_else(|_| "\"\"".to_string());
    let summary_js = serde_json::to_string(initial_summary_json).unwrap_or_else(|_| "\"{}\"".to_string());
    let bridge_script = format!(
        r#"<script>
(function() {{
  const __NX_TOK = {token_js};
  let __nxSummary = {summary_js};
  async function __nxPost(path, body) {{
    const res = await fetch(path, {{
      method: 'POST',
      credentials: 'same-origin',
      headers: {{ 'Content-Type': 'application/json', 'X-Nexus-Tray-Token': __NX_TOK }},
      body: JSON.stringify(body || {{}})
    }});
    return await res.json();
  }}
  window.nexusNative = {{
    callJson: async function(opcode, payload) {{
      const resp = await __nxPost('/__nx/call', {{ opcode: Number(opcode), payload: payload || {{}} }});
      if (resp && typeof resp.__summary_json === 'string') {{
        __nxSummary = resp.__summary_json;
      }}
      return resp;
    }}
  }};
  window.nexusAndroidHost = {{
    getVpnSummary: function() {{ return __nxSummary; }},
    startVpn: function() {{
      __nxPost('/__nx/host', {{ action: 'restart' }}).then(() => {{
        setTimeout(() => window.dispatchEvent(new CustomEvent('nexus-vpn-status')), 1500);
      }}).catch(() => {{}});
    }},
    stopVpn: function() {{
      __nxPost('/__nx/host', {{ action: 'restart' }}).then(() => {{
        setTimeout(() => window.dispatchEvent(new CustomEvent('nexus-vpn-status')), 1500);
      }}).catch(() => {{}});
    }},
    importMeshProfile: function() {{
      window.dispatchEvent(new CustomEvent('nexus-profile-imported', {{
        detail: {{ ok: true, message: 'Desktop host uses local cluster.json configuration.' }}
      }}));
    }},
    openRemoteShell: function() {{
      __nxPost('/__nx/host', {{ action: 'open_web_shell' }}).catch(() => {{}});
    }}
  }};
  window.nexusDesktopHost = window.nexusAndroidHost;
  window.addEventListener('DOMContentLoaded', () => {{
    window.dispatchEvent(new CustomEvent('nexus-native-ready'));
  }});
}})();
</script>"#
    );
    let patched = base_html.replace(
        "<title>Nexus-IO — Mobile Host Shell</title>",
        "<title>Aerea-Nexus — Desktop Host</title>",
    );
    if let Some(pos) = patched.find("</head>") {
        let mut out = String::with_capacity(patched.len() + bridge_script.len() + 4);
        out.push_str(&patched[..pos]);
        out.push_str(&bridge_script);
        out.push_str(&patched[pos..]);
        out
    } else {
        format!("{}{}", bridge_script, patched)
    }
}

/// Helper: validate tray session token from `?token=`, `X-Nexus-Tray-Token`, or `nx_tray_tok` cookie.
#[cfg(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios"))))]
fn tray_request_authorized(req: &salvo::Request, expected: &str) -> bool {
    if req.query::<String>("token").as_deref() == Some(expected) {
        return true;
    }
    if req
        .headers()
        .get("x-nexus-tray-token")
        .and_then(|v| v.to_str().ok())
        == Some(expected)
    {
        return true;
    }
    if let Some(cookie_hdr) = req.headers().get("cookie").and_then(|v| v.to_str().ok()) {
        for part in cookie_hdr.split(';') {
            let trimmed = part.trim();
            if let Some(val) = trimmed.strip_prefix("nx_tray_tok=") {
                if val.trim() == expected {
                    return true;
                }
            }
        }
    }
    false
}

/// Generate a crisp 32x32 RGBA hexagonal Aerea-Nexus tray icon programmatically (zero asset files).
#[cfg(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios"))))]
fn build_nexus_tray_icon() -> Result<tray_icon::Icon> {
    const W: u32 = 32;
    const H: u32 = 32;
    let mut rgba = vec![0u8; (W * H * 4) as usize];
    let cx = 15.5_f32;
    let cy = 15.5_f32;
    for y in 0..H {
        for x in 0..W {
            let dx = x as f32 - cx;
            let dy = y as f32 - cy;
            let dist = (dx * dx + dy * dy).sqrt();
            let idx = ((y * W + x) * 4) as usize;
            if dist <= 14.2 {
                if dist >= 10.6 {
                    // Outer indigo/violet Nexus emblem ring
                    rgba[idx] = 87;
                    rgba[idx + 1] = 13;
                    rgba[idx + 2] = 248;
                    rgba[idx + 3] = 255;
                } else if dist <= 5.4 {
                    // Inner cyan-emerald active hub core
                    rgba[idx] = 0;
                    rgba[idx + 1] = 205;
                    rgba[idx + 2] = 183;
                    rgba[idx + 3] = 255;
                } else {
                    // Deep navy interior
                    rgba[idx] = 11;
                    rgba[idx + 1] = 18;
                    rgba[idx + 2] = 32;
                    rgba[idx + 3] = 255;
                }
            }
        }
    }
    tray_icon::Icon::from_rgba(rgba, W, H)
        .map_err(|e| anyhow::anyhow!("Failed building Nexus-IO tray icon: {}", e))
}

/// Launch the optional Desktop System Tray + Native WebView Host App (`nexus tray`).
/// Renders the exact same Nexus-Shell UI (`index.html`, `nexus-ux.min.js`, `_pages/mesh.html`,
/// `_pages/hardware.html`, `_pages/native.html`, `_pages/db.html`) as the Android mobile app,
/// hides cleanly in the OS system tray on close (`ControlFlow::Wait`), and keeps the background
/// Nexus-IO daemon/service running independently.
#[cfg(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios"))))]
pub fn launch_system_tray_app(config: DesktopTrayConfig) -> Result<()> {
    use salvo::http::header::{CONTENT_TYPE, SET_COOKIE};
    use salvo::prelude::*;
    use std::sync::Arc;
    use tao::dpi::LogicalSize;
    use tao::event::{Event, StartCause, WindowEvent};
    use tao::event_loop::{ControlFlow, EventLoopBuilder};
    use tao::window::WindowBuilder;
    use tray_icon::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
    use tray_icon::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    use wry::WebViewBuilder;

    #[derive(Debug)]
    enum TrayUserEvent {
        Tray(TrayIconEvent),
        Menu(MenuEvent),
    }

    struct LocalTrayProxyState {
        token: String,
        cfg: DesktopTrayConfig,
        tls: Option<crate::daemon::client::DaemonTlsClientConfig>,
        summary_cache: tokio::sync::RwLock<String>,
    }

    let desktop_model = format!(
        "{} • {}",
        std::env::consts::OS,
        NativeWebViewEngine::current().as_str()
    );
    let initial_summary = serde_json::json!({
        "is_desktop": true,
        "active": false,
        "summary": format!("Connecting to {}...", config.api_url),
        "device_model": desktop_model,
        "android_sdk": 0,
        "has_mesh_profile": true,
        "app_version": env!("CARGO_PKG_VERSION"),
        "app_version_code": ""
    })
    .to_string();

    let session_token = uuid::Uuid::new_v4().to_string();
    let tls_opt = config
        .tls_ca_pem
        .clone()
        .map(|ca_cert_pem| crate::daemon::client::DaemonTlsClientConfig {
            ca_cert_pem,
            server_name: None,
        });
    let proxy_state = Arc::new(LocalTrayProxyState {
        token: session_token.clone(),
        cfg: config.clone(),
        tls: tls_opt,
        summary_cache: tokio::sync::RwLock::new(initial_summary),
    });

    // Spawn a dedicated loopback-only Salvo UI server on an ephemeral 127.0.0.1:0 port
    let (port_tx, port_rx) = std::sync::mpsc::channel::<Result<u16>>();
    let proxy_bg = proxy_state.clone();
    std::thread::Builder::new()
        .name("nexus-tray-ui-http".to_string())
        .spawn(move || {
            let rt = match tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .build()
            {
                Ok(r) => r,
                Err(e) => {
                    let _ = port_tx.send(Err(e.into()));
                    return;
                }
            };
            rt.block_on(async move {
                async fn serve_index(
                    st: &LocalTrayProxyState,
                    res: &mut Response,
                    set_cookie: bool,
                ) {
                    let summary = st.summary_cache.read().await.clone();
                    let html = build_desktop_shell_index_html(&st.token, &summary);
                    if set_cookie {
                        let cookie = format!(
                            "nx_tray_tok={}; Path=/; HttpOnly; SameSite=Strict",
                            st.token
                        );
                        if let Ok(val) = salvo::http::HeaderValue::from_str(&cookie) {
                            res.headers_mut().insert(SET_COOKIE, val);
                        }
                    }
                    res.render(Text::Html(html));
                }

                #[handler]
                async fn ui_index(req: &mut Request, depot: &mut Depot, res: &mut Response) {
                    let st = depot.get_typed::<Arc<LocalTrayProxyState>>().unwrap().clone();
                    if !tray_request_authorized(req, &st.token) {
                        res.status_code(StatusCode::FORBIDDEN);
                        return;
                    }
                    serve_index(&st, res, true).await;
                }

                #[handler]
                async fn ui_asset(req: &mut Request, depot: &mut Depot, res: &mut Response) {
                    let st = depot.get_typed::<Arc<LocalTrayProxyState>>().unwrap().clone();
                    if !tray_request_authorized(req, &st.token) {
                        res.status_code(StatusCode::FORBIDDEN);
                        return;
                    }
                    let path = req.uri().path();
                    if path == "/" || path == "/index.html" {
                        serve_index(&st, res, false).await;
                        return;
                    }
                    if let Some((mime, bytes)) = lookup_embedded_shell_asset(path) {
                        if let Ok(val) = salvo::http::HeaderValue::from_str(mime) {
                            res.headers_mut().insert(CONTENT_TYPE, val);
                        }
                        let _ = res.write_body(bytes.to_vec());
                        return;
                    }
                    // SPA route fallback for Nexus-Shell client routes (/hardware, /native, /db)
                    if !path.contains('.') {
                        serve_index(&st, res, false).await;
                    } else {
                        res.status_code(StatusCode::NOT_FOUND);
                    }
                }

                #[handler]
                async fn ui_nx_call(req: &mut Request, depot: &mut Depot, res: &mut Response) {
                    let st = depot.get_typed::<Arc<LocalTrayProxyState>>().unwrap().clone();
                    if !tray_request_authorized(req, &st.token) {
                        res.status_code(StatusCode::FORBIDDEN);
                        return;
                    }
                    let raw = req.payload().await.map(|b| b.to_vec()).unwrap_or_default();
                    let body: serde_json::Value =
                        serde_json::from_slice(&raw).unwrap_or_else(|_| serde_json::json!({}));
                    let opcode = body.get("opcode").and_then(|v| v.as_u64()).unwrap_or(0);
                    let payload = body
                        .get("payload")
                        .cloned()
                        .unwrap_or_else(|| serde_json::json!({}));

                    let desktop_model = format!(
                        "{} • {}",
                        std::env::consts::OS,
                        NativeWebViewEngine::current().as_str()
                    );

                    match opcode {
                        1 => {
                            // Ping
                            res.render(Json(serde_json::json!({
                                "status": 0,
                                "data": {
                                    "abi_version": 1,
                                    "platform": std::env::consts::OS,
                                    "engine": NativeWebViewEngine::current().as_str(),
                                    "ok": true
                                }
                            })));
                        }
                        2 => {
                            // GetPlatformCapabilities
                            res.render(Json(serde_json::json!({
                                "status": 0,
                                "data": {
                                    "adapter_id": format!("desktop-{}", std::env::consts::OS),
                                    "lifecycle_state": "Active",
                                    "engine": NativeWebViewEngine::current().as_str()
                                }
                            })));
                        }
                        3 => {
                            // UiPresent
                            let cap = payload
                                .get("capability")
                                .and_then(|v| v.as_str())
                                .unwrap_or("dialog");
                            res.render(Json(serde_json::json!({
                                "status": 0,
                                "data": {
                                    "ok": true,
                                    "capability": cap,
                                    "strategy": "desktop-native",
                                    "note": format!("Desktop host acknowledged ui.present({})", cap)
                                }
                            })));
                        }
                        4 => {
                            // InvokeOsCapability (clipboard / notify / haptics)
                            let op = payload.get("op").and_then(|v| v.as_str()).unwrap_or("");
                            let inner = payload
                                .get("payload")
                                .cloned()
                                .unwrap_or_else(|| serde_json::json!({}));
                            match op {
                                "os.clipboard.write" => {
                                    let text = inner
                                        .get("text")
                                        .and_then(|v| v.as_str())
                                        .unwrap_or("")
                                        .to_string();
                                    let ok = desktop_clipboard_write(&text);
                                    res.render(Json(serde_json::json!({
                                        "status": if ok { 0 } else { 1 },
                                        "data": { "ok": ok, "op": op }
                                    })));
                                }
                                "os.clipboard.read" => {
                                    let text = desktop_clipboard_read().unwrap_or_default();
                                    res.render(Json(serde_json::json!({
                                        "status": 0,
                                        "data": { "ok": true, "op": op, "text": text }
                                    })));
                                }
                                "os.notify" => {
                                    let title = inner
                                        .get("title")
                                        .and_then(|v| v.as_str())
                                        .unwrap_or("Aerea-Nexus");
                                    let msg = inner
                                        .get("body")
                                        .and_then(|v| v.as_str())
                                        .unwrap_or("Notification from Nexus-IO");
                                    let ok = desktop_os_notify(title, msg);
                                    res.render(Json(serde_json::json!({
                                        "status": if ok { 0 } else { 1 },
                                        "data": { "ok": ok, "op": op }
                                    })));
                                }
                                _ => {
                                    res.render(Json(serde_json::json!({
                                        "status": 0,
                                        "data": { "ok": true, "op": op, "note": "Desktop host acknowledged" }
                                    })));
                                }
                            }
                        }
                        6 => {
                            // ListPeripherals -> daemon /api/v1/devices
                            match crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                                "GET",
                                &st.cfg.api_url,
                                "/api/v1/devices",
                                None,
                                st.cfg.operator_sig_alg,
                                &st.cfg.operator_key_id,
                                &st.cfg.operator_privkey,
                                st.tls.as_ref(),
                            )
                            .await
                            {
                                Ok((_, json)) => res.render(Json(serde_json::json!({
                                    "status": 0,
                                    "data": { "data": json }
                                }))),
                                Err(e) => res.render(Json(serde_json::json!({
                                    "status": 1,
                                    "data": { "devices": [], "error": e.to_string() }
                                }))),
                            }
                        }
                        7 => {
                            // CheckConsent
                            let cap = payload
                                .get("capability")
                                .and_then(|v| v.as_str())
                                .unwrap_or("unknown");
                            res.render(Json(serde_json::json!({
                                "status": 0,
                                "data": { "capability": cap, "consent": "Granted" }
                            })));
                        }
                        8 => {
                            // DbQuery -> daemon /api/v1/db/query
                            match crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                                "POST",
                                &st.cfg.api_url,
                                "/api/v1/db/query",
                                Some(&payload),
                                st.cfg.operator_sig_alg,
                                &st.cfg.operator_key_id,
                                &st.cfg.operator_privkey,
                                st.tls.as_ref(),
                            )
                            .await
                            {
                                Ok((_, json)) => res.render(Json(serde_json::json!({
                                    "status": 0,
                                    "data": json
                                }))),
                                Err(e) => res.render(Json(serde_json::json!({
                                    "status": 1,
                                    "data": { "ok": false, "error": e.to_string() }
                                }))),
                            }
                        }
                        19 => {
                            // GetMeshStatus -> exact same JSON contract as Android Opcode 19!
                            let h = crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                                "GET",
                                &st.cfg.api_url,
                                "/api/v1/health",
                                None,
                                st.cfg.operator_sig_alg,
                                &st.cfg.operator_key_id,
                                &st.cfg.operator_privkey,
                                st.tls.as_ref(),
                            )
                            .await;
                            let ov = crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                                "GET",
                                &st.cfg.api_url,
                                "/api/v1/mesh/overlay",
                                None,
                                st.cfg.operator_sig_alg,
                                &st.cfg.operator_key_id,
                                &st.cfg.operator_privkey,
                                st.tls.as_ref(),
                            )
                            .await;
                            match (h, ov) {
                                (Ok((200, health)), Ok((200, overlay))) => {
                                    let node_id = health
                                        .get("node_id")
                                        .and_then(|v| v.as_str())
                                        .or_else(|| overlay.get("node_id").and_then(|v| v.as_str()))
                                        .unwrap_or("nexus-desktop");
                                    let raft_role = health
                                        .get("raft_state")
                                        .and_then(|v| v.as_str())
                                        .unwrap_or("follower")
                                        .to_lowercase();
                                    let raft_term = health.get("raft_term").and_then(|v| v.as_u64());
                                    let wal_lsn = health
                                        .get("nexus_db_wal_lsn")
                                        .and_then(|v| v.as_u64())
                                        .or_else(|| health.get("last_applied").and_then(|v| v.as_u64()))
                                        .unwrap_or(0);
                                    let mesh_ip = overlay
                                        .pointer("/local/mesh_ipv4")
                                        .and_then(|v| v.as_str())
                                        .or_else(|| {
                                            overlay
                                                .pointer("/live_dataplane/interface_state/overlay_ipv4")
                                                .and_then(|v| v.as_str())
                                        })
                                        .unwrap_or("");
                                    let listen_port = overlay
                                        .pointer("/live_dataplane/interface_state/udp_listen_port")
                                        .and_then(|v| v.as_u64())
                                        .unwrap_or(51820);

                                    // Merge pq_posture / psk_epoch from peer_links onto live_dataplane.peers
                                    let mut pq_by_id = std::collections::HashMap::<String, (bool, u64)>::new();
                                    if let Some(links) = overlay.get("peer_links").and_then(|v| v.as_array()) {
                                        for pl in links {
                                            if let Some(pid) = pl.get("node_id").and_then(|v| v.as_str()) {
                                                let pq = pl
                                                    .pointer("/pq_posture/mode")
                                                    .and_then(|v| v.as_str())
                                                    == Some("hybrid_pq_psk");
                                                let ep = pl
                                                    .get("psk_epoch")
                                                    .and_then(|v| v.as_u64())
                                                    .unwrap_or(0);
                                                pq_by_id.insert(pid.to_string(), (pq, ep));
                                            }
                                        }
                                    }
                                    let mut peers = overlay
                                        .pointer("/live_dataplane/peers")
                                        .and_then(|v| v.as_array())
                                        .cloned()
                                        .unwrap_or_default();
                                    for p in &mut peers {
                                        if let Some(obj) = p.as_object_mut() {
                                            if let Some(pid) = obj.get("node_id").and_then(|v| v.as_str()).map(|s| s.to_string()) {
                                                if let Some((pq, ep)) = pq_by_id.get(&pid) {
                                                    if *pq {
                                                        obj.insert("pq_handshake_confirmed".to_string(), serde_json::json!(true));
                                                    }
                                                    if obj.get("psk_epoch").and_then(|v| v.as_u64()).unwrap_or(0) == 0 {
                                                        obj.insert("psk_epoch".to_string(), serde_json::json!(ep));
                                                    }
                                                }
                                            }
                                        }
                                    }

                                    let ssh_addr = health
                                        .get("ssh_listen_addr")
                                        .and_then(|v| v.as_str())
                                        .unwrap_or("");
                                    let summary_str = if ssh_addr.is_empty() {
                                        format!("Mesh {} • API {}", mesh_ip, st.cfg.api_url)
                                    } else {
                                        format!("Mesh {} • SSH {}", mesh_ip, ssh_addr)
                                    };
                                    let summary_json = serde_json::json!({
                                        "is_desktop": true,
                                        "active": true,
                                        "summary": summary_str,
                                        "device_model": desktop_model,
                                        "android_sdk": 0,
                                        "has_mesh_profile": true,
                                        "app_version": env!("CARGO_PKG_VERSION"),
                                        "app_version_code": ""
                                    })
                                    .to_string();
                                    *st.summary_cache.write().await = summary_json.clone();

                                    res.render(Json(serde_json::json!({
                                        "status": 0,
                                        "__summary_json": summary_json,
                                        "data": {
                                            "node_id": node_id,
                                            "running": true,
                                            "raft_role": raft_role,
                                            "raft_term": raft_term,
                                            "nexus_db_wal_lsn": wal_lsn,
                                            "live_dataplane": {
                                                "interface_state": {
                                                    "overlay_ipv4": mesh_ip,
                                                    "udp_listen_port": listen_port
                                                },
                                                "peers": peers
                                            }
                                        }
                                    })));
                                }
                                (Err(e), _) | (_, Err(e)) => {
                                    let summary_json = serde_json::json!({
                                        "is_desktop": true,
                                        "active": false,
                                        "summary": format!("Daemon offline ({})", e),
                                        "device_model": desktop_model,
                                        "android_sdk": 0,
                                        "has_mesh_profile": true,
                                        "app_version": env!("CARGO_PKG_VERSION"),
                                        "app_version_code": ""
                                    })
                                    .to_string();
                                    *st.summary_cache.write().await = summary_json.clone();
                                    res.render(Json(serde_json::json!({
                                        "status": 1,
                                        "__summary_json": summary_json,
                                        "data": {
                                            "running": false,
                                            "live_dataplane": { "peers": [] },
                                            "error": e.to_string()
                                        }
                                    })));
                                }
                                (Ok((c1, _)), Ok((c2, _))) => {
                                    res.render(Json(serde_json::json!({
                                        "status": 1,
                                        "data": {
                                            "running": false,
                                            "error": format!("Daemon returned HTTP {} / {}", c1, c2)
                                        }
                                    })));
                                }
                            }
                        }
                        20 => {
                            // HostUpdate -> daemon /api/v1/node/self-update
                            let action = payload
                                .get("action")
                                .and_then(|v| v.as_str())
                                .unwrap_or("check");
                            let channel = payload
                                .get("channel")
                                .and_then(|v| v.as_str())
                                .unwrap_or("beta");
                            let req_body = serde_json::json!({
                                "channel": channel,
                                "check_only": action != "install",
                                "restart_after": action == "install"
                            });
                            match crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                                "POST",
                                &st.cfg.api_url,
                                "/api/v1/node/self-update",
                                Some(&req_body),
                                st.cfg.operator_sig_alg,
                                &st.cfg.operator_key_id,
                                &st.cfg.operator_privkey,
                                st.tls.as_ref(),
                            )
                            .await
                            {
                                Ok((_, json)) => {
                                    let rep = json.get("report").cloned().unwrap_or(json.clone());
                                    res.render(Json(serde_json::json!({
                                        "status": if json.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) { 0 } else { 1 },
                                        "data": rep
                                    })));
                                }
                                Err(e) => res.render(Json(serde_json::json!({
                                    "status": 1,
                                    "data": { "ok": false, "error": e.to_string() }
                                }))),
                            }
                        }
                        _ => {
                            res.render(Json(serde_json::json!({
                                "status": 1,
                                "data": { "ok": false, "error": format!("Unsupported desktop opcode {}", opcode) }
                            })));
                        }
                    }
                }

                #[handler]
                async fn ui_host_action(req: &mut Request, depot: &mut Depot, res: &mut Response) {
                    let st = depot.get_typed::<Arc<LocalTrayProxyState>>().unwrap().clone();
                    if !tray_request_authorized(req, &st.token) {
                        res.status_code(StatusCode::FORBIDDEN);
                        return;
                    }
                    let raw = req.payload().await.map(|b| b.to_vec()).unwrap_or_default();
                    let body: serde_json::Value =
                        serde_json::from_slice(&raw).unwrap_or_else(|_| serde_json::json!({}));
                    let action = body.get("action").and_then(|v| v.as_str()).unwrap_or("");
                    match action {
                        "open_web_shell" => {
                            desktop_open_url("https://nexus.aerea.co");
                            res.render(Json(serde_json::json!({ "ok": true })));
                        }
                        "restart" => {
                            let r = crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                                "POST",
                                &st.cfg.api_url,
                                "/api/v1/node/restart",
                                Some(&serde_json::json!({})),
                                st.cfg.operator_sig_alg,
                                &st.cfg.operator_key_id,
                                &st.cfg.operator_privkey,
                                st.tls.as_ref(),
                            )
                            .await;
                            match r {
                                Ok((_, j)) => res.render(Json(j)),
                                Err(e) => res.render(Json(serde_json::json!({
                                    "ok": false,
                                    "error": e.to_string()
                                }))),
                            }
                        }
                        _ => res.render(Json(serde_json::json!({ "ok": true }))),
                    }
                }

                let std_listener = match std::net::TcpListener::bind("127.0.0.1:0") {
                    Ok(l) => l,
                    Err(e) => {
                        let _ = port_tx.send(Err(e.into()));
                        return;
                    }
                };
                let bound_port = std_listener.local_addr().map(|a| a.port()).unwrap_or(0);
                drop(std_listener);

                struct TrayStateInjector(Arc<LocalTrayProxyState>);
                #[salvo::async_trait]
                impl Handler for TrayStateInjector {
                    async fn handle(
                        &self,
                        req: &mut Request,
                        depot: &mut Depot,
                        res: &mut Response,
                        ctrl: &mut FlowCtrl,
                    ) {
                        depot.insert_typed(self.0.clone());
                        ctrl.call_next(req, depot, res).await;
                    }
                }

                let router = Router::new()
                    .hoop(TrayStateInjector(proxy_bg))
                    .push(Router::with_path("/").get(ui_index))
                    .push(Router::with_path("/__nx/call").post(ui_nx_call))
                    .push(Router::with_path("/__nx/host").post(ui_host_action))
                    .push(Router::with_path("{**rest}").get(ui_asset));

                let acceptor = salvo::conn::TcpListener::new(format!("127.0.0.1:{}", bound_port))
                    .bind()
                    .await;
                let _ = port_tx.send(Ok(bound_port));
                Server::new(acceptor).serve(router).await;
            });
        })?;

    let ui_port = port_rx
        .recv()
        .map_err(|_| anyhow::anyhow!("Local tray UI server thread exited before bind"))??;
    let ui_url = format!("http://127.0.0.1:{}/?token={}", ui_port, session_token);

    let event_loop = EventLoopBuilder::<TrayUserEvent>::with_user_event().build();
    let proxy_tray = event_loop.create_proxy();
    TrayIconEvent::set_event_handler(Some(move |ev| {
        let _ = proxy_tray.send_event(TrayUserEvent::Tray(ev));
    }));
    let proxy_menu = event_loop.create_proxy();
    MenuEvent::set_event_handler(Some(Arc::new(move |ev| {
        let _ = proxy_menu.send_event(TrayUserEvent::Menu(ev));
    })));

    let item_open = MenuItem::new("Open Aerea-Nexus", true, None);
    let item_update = MenuItem::new("Check for Updates", true, None);
    let item_restart = MenuItem::new("Restart Local Node", true, None);
    let item_quit = MenuItem::new("Quit Tray (Keep Service Running)", true, None);
    let open_id = item_open.id().clone();
    let update_id = item_update.id().clone();
    let restart_id = item_restart.id().clone();
    let quit_id = item_quit.id().clone();

    let tray_menu = Menu::new();
    let _ = tray_menu.append_items(&[
        &item_open,
        &PredefinedMenuItem::separator(),
        &item_update,
        &item_restart,
        &PredefinedMenuItem::separator(),
        &item_quit,
    ]);

    let window = WindowBuilder::new()
        .with_title("Aerea-Nexus")
        .with_inner_size(LogicalSize::new(1024.0, 720.0))
        .with_visible(!config.start_hidden)
        .build(&event_loop)
        .map_err(|e| anyhow::anyhow!("Failed creating Nexus tray WebView window: {}", e))?;

    let _webview = WebViewBuilder::new()
        .with_url(&ui_url)
        .with_devtools(cfg!(debug_assertions))
        .build(&window)
        .map_err(|e| {
            anyhow::anyhow!(
                "Failed creating native {} webview: {}",
                NativeWebViewEngine::current().as_str(),
                e
            )
        })?;

    let icon = build_nexus_tray_icon()?;
    let mut tray_icon_slot: Option<tray_icon::TrayIcon> = None;
    let mut tray_menu_opt = Some(tray_menu);
    let mut icon_opt = Some(icon);
    let action_cfg = proxy_state.clone();

    println!(
        "Aerea-Nexus Desktop App active ({}) -> daemon {} (close window hides to system tray)",
        NativeWebViewEngine::current().as_str(),
        config.api_url
    );

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::NewEvents(StartCause::Init) => {
                if tray_icon_slot.is_none() {
                    if let (Some(menu), Some(ic)) = (tray_menu_opt.take(), icon_opt.take()) {
                        if let Ok(ti) = TrayIconBuilder::new()
                            .with_menu(Box::new(menu))
                            .with_tooltip("Aerea-Nexus")
                            .with_icon(ic)
                            .build()
                        {
                            tray_icon_slot = Some(ti);
                        }
                    }
                }
            }
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                // Close-to-tray: hide window instead of terminating the tray app
                window.set_visible(false);
            }
            Event::UserEvent(TrayUserEvent::Tray(TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }))
            | Event::UserEvent(TrayUserEvent::Tray(TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            })) => {
                window.set_visible(true);
                window.set_focus();
            }
            Event::UserEvent(TrayUserEvent::Menu(ev)) => {
                if ev.id == open_id {
                    window.set_visible(true);
                    window.set_focus();
                } else if ev.id == update_id {
                    let st = action_cfg.clone();
                    std::thread::spawn(move || {
                        if let Ok(rt) = tokio::runtime::Builder::new_current_thread().enable_all().build() {
                            let _ = rt.block_on(crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                                "POST",
                                &st.cfg.api_url,
                                "/api/v1/node/self-update",
                                Some(&serde_json::json!({ "restart_after": true })),
                                st.cfg.operator_sig_alg,
                                &st.cfg.operator_key_id,
                                &st.cfg.operator_privkey,
                                st.tls.as_ref(),
                            ));
                        }
                    });
                } else if ev.id == restart_id {
                    let st = action_cfg.clone();
                    std::thread::spawn(move || {
                        if let Ok(rt) = tokio::runtime::Builder::new_current_thread().enable_all().build() {
                            let _ = rt.block_on(crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                                "POST",
                                &st.cfg.api_url,
                                "/api/v1/node/restart",
                                Some(&serde_json::json!({})),
                                st.cfg.operator_sig_alg,
                                &st.cfg.operator_key_id,
                                &st.cfg.operator_privkey,
                                st.tls.as_ref(),
                            ));
                        }
                    });
                } else if ev.id == quit_id {
                    tray_icon_slot.take();
                    *control_flow = ControlFlow::Exit;
                }
            }
            _ => {}
        }
    });
}

#[cfg(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios"))))]
fn desktop_open_url(url: &str) {
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("cmd")
            .args(["/C", "start", "", url])
            .spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("open").arg(url).spawn();
    }
    #[cfg(target_os = "linux")]
    {
        let _ = std::process::Command::new("xdg-open").arg(url).spawn();
    }
}

#[cfg(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios"))))]
fn desktop_clipboard_write(text: &str) -> bool {
    use std::io::Write;
    #[cfg(target_os = "windows")]
    {
        if let Ok(mut child) = std::process::Command::new("clip")
            .stdin(std::process::Stdio::piped())
            .spawn()
        {
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(text.as_bytes());
            }
            return child.wait().map(|s| s.success()).unwrap_or(false);
        }
        false
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(mut child) = std::process::Command::new("pbcopy")
            .stdin(std::process::Stdio::piped())
            .spawn()
        {
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(text.as_bytes());
            }
            return child.wait().map(|s| s.success()).unwrap_or(false);
        }
        false
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let _ = text;
        false
    }
}

#[cfg(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios"))))]
fn desktop_clipboard_read() -> Option<String> {
    #[cfg(target_os = "windows")]
    {
        let out = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-Command", "Get-Clipboard"])
            .output()
            .ok()?;
        Some(String::from_utf8_lossy(&out.stdout).trim_end().to_string())
    }
    #[cfg(target_os = "macos")]
    {
        let out = std::process::Command::new("pbpaste").output().ok()?;
        Some(String::from_utf8_lossy(&out.stdout).to_string())
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        None
    }
}

#[cfg(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios"))))]
fn desktop_os_notify(title: &str, body: &str) -> bool {
    #[cfg(target_os = "windows")]
    {
        let safe_t = title.replace('\'', "''");
        let safe_b = body.replace('\'', "''");
        let ps = format!(
            "Add-Type -AssemblyName System.Windows.Forms; $n = New-Object System.Windows.Forms.NotifyIcon; $n.Icon = [System.Drawing.SystemIcons]::Information; $n.Visible = $true; $n.ShowBalloonTip(4000, '{}', '{}', [System.Windows.Forms.ToolTipIcon]::Info); Start-Sleep -Milliseconds 1500; $n.Dispose()",
            safe_t, safe_b
        );
        std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
            .spawn()
            .is_ok()
    }
    #[cfg(target_os = "macos")]
    {
        let script = format!(
            "display notification {:?} with title {:?}",
            body, title
        );
        std::process::Command::new("osascript")
            .args(["-e", &script])
            .spawn()
            .is_ok()
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let _ = (title, body);
        false
    }
}

/// Headless build stub when `--features gui-tray` is not enabled.
#[cfg(not(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios")))))]
pub fn launch_system_tray_app(_config: DesktopTrayConfig) -> Result<()> {
    anyhow::bail!(
        "Desktop System Tray GUI is not compiled into this profile. Rebuild with `--features gui-all` on Windows, macOS, or Linux desktop."
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_device_native_webview_engine() {
        let desc = NativeGuiDescriptor::current();
        assert_eq!(desc.target_os, std::env::consts::OS);
        #[cfg(target_os = "windows")]
        assert_eq!(desc.engine, NativeWebViewEngine::WebView2);
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        assert_eq!(desc.engine, NativeWebViewEngine::WKWebView);
        #[cfg(target_os = "linux")]
        assert_eq!(desc.engine, NativeWebViewEngine::WebKitGtk);
        #[cfg(target_os = "android")]
        assert_eq!(desc.engine, NativeWebViewEngine::AndroidWebView);
    }

    #[test]
    fn default_window_config_targets_local_gateway() {
        let cfg = NativeWindowConfig::default();
        assert_eq!(cfg.title, "Nexus-IO");
        assert_eq!(cfg.url, "http://127.0.0.1:8080");
        assert!(cfg.width >= 800.0 && cfg.height >= 600.0);
    }
}
