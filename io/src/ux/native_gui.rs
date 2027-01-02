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

/// Configuration for the optional desktop System Tray + Native WebView Host App (`nexus tray`).
#[derive(Debug, Clone)]
pub struct DesktopTrayConfig {
    /// Local Nexus-IO installation/profile directory (e.g. `C:\nexus`, `/opt/nexus`, `~/.nexus`).
    pub base_dir: std::path::PathBuf,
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
    let platform_js = serde_json::to_string(std::env::consts::OS).unwrap_or_else(|_| "\"desktop\"".to_string());
    let bridge_script = format!(
        r#"<script>
(function() {{
  const __NX_TOK = {token_js};
  const __NX_ENC = new TextEncoder();
  const __NX_DEC = new TextDecoder();
  let __nxReqSeq = 1;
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
  function __nxEncodeFrame(opcode, payloadBytes, flags) {{
    const buf = new ArrayBuffer(24 + payloadBytes.byteLength);
    const dv = new DataView(buf);
    const u8 = new Uint8Array(buf);
    u8[0] = 0x4E; u8[1] = 0x58; u8[2] = 0x48; u8[3] = 0x42; // "NXHB"
    dv.setUint16(4, 1, true);
    dv.setUint16(6, Number(opcode), true);
    dv.setUint32(8, 0, true);
    dv.setUint32(12, (__nxReqSeq++) >>> 0, true);
    dv.setUint32(16, payloadBytes.byteLength, true);
    dv.setUint32(20, flags >>> 0, true);
    if (payloadBytes.byteLength > 0) u8.set(payloadBytes, 24);
    return buf;
  }}
  window.nexusNative = {{
    platform: {platform_js},
    abiVersion: 1,
    callBinary: async function(opcode, payloadBytes, flags) {{
      const frame = __nxEncodeFrame(opcode, payloadBytes || new Uint8Array(0), flags || 0);
      const res = await fetch('/__nx/nxhb', {{
        method: 'POST',
        credentials: 'same-origin',
        headers: {{ 'Content-Type': 'application/octet-stream', 'X-Nexus-Tray-Token': __NX_TOK }},
        body: frame
      }});
      const sumHdr = res.headers.get('X-Nexus-Summary-B64');
      if (sumHdr) {{
        try {{ __nxSummary = __NX_DEC.decode(Uint8Array.from(atob(sumHdr), c => c.charCodeAt(0))); }} catch (_) {{}}
      }}
      const raw = await res.arrayBuffer();
      const dv = new DataView(raw);
      const status = raw.byteLength >= 24 ? dv.getUint32(8, true) : 1;
      const body = raw.byteLength > 24 ? new Uint8Array(raw, 24) : new Uint8Array(0);
      return {{ status, body }};
    }},
    callJson: async function(opcode, payload) {{
      const bytes = payload === undefined ? new Uint8Array(0) : __NX_ENC.encode(JSON.stringify(payload));
      const {{ status, body }} = await window.nexusNative.callBinary(opcode, bytes, 2);
      const data = body.byteLength > 0 ? JSON.parse(__NX_DEC.decode(body)) : null;
      return {{ status, data }};
    }}
  }};
  window.nexusAndroidHost = {{
    getVpnSummary: function() {{ return __nxSummary; }},
    startVpn: function() {{
      __nxPost('/__nx/host', {{ action: 'start_node' }}).then((r) => {{
        if (r && typeof r.__summary_json === 'string') {{ __nxSummary = r.__summary_json; }}
        window.dispatchEvent(new CustomEvent('nexus-vpn-status', {{ detail: r || {{}} }}));
      }}).catch(() => {{}});
    }},
    stopVpn: function() {{
      __nxPost('/__nx/host', {{ action: 'stop_node' }}).then((r) => {{
        if (r && typeof r.__summary_json === 'string') {{ __nxSummary = r.__summary_json; }}
        window.dispatchEvent(new CustomEvent('nexus-vpn-status', {{ detail: r || {{}} }}));
      }}).catch(() => {{}});
    }},
    importMeshProfile: function() {{
      __nxPost('/__nx/host', {{ action: 'import_profile' }}).then((r) => {{
        if (r && r.cancelled) return;
        if (r && typeof r.__summary_json === 'string') {{ __nxSummary = r.__summary_json; }}
        window.dispatchEvent(new CustomEvent('nexus-profile-imported', {{
          detail: {{ ok: !!(r && r.ok), message: (r && r.message) || 'Profile import finished' }}
        }}));
      }}).catch((e) => {{
        window.dispatchEvent(new CustomEvent('nexus-profile-imported', {{
          detail: {{ ok: false, message: 'Import failed: ' + String(e) }}
        }}));
      }});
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
        host_handle: u64,
        cfg: tokio::sync::RwLock<DesktopTrayConfig>,
        tls: tokio::sync::RwLock<Option<crate::daemon::client::DaemonTlsClientConfig>>,
        summary_cache: tokio::sync::RwLock<String>,
    }

    // Initialize the ONE authoritative Rust NXHB v1 HostSession + NativeDesktopShellProvider
    // (exact same Rust core dispatched by Android JNI and iOS XCFramework!).
    let host_handle = crate::ffi::init_host_session(crate::ffi::HostInitConfig {
        app_id: "io.aerea.nexus.desktop".to_string(),
        org_id: "org-aerea".to_string(),
        db_path: None,
        allowed_db_ns: Some("mobile".to_string()),
        allowed_db_name: Some("app".to_string()),
        granted_capabilities: vec![
            "hw.info".to_string(),
            "hw.audio".to_string(),
            "hw.camera".to_string(),
            "hw.sensor".to_string(),
            "hw.bus".to_string(),
            "os.ui".to_string(),
            "os.clipboard".to_string(),
            "os.notify".to_string(),
            "os.haptics".to_string(),
            "db.read".to_string(),
            "db.write".to_string(),
        ],
        mesh_api_url: Some(config.api_url.clone()),
        mesh_tls_ca_pem: config
            .tls_ca_pem
            .as_ref()
            .and_then(|b| String::from_utf8(b.clone()).ok()),
        mesh_key_id: (!config.operator_key_id.is_empty()).then(|| config.operator_key_id.clone()),
        mesh_privkey_b64: (!config.operator_privkey.is_empty()).then(|| config.operator_privkey.clone()),
    })
    .map_err(|e| anyhow::anyhow!("Failed initializing unified Rust NXHB v1 HostSession: {}", e))?;
    let desktop_adapter = Arc::new(crate::hardware::os_native::NativeDesktopShellProvider::new(true));
    let _ = crate::ffi::register_static_session_adapter(host_handle, desktop_adapter, None);

    let desktop_model = format!(
        "{} • {}",
        std::env::consts::OS,
        NativeWebViewEngine::current().as_str()
    );
    let has_profile_init = config.base_dir.join("cluster.json").is_file()
        || config.base_dir.join("mesh-config.json").is_file();
    let initial_summary = serde_json::json!({
        "is_desktop": true,
        "active": false,
        "summary": if has_profile_init { format!("Connecting to {}...", config.api_url) } else { "No mesh profile imported yet — click Import Profile".to_string() },
        "device_model": desktop_model,
        "android_sdk": 0,
        "has_mesh_profile": has_profile_init,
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
        host_handle,
        cfg: tokio::sync::RwLock::new(config.clone()),
        tls: tokio::sync::RwLock::new(tls_opt),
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

                async fn reload_desktop_config(st: &LocalTrayProxyState) {
                    let base_dir = st.cfg.read().await.base_dir.clone();
                    let op_path = [
                        base_dir.join("op-admin").join("op-admin.json"),
                        base_dir.join("op-admin.json"),
                    ]
                    .into_iter()
                    .find(|p| p.is_file());
                    let op_opt = op_path
                        .and_then(|p| std::fs::read(p).ok())
                        .and_then(|b| serde_json::from_slice::<crate::security::OperatorLocalIdentity>(&b).ok());

                    let ca_path = [
                        base_dir.join("tls").join("ca.crt"),
                        base_dir.join("ca.crt"),
                    ]
                    .into_iter()
                    .find(|p| p.is_file());
                    let tls_pem = ca_path.and_then(|p| std::fs::read(p).ok());

                    let mut api_url = None::<String>;
                    if let Ok(raw) = std::fs::read_to_string(base_dir.join("cluster.json")) {
                        if let Ok(c) = serde_json::from_str::<serde_json::Value>(&raw) {
                            if let Some(nodes) = c.get("nodes").and_then(|v| v.as_object()) {
                                let start_ps1 = std::fs::read_to_string(base_dir.join("start-node.ps1")).ok();
                                let mesh_cfg_node = std::fs::read_to_string(base_dir.join("mesh-config.json"))
                                    .ok()
                                    .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
                                    .and_then(|v| v.get("node_id").and_then(|n| n.as_str()).map(|s| s.to_string()));
                                for (nid, entry) in nodes {
                                    let matched = mesh_cfg_node.as_deref() == Some(nid.as_str())
                                        || start_ps1.as_ref().is_some_and(|s| s.contains(&format!("--id {}", nid)))
                                        || base_dir.join(format!("data-{}", nid)).is_dir();
                                    if matched {
                                        if let Some(addr) = entry.get("api_addr").and_then(|v| v.as_str()) {
                                            let scheme = if tls_pem.is_some() { "https" } else { "http" };
                                            api_url = Some(format!("{}://{}", scheme, addr));
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                    }

                    {
                        let mut cfg_w = st.cfg.write().await;
                        if let Some(u) = api_url {
                            cfg_w.api_url = u;
                        }
                        if let Some(op) = op_opt {
                            cfg_w.operator_key_id = op.key_id;
                            cfg_w.operator_privkey = op.ed25519_privkey;
                            cfg_w.operator_sig_alg = op.sig_alg;
                        }
                        cfg_w.tls_ca_pem = tls_pem.clone();
                    }
                    *st.tls.write().await = tls_pem.map(|ca_cert_pem| {
                        crate::daemon::client::DaemonTlsClientConfig {
                            ca_cert_pem,
                            server_name: None,
                        }
                    });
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
                    if !path.contains('.') {
                        serve_index(&st, res, false).await;
                    } else {
                        res.status_code(StatusCode::NOT_FOUND);
                    }
                }

                /// ZCZS raw binary `NXHB` v1 endpoint (`application/octet-stream`):
                /// Passes raw 24-byte-framed binary requests straight into `ffi::dispatch_host_binary_frame`
                /// with ZERO intermediate JSON wrap/unwrap (identical wire contract to Android & iOS!).
                #[handler]
                async fn ui_nxhb_binary(req: &mut Request, depot: &mut Depot, res: &mut Response) {
                    use base64::Engine as _;
                    let st = depot.get_typed::<Arc<LocalTrayProxyState>>().unwrap().clone();
                    if !tray_request_authorized(req, &st.token) {
                        res.status_code(StatusCode::FORBIDDEN);
                        return;
                    }
                    let req_frame = req.payload().await.map(|b| b.to_vec()).unwrap_or_default();
                    let Ok((hdr, payload_slice)) = crate::ffi::decode_host_frame(&req_frame) else {
                        let err_frame = crate::ffi::encode_host_frame(
                            crate::ffi::HostOpCode::Ping,
                            crate::ffi::HostAbiStatus::InvalidPayload,
                            0,
                            1 << 1,
                            br#"{"error":"Malformed NXHB v1 binary request frame"}"#,
                        );
                        if let Ok(ct) = salvo::http::HeaderValue::from_str("application/octet-stream") {
                            res.headers_mut().insert(CONTENT_TYPE, ct);
                        }
                        let _ = res.write_body(err_frame);
                        return;
                    };

                    let opcode = hdr.opcode;
                    let req_id = hdr.req_id;
                    let cfg = st.cfg.read().await.clone();
                    let tls = st.tls.read().await.clone();
                    let has_creds = !cfg.operator_key_id.is_empty() && !cfg.operator_privkey.is_empty();
                    let has_profile = cfg.base_dir.join("cluster.json").is_file()
                        || cfg.base_dir.join("mesh-config.json").is_file();
                    let desktop_model = format!(
                        "{} • {}",
                        std::env::consts::OS,
                        NativeWebViewEngine::current().as_str()
                    );

                    // Fast ZCZS path: direct binary pass-through into the single authoritative Rust
                    // `ffi::dispatch_host_binary_frame` for all standard NXHB v1 opcodes!
                    let direct_pass_through = match opcode {
                        19 => false,
                        6 | 8 => !has_creds,
                        20 => {
                            let is_install = serde_json::from_slice::<serde_json::Value>(payload_slice)
                                .ok()
                                .and_then(|v| v.get("action").and_then(|a| a.as_str()).map(|s| s == "install"))
                                .unwrap_or(false);
                            !(is_install && has_creds)
                        }
                        _ => true,
                    };

                    let mut summary_b64_hdr: Option<String> = None;
                    let resp_frame: Vec<u8> = if direct_pass_through {
                        let handle = st.host_handle;
                        tokio::task::spawn_blocking(move || {
                            crate::ffi::dispatch_host_binary_frame(handle, &req_frame)
                        })
                        .await
                        .unwrap_or_else(|e| {
                            crate::ffi::encode_host_frame(
                                crate::ffi::HostOpCode::from_u16(opcode).unwrap_or(crate::ffi::HostOpCode::Ping),
                                crate::ffi::HostAbiStatus::InternalError,
                                req_id,
                                1 << 1,
                                serde_json::json!({ "error": e.to_string() }).to_string().as_bytes(),
                            )
                        })
                    } else if opcode == 19 {
                        // Opcode 19 (MeshOverlayStatus): read live background daemon service state
                        // into the exact same NXHB v1 binary response frame!
                        let (body_val, summary_json) = if !has_creds {
                            let s = serde_json::json!({
                                "is_desktop": true,
                                "active": false,
                                "summary": "No mesh profile imported yet — click Import Profile",
                                "device_model": desktop_model,
                                "android_sdk": 0,
                                "has_mesh_profile": has_profile,
                                "app_version": env!("CARGO_PKG_VERSION"),
                                "app_version_code": ""
                            })
                            .to_string();
                            (serde_json::json!({ "running": false, "live_dataplane": { "peers": [] } }), s)
                        } else {
                            let h = crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                                "GET",
                                &cfg.api_url,
                                "/api/v1/health",
                                None,
                                cfg.operator_sig_alg,
                                &cfg.operator_key_id,
                                &cfg.operator_privkey,
                                tls.as_ref(),
                            )
                            .await;
                            let ov = crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                                "GET",
                                &cfg.api_url,
                                "/api/v1/mesh/overlay",
                                None,
                                cfg.operator_sig_alg,
                                &cfg.operator_key_id,
                                &cfg.operator_privkey,
                                tls.as_ref(),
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

                                    let mut pq_by_id = std::collections::HashMap::<String, (bool, u64)>::new();
                                    if let Some(links) = overlay.get("peer_links").and_then(|v| v.as_array()) {
                                        for pl in links {
                                            if let Some(pid) = pl.get("node_id").and_then(|v| v.as_str()) {
                                                let pq = pl
                                                    .pointer("/pq_posture/mode")
                                                    .and_then(|v| v.as_str())
                                                    == Some("hybrid_pq_psk");
                                                let ep = pl.get("psk_epoch").and_then(|v| v.as_u64()).unwrap_or(0);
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
                                    let ssh_addr = health.get("ssh_listen_addr").and_then(|v| v.as_str()).unwrap_or("");
                                    let summary_str = if ssh_addr.is_empty() {
                                        format!("Mesh {} • API {}", mesh_ip, cfg.api_url)
                                    } else {
                                        format!("Mesh {} • SSH {}", mesh_ip, ssh_addr)
                                    };
                                    let s = serde_json::json!({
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
                                    (
                                        serde_json::json!({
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
                                        }),
                                        s,
                                    )
                                }
                                _ => {
                                    let s = serde_json::json!({
                                        "is_desktop": true,
                                        "active": false,
                                        "summary": "Node stopped — click Connect Mesh VPN to start",
                                        "device_model": desktop_model,
                                        "android_sdk": 0,
                                        "has_mesh_profile": has_profile,
                                        "app_version": env!("CARGO_PKG_VERSION"),
                                        "app_version_code": ""
                                    })
                                    .to_string();
                                    (serde_json::json!({ "running": false, "live_dataplane": { "peers": [] } }), s)
                                }
                            }
                        };
                        *st.summary_cache.write().await = summary_json.clone();
                        summary_b64_hdr = Some(base64::engine::general_purpose::STANDARD.encode(summary_json.as_bytes()));
                        let body_bytes = serde_json::to_vec(&body_val).unwrap_or_default();
                        crate::ffi::encode_host_frame(
                            crate::ffi::HostOpCode::MeshOverlayStatus,
                            crate::ffi::HostAbiStatus::Ok,
                            req_id,
                            1 << 1,
                            &body_bytes,
                        )
                    } else if opcode == 6 {
                        if let Ok((200, json)) = crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                            "GET",
                            &cfg.api_url,
                            "/api/v1/devices",
                            None,
                            cfg.operator_sig_alg,
                            &cfg.operator_key_id,
                            &cfg.operator_privkey,
                            tls.as_ref(),
                        )
                        .await
                        {
                            let body_bytes = serde_json::to_vec(&serde_json::json!({ "data": json })).unwrap_or_default();
                            crate::ffi::encode_host_frame(
                                crate::ffi::HostOpCode::ListPeripherals,
                                crate::ffi::HostAbiStatus::Ok,
                                req_id,
                                1 << 1,
                                &body_bytes,
                            )
                        } else {
                            let handle = st.host_handle;
                            tokio::task::spawn_blocking(move || crate::ffi::dispatch_host_binary_frame(handle, &req_frame))
                                .await
                                .unwrap_or_default()
                        }
                    } else if opcode == 8 {
                        let req_val: serde_json::Value = serde_json::from_slice(payload_slice).unwrap_or_else(|_| serde_json::json!({}));
                        if let Ok((200, json)) = crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                            "POST",
                            &cfg.api_url,
                            "/api/v1/db/query",
                            Some(&req_val),
                            cfg.operator_sig_alg,
                            &cfg.operator_key_id,
                            &cfg.operator_privkey,
                            tls.as_ref(),
                        )
                        .await
                        {
                            let body_bytes = serde_json::to_vec(&json).unwrap_or_default();
                            crate::ffi::encode_host_frame(
                                crate::ffi::HostOpCode::AuthorizedDbQuery,
                                crate::ffi::HostAbiStatus::Ok,
                                req_id,
                                1 << 1,
                                &body_bytes,
                            )
                        } else {
                            let handle = st.host_handle;
                            tokio::task::spawn_blocking(move || crate::ffi::dispatch_host_binary_frame(handle, &req_frame))
                                .await
                                .unwrap_or_default()
                        }
                    } else {
                        // Opcode 20 install against live background daemon
                        let req_val: serde_json::Value = serde_json::from_slice(payload_slice).unwrap_or_else(|_| serde_json::json!({}));
                        let channel = req_val.get("channel").and_then(|v| v.as_str()).unwrap_or("beta");
                        let req_body = serde_json::json!({
                            "channel": channel,
                            "check_only": false,
                            "restart_after": true
                        });
                        match crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                            "POST",
                            &cfg.api_url,
                            "/api/v1/node/self-update",
                            Some(&req_body),
                            cfg.operator_sig_alg,
                            &cfg.operator_key_id,
                            &cfg.operator_privkey,
                            tls.as_ref(),
                        )
                        .await
                        {
                            Ok((_, json)) => {
                                let rep = json.get("report").cloned().unwrap_or(json.clone());
                                let ok = json.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
                                let body_bytes = serde_json::to_vec(&rep).unwrap_or_default();
                                crate::ffi::encode_host_frame(
                                    crate::ffi::HostOpCode::HostUpdate,
                                    if ok { crate::ffi::HostAbiStatus::Ok } else { crate::ffi::HostAbiStatus::InternalError },
                                    req_id,
                                    1 << 1,
                                    &body_bytes,
                                )
                            }
                            Err(_) => {
                                let handle = st.host_handle;
                                tokio::task::spawn_blocking(move || crate::ffi::dispatch_host_binary_frame(handle, &req_frame))
                                    .await
                                    .unwrap_or_default()
                            }
                        }
                    };

                    if let Ok(ct) = salvo::http::HeaderValue::from_str("application/octet-stream") {
                        res.headers_mut().insert(CONTENT_TYPE, ct);
                    }
                    if let Some(sb) = summary_b64_hdr {
                        if let Ok(hv) = salvo::http::HeaderValue::from_str(&sb) {
                            res.headers_mut().insert("x-nexus-summary-b64", hv);
                        }
                    }
                    let _ = res.write_body(resp_frame);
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
                    let base_dir = st.cfg.read().await.base_dir.clone();

                    match action {
                        "open_web_shell" => {
                            desktop_open_url("https://nexus.aerea.co");
                            res.render(Json(serde_json::json!({ "ok": true })));
                        }
                        "import_profile" => {
                            // Exact same flow as Android SAF picker: native OS file picker ->
                            // extract .zip mesh profile safely -> preserve same-node state -> hot-reload!
                            let base_clone = base_dir.clone();
                            let outcome = tokio::task::spawn_blocking(move || {
                                let Some(picked) = desktop_pick_profile_file() else {
                                    return serde_json::json!({ "ok": false, "cancelled": true });
                                };
                                match desktop_import_mesh_profile_file(&picked, &base_clone) {
                                    Ok(msg) => serde_json::json!({ "ok": true, "message": msg }),
                                    Err(e) => serde_json::json!({ "ok": false, "message": format!("Import failed: {}", e) }),
                                }
                            })
                            .await
                            .unwrap_or_else(|e| serde_json::json!({ "ok": false, "message": e.to_string() }));

                            if outcome.get("ok").and_then(|v| v.as_bool()) == Some(true) {
                                reload_desktop_config(&st).await;
                            }
                            res.render(Json(outcome));
                        }
                        "start_node" => {
                            let base_clone = base_dir.clone();
                            let r = tokio::task::spawn_blocking(move || desktop_start_local_node(&base_clone))
                                .await
                                .unwrap_or_else(|e| Err(anyhow::anyhow!(e.to_string())));
                            // Wait reactively until the local daemon comes up (or 15s cap for UAC approval)
                            // so the UI transitions directly from OFFLINE -> ONLINE with zero manual Refresh!
                            let cfg = st.cfg.read().await.clone();
                            let tls = st.tls.read().await.clone();
                            if !cfg.operator_key_id.is_empty() && !cfg.operator_privkey.is_empty() {
                                let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(15);
                                while tokio::time::Instant::now() < deadline {
                                    if let Ok((200, _)) = crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                                        "GET",
                                        &cfg.api_url,
                                        "/api/v1/health",
                                        None,
                                        cfg.operator_sig_alg,
                                        &cfg.operator_key_id,
                                        &cfg.operator_privkey,
                                        tls.as_ref(),
                                    )
                                    .await
                                    {
                                        break;
                                    }
                                    tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                                }
                            }
                            match r {
                                Ok(msg) => res.render(Json(serde_json::json!({ "ok": true, "message": msg }))),
                                Err(e) => res.render(Json(serde_json::json!({ "ok": false, "error": e.to_string() }))),
                            }
                        }
                        "stop_node" => {
                            let r = tokio::task::spawn_blocking(desktop_stop_local_node)
                                .await
                                .unwrap_or_else(|e| Err(anyhow::anyhow!(e.to_string())));
                            tokio::time::sleep(std::time::Duration::from_millis(600)).await;
                            match r {
                                Ok(msg) => res.render(Json(serde_json::json!({ "ok": true, "message": msg }))),
                                Err(e) => res.render(Json(serde_json::json!({ "ok": false, "error": e.to_string() }))),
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
                    .push(Router::with_path("/__nx/nxhb").post(ui_nxhb_binary))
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

    // On Windows, detach any dedicated console window spawned when launching Aerea-Nexus from
    // Start Menu / Startup / Explorer so the GUI app NEVER shows a terminal window behind it!
    desktop_detach_own_console();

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
                            rt.block_on(async move {
                                let cfg = st.cfg.read().await.clone();
                                let tls = st.tls.read().await.clone();
                                let _ = crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                                    "POST",
                                    &cfg.api_url,
                                    "/api/v1/node/self-update",
                                    Some(&serde_json::json!({ "restart_after": true })),
                                    cfg.operator_sig_alg,
                                    &cfg.operator_key_id,
                                    &cfg.operator_privkey,
                                    tls.as_ref(),
                                )
                                .await;
                            });
                        }
                    });
                } else if ev.id == restart_id {
                    let st = action_cfg.clone();
                    std::thread::spawn(move || {
                        if let Ok(rt) = tokio::runtime::Builder::new_current_thread().enable_all().build() {
                            rt.block_on(async move {
                                let cfg = st.cfg.read().await.clone();
                                let tls = st.tls.read().await.clone();
                                let _ = crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                                    "POST",
                                    &cfg.api_url,
                                    "/api/v1/node/restart",
                                    Some(&serde_json::json!({})),
                                    cfg.operator_sig_alg,
                                    &cfg.operator_key_id,
                                    &cfg.operator_privkey,
                                    tls.as_ref(),
                                )
                                .await;
                            });
                        }
                    });
                } else if ev.id == quit_id {
                    tray_icon_slot.take();
                    crate::ffi::shutdown_host_session(host_handle);
                    *control_flow = ControlFlow::Exit;
                }
            }
            _ => {}
        }
    });
}

/// Native OS file picker for `.zip` mesh profile bundles (matching Android SAF file picker).
#[cfg(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios"))))]
fn desktop_pick_profile_file() -> Option<std::path::PathBuf> {
    #[cfg(target_os = "windows")]
    {
        let ps = concat!(
            "Add-Type -AssemblyName System.Windows.Forms; ",
            "$d = New-Object System.Windows.Forms.OpenFileDialog; ",
            "$d.Title = 'Import Nexus Mesh Profile (.zip)'; ",
            "$d.Filter = 'Nexus Mesh Profile (*.zip)|*.zip|All Files (*.*)|*.*'; ",
            "if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.FileName }"
        );
        let out = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-STA", "-WindowStyle", "Hidden", "-Command", ps])
            .output()
            .ok()?;
        let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if s.is_empty() { None } else { Some(std::path::PathBuf::from(s)) }
    }
    #[cfg(target_os = "macos")]
    {
        let out = std::process::Command::new("osascript")
            .args(["-e", "POSIX path of (choose file with prompt \"Import Nexus Mesh Profile (.zip)\" of type {\"zip\"})"])
            .output()
            .ok()?;
        let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if s.is_empty() { None } else { Some(std::path::PathBuf::from(s)) }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let out = std::process::Command::new("zenity")
            .args(["--file-selection", "--title=Import Nexus Mesh Profile (.zip)", "--file-filter=*.zip"])
            .output()
            .ok()?;
        let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if s.is_empty() { None } else { Some(std::path::PathBuf::from(s)) }
    }
}

/// Import a `.zip` mesh profile into `base_dir` using the exact same layout & safety rules as Android
/// (`files/nexus-mesh/...`, `nexus-mesh/...`, or flat bundle; Zip-Slip containment; preserves
/// `state.db`, `nexus.db`, `overlay_psks.json`, `cas` on same-node re-imports).
#[cfg(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios"))))]
fn desktop_import_mesh_profile_file(
    zip_path: &std::path::Path,
    base_dir: &std::path::Path,
) -> Result<String> {
    if !zip_path.is_file() {
        anyhow::bail!("Selected file does not exist");
    }
    let stage = base_dir.join(format!(".profile-import-{}", std::process::id()));
    if stage.exists() {
        let _ = std::fs::remove_dir_all(&stage);
    }
    std::fs::create_dir_all(&stage)?;

    let extract_res = (|| -> Result<usize> {
        #[cfg(target_os = "windows")]
        {
            let zp = zip_path.to_string_lossy().replace('\'', "''");
            let sp = stage.to_string_lossy().replace('\'', "''");
            let ps = format!(
                "Add-Type -AssemblyName System.IO.Compression.FileSystem; \
                 $z = [System.IO.Compression.ZipFile]::OpenRead('{zp}'); \
                 try {{ \
                   if ($z.Entries.Count -gt 512) {{ throw 'Archive exceeds 512 entry safety limit' }}; \
                   $tot = 0L; $cnt = 0; \
                   $root = [System.IO.Path]::GetFullPath('{sp}'); \
                   foreach ($e in $z.Entries) {{ \
                     $rel = $e.FullName.Replace('\\','/').TrimStart('/'); \
                     if ($rel.StartsWith('files/nexus-mesh/')) {{ $rel = $rel.Substring(17) }} \
                     elseif ($rel.StartsWith('nexus-mesh/')) {{ $rel = $rel.Substring(11) }} \
                     elseif ($rel -eq 'files/' -or $rel -eq 'files/nexus-mesh/' -or $rel -eq 'nexus-mesh/' -or $rel.StartsWith('files/')) {{ continue }}; \
                     $clean = $rel.TrimEnd('/'); \
                     if (-not $clean -or ($clean.Split('/') -contains '..')) {{ continue }}; \
                     $dest = [System.IO.Path]::GetFullPath((Join-Path $root $clean)); \
                     if (-not $dest.StartsWith($root + [System.IO.Path]::DirectorySeparatorChar)) {{ throw 'Blocked Zip-Slip path escape' }}; \
                     if ($rel.EndsWith('/')) {{ [System.IO.Directory]::CreateDirectory($dest) | Out-Null }} else {{ \
                       $tot += $e.Length; if ($tot -gt 67108864) {{ throw 'Archive exceeds 64 MiB safety limit' }}; \
                       [System.IO.Directory]::CreateDirectory((Split-Path -Parent $dest)) | Out-Null; \
                       [System.IO.Compression.ZipFileExtensions]::ExtractToFile($e, $dest, $true); \
                       $cnt++; \
                     }} \
                   }}; \
                   Write-Output $cnt \
                 }} finally {{ $z.Dispose() }}"
            );
            let out = std::process::Command::new("powershell.exe")
                .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
                .output()?;
            if !out.status.success() {
                anyhow::bail!("{}", String::from_utf8_lossy(&out.stderr).trim());
            }
            let cnt = String::from_utf8_lossy(&out.stdout).trim().parse::<usize>().unwrap_or(0);
            Ok(cnt)
        }
        #[cfg(not(target_os = "windows"))]
        {
            let out = std::process::Command::new("unzip")
                .args(["-o", "-q"])
                .arg(zip_path)
                .arg("-d")
                .arg(&stage)
                .output()?;
            if !out.status.success() {
                anyhow::bail!("{}", String::from_utf8_lossy(&out.stderr).trim());
            }
            Ok(1)
        }
    })();

    let count = match extract_res {
        Ok(c) => c,
        Err(e) => {
            let _ = std::fs::remove_dir_all(&stage);
            return Err(e);
        }
    };

    // Normalize nested `files/nexus-mesh` or `nexus-mesh` on Unix unzip if present
    let src_root = if stage.join("files/nexus-mesh").is_dir() {
        stage.join("files/nexus-mesh")
    } else if stage.join("nexus-mesh").is_dir() {
        stage.join("nexus-mesh")
    } else {
        stage.clone()
    };

    let has_mesh_cfg = src_root.join("mesh-config.json").is_file();
    let has_cluster_cfg = src_root.join("cluster.json").is_file();
    if !has_mesh_cfg && !has_cluster_cfg {
        let _ = std::fs::remove_dir_all(&stage);
        anyhow::bail!("ZIP does not contain mesh-config.json or cluster.json");
    }

    let node_id = std::fs::read_to_string(src_root.join("mesh-config.json"))
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.get("node_id").and_then(|n| n.as_str()).map(|s| s.to_string()))
        .unwrap_or_else(|| "desktop-node".to_string());

    // Copy extracted profile files into base_dir while preserving runtime state (`state.db`, `nexus.db`, `overlay_psks.json`, `cas`)
    fn copy_dir_preserve_runtime(src: &std::path::Path, dst: &std::path::Path) -> Result<()> {
        std::fs::create_dir_all(dst)?;
        for entry in std::fs::read_dir(src)? {
            let entry = entry?;
            let name = entry.file_name();
            let name_str = name.to_string_lossy();
            let s = entry.path();
            let d = dst.join(&name);
            if matches!(name_str.as_ref(), "state.db" | "nexus.db" | "overlay_psks.json" | "cas") && d.exists() {
                continue;
            }
            if s.is_dir() {
                copy_dir_preserve_runtime(&s, &d)?;
            } else {
                std::fs::copy(&s, &d)?;
            }
        }
        Ok(())
    }

    let res = copy_dir_preserve_runtime(&src_root, base_dir);
    let _ = std::fs::remove_dir_all(&stage);
    res?;

    Ok(format!(
        "Imported mesh profile '{}' ({} files, preserved existing Raft/DB state). Click Connect to join!",
        node_id, count
    ))
}

#[cfg(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios"))))]
fn desktop_detach_own_console() {
    #[cfg(target_os = "windows")]
    {
        extern "system" {
            fn GetConsoleProcessList(lpdw_process_list: *mut u32, dw_process_count: u32) -> u32;
            fn FreeConsole() -> i32;
        }
        unsafe {
            let mut pids = [0u32; 4];
            let count = GetConsoleProcessList(pids.as_mut_ptr(), pids.len() as u32);
            // If only this process (or 0..=1) owns the console (Start Menu / Explorer / Startup launch),
            // detach and close the console window immediately while leaving interactive dev shells intact!
            if count <= 1 {
                let _ = FreeConsole();
            }
        }
    }
}

#[cfg(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios"))))]
fn desktop_start_local_node(base_dir: &std::path::Path) -> Result<String> {
    #[cfg(target_os = "windows")]
    {
        let script = base_dir.join("start-node.ps1");
        let safe_script = script.to_string_lossy().replace('\'', "''");
        let ps = format!(
            "$t = Get-ScheduledTask -TaskName 'NexusIO-Node' -ErrorAction SilentlyContinue; \
             if ($t) {{ Start-ScheduledTask -TaskName 'NexusIO-Node'; Write-Output 'Started NexusIO-Node background service' }} \
             elseif (Test-Path '{safe_script}') {{ Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -ArgumentList '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"{safe_script}\"' ; Write-Output 'Started local node in background' }} \
             else {{ throw 'No mesh profile or start-node.ps1 found — click Import Profile first' }}"
        );
        let out = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
            .output()?;
        if !out.status.success() {
            anyhow::bail!("{}", String::from_utf8_lossy(&out.stderr).trim());
        }
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    }
    #[cfg(target_os = "linux")]
    {
        let _ = base_dir;
        let out = std::process::Command::new("systemctl")
            .args(["start", "nexus"])
            .output()?;
        if !out.status.success() {
            anyhow::bail!("{}", String::from_utf8_lossy(&out.stderr).trim());
        }
        Ok("Started nexus systemd service".to_string())
    }
    #[cfg(target_os = "macos")]
    {
        let _ = base_dir;
        let out = std::process::Command::new("launchctl")
            .args(["start", "co.aerea.nexus"])
            .output()?;
        if !out.status.success() {
            anyhow::bail!("{}", String::from_utf8_lossy(&out.stderr).trim());
        }
        Ok("Started co.aerea.nexus launchd service".to_string())
    }
}

#[cfg(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios"))))]
fn desktop_stop_local_node() -> Result<String> {
    #[cfg(target_os = "windows")]
    {
        let self_pid = std::process::id();
        let ps = format!(
            "Stop-ScheduledTask -TaskName 'NexusIO-Node' -ErrorAction SilentlyContinue; \
             $procs = Get-CimInstance Win32_Process -Filter \"Name='nexus.exe'\" -ErrorAction SilentlyContinue | Where-Object {{ $_.ProcessId -ne {self_pid} -and $_.CommandLine -match 'node\\s+start' }}; \
             if ($procs) {{ \
               $ids = ($procs | ForEach-Object {{ $_.ProcessId }}) -join ','; \
               try {{ $procs | ForEach-Object {{ Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop }} }} \
               catch {{ Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList \"-NoProfile -Command Stop-Process -Id $ids -Force -ErrorAction SilentlyContinue\" }} \
             }}; Write-Output 'Stopped local Nexus-IO node'"
        );
        let out = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
            .output()?;
        if !out.status.success() {
            anyhow::bail!("{}", String::from_utf8_lossy(&out.stderr).trim());
        }
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    }
    #[cfg(target_os = "linux")]
    {
        let out = std::process::Command::new("systemctl")
            .args(["stop", "nexus"])
            .output()?;
        if !out.status.success() {
            anyhow::bail!("{}", String::from_utf8_lossy(&out.stderr).trim());
        }
        Ok("Stopped nexus systemd service".to_string())
    }
    #[cfg(target_os = "macos")]
    {
        let out = std::process::Command::new("launchctl")
            .args(["stop", "co.aerea.nexus"])
            .output()?;
        if !out.status.success() {
            anyhow::bail!("{}", String::from_utf8_lossy(&out.stderr).trim());
        }
        Ok("Stopped co.aerea.nexus launchd service".to_string())
    }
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
