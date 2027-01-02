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

/// Embedded Desktop Mesh Dashboard HTML matching the mobile Nexus-Shell `mesh.html` layout:
/// Hero Status Card + Mesh Cluster Members list with a small `This Device` badge on self,
/// live PQ/Direct/Relayed badges, Allowed IPs, Endpoint, RX/TX, Epoch, plus Refresh,
/// Check for Updates, Restart Node, and Remove Node actions.
#[cfg(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios"))))]
const DESKTOP_MESH_DASHBOARD_HTML: &str = r##"<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Aerea-Nexus Mesh</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0b1020;
      --card: #131a2e;
      --tile: #1a233d;
      --border: rgba(148, 163, 184, 0.16);
      --text: #e2e8f0;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --ok: #22c55e;
      --warn: #f59e0b;
      --err: #ef4444;
      --pq: #818cf8;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 18px;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 14px;
      line-height: 1.4;
    }
    .wrap { max-width: 780px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 16px 18px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.28);
    }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
    .title { display: flex; align-items: center; gap: 8px; font-size: 17px; font-weight: 700; margin: 0; }
    .dot { width: 10px; height: 10px; border-radius: 999px; display: inline-block; background: var(--warn); }
    .dot.ok { background: var(--ok); box-shadow: 0 0 8px rgba(34,197,94,0.55); }
    .dot-sm { width: 8px; height: 8px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .muted { color: var(--muted); font-size: 12px; }
    .badge {
      display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px;
      font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .03em;
      background: rgba(148,163,184,0.16); color: var(--text);
    }
    .badge-ok { background: rgba(34,197,94,0.18); color: #4ade80; }
    .badge-warn { background: rgba(245,158,11,0.18); color: #fbbf24; }
    .badge-pq { background: rgba(129,140,248,0.22); color: #a5b4fc; }
    .badge-self { background: transparent; border: 1px solid rgba(56,189,248,0.65); color: var(--accent); text-transform: none; font-size: 10px; padding: 1px 7px; }
    .badge-info { background: rgba(56,189,248,0.18); color: #7dd3fc; }
    .grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-top: 12px; }
    @media (max-width: 560px) { .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    .stat { background: var(--tile); border-radius: 10px; padding: 10px 12px; }
    .stat .k { color: var(--muted); font-size: 11px; }
    .stat .v { font-weight: 700; font-size: 13px; margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
    button {
      background: var(--tile); color: var(--text); border: 1px solid var(--border);
      border-radius: 9px; padding: 7px 12px; font-size: 12px; font-weight: 600; cursor: pointer;
    }
    button:hover { border-color: var(--accent); color: #fff; }
    button.primary { background: #0284c7; border-color: #38bdf8; color: #fff; }
    button.danger { color: #fca5a5; border-color: rgba(239,68,68,0.35); }
    button.danger:hover { background: rgba(239,68,68,0.16); border-color: var(--err); }
    .members { display: flex; flex-direction: column; gap: 10px; margin-top: 12px; }
    .peer {
      background: var(--tile); border: 1px solid rgba(255,255,255,0.05);
      border-radius: 12px; padding: 12px 14px; display: flex; flex-direction: column; gap: 6px;
    }
    .meta { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 12px; color: #cbd5e1; }
    .submeta { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 11px; color: var(--muted); }
    .banner { margin-top: 10px; padding: 8px 12px; border-radius: 8px; font-size: 12px; background: rgba(56,189,248,0.12); border: 1px solid rgba(56,189,248,0.3); display: none; }
    .banner.err { background: rgba(239,68,68,0.14); border-color: rgba(239,68,68,0.4); color: #fecaca; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="row">
        <div>
          <h1 class="title">
            <span id="heroDot" class="dot"></span>
            <span id="heroName">Connecting to Nexus-IO...</span>
          </h1>
          <div id="heroSub" class="muted mono">Desktop Service • Native WebView</div>
        </div>
        <span id="heroRole" class="badge badge-warn mono">offline</span>
      </div>
      <div id="banner" class="banner"></div>
      <div class="grid">
        <div class="stat"><div class="k">Mesh IP</div><div id="stIp" class="v mono">—</div></div>
        <div class="stat"><div class="k">Raft Term</div><div id="stTerm" class="v mono">—</div></div>
        <div class="stat"><div class="k">Last Applied</div><div id="stApplied" class="v mono">—</div></div>
        <div class="stat"><div class="k">Members</div><div id="stCount" class="v mono">0</div></div>
      </div>
      <div class="actions">
        <button class="primary" onclick="refresh()">Refresh</button>
        <button onclick="copyMeshIp()">Copy Mesh IP</button>
        <button onclick="runSelfUpdate()">Check for Updates</button>
        <button onclick="restartNode()">Restart Node</button>
      </div>
    </div>

    <div class="card">
      <div class="row">
        <strong style="font-size:14px;">Mesh Cluster Members</strong>
        <span id="ifSummary" class="muted mono">TUN idle</span>
      </div>
      <div id="memberList" class="members">
        <div class="muted" style="text-align:center;padding:16px 0;">Loading cluster members...</div>
      </div>
    </div>
  </div>
  <script>
    const TOKEN = new URLSearchParams(location.search).get('token') || '';
    let lastMeshIp = '';
    function showBanner(msg, isErr) {
      const b = document.getElementById('banner');
      if (!msg) { b.style.display = 'none'; return; }
      b.textContent = msg;
      b.className = isErr ? 'banner err' : 'banner';
      b.style.display = 'block';
    }
    async function apiCall(path, method, body) {
      const sep = path.includes('?') ? '&' : '?';
      const res = await fetch(path + sep + 'token=' + encodeURIComponent(TOKEN), {
        method: method || 'GET',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined
      });
      return await res.json();
    }
    function esc(s) {
      return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    }
    async function refresh() {
      try {
        const d = await apiCall('/api/state', 'GET');
        if (!d.ok) { showBanner(d.error || 'Daemon unreachable', true); return; }
        showBanner('', false);
        const h = d.health || {};
        const ov = d.overlay || {};
        const local = ov.local || {};
        const selfId = h.node_id || ov.node_id || 'nexus-node';
        const ipv4 = local.mesh_ipv4 || (ov.live_dataplane?.interface_state?.overlay_ipv4) || '';
        lastMeshIp = ipv4;
        document.getElementById('heroDot').className = 'dot ok';
        document.getElementById('heroName').textContent = selfId;
        const sshStr = h.ssh_listen_addr ? (' • SSH ' + h.ssh_listen_addr) : '';
        document.getElementById('heroSub').textContent = (h.group_id || 'nexus') + ' • TLS ' + (h.tls_enabled ? '1.3' : 'off') + sshStr;
        const roleEl = document.getElementById('heroRole');
        roleEl.textContent = h.raft_state || 'online';
        roleEl.className = 'badge badge-ok mono';
        document.getElementById('stIp').textContent = ipv4 || '—';
        document.getElementById('stTerm').textContent = h.raft_term ?? '—';
        document.getElementById('stApplied').textContent = h.last_applied ?? '—';
        document.getElementById('ifSummary').textContent = ipv4 ? (ipv4 + ':' + (ov.live_dataplane?.interface_state?.udp_listen_port || 51820)) : 'TUN idle';

        const dpPeers = (ov.live_dataplane?.peers || []).map(p => ({ ...p, is_self: false }));
        const linkMap = {};
        for (const pl of (ov.peer_links || [])) { linkMap[pl.node_id] = pl; }

        const selfEntry = {
          node_id: selfId,
          is_self: true,
          state: 'connected',
          path_mode: (h.raft_state || 'online').toLowerCase(),
          pq_handshake_confirmed: (ov.peer_links || []).some(p => p.pq_posture?.mode === 'hybrid_pq_psk'),
          allowed_ips: ipv4 ? [ipv4 + '/32'] : [],
          endpoint: h.api_addr || ipv4 || 'local',
          rx_packets: dpPeers.reduce((a, p) => a + (p.rx_packets || 0), 0),
          rx_bytes: dpPeers.reduce((a, p) => a + (p.rx_bytes || 0), 0),
          tx_packets: dpPeers.reduce((a, p) => a + (p.tx_packets || 0), 0),
          tx_bytes: dpPeers.reduce((a, p) => a + (p.tx_bytes || 0), 0),
          psk_epoch: Math.max(0, ...(ov.peer_links || []).map(p => p.psk_epoch || 0))
        };
        const members = [selfEntry, ...dpPeers.filter(p => p.node_id !== selfId)];
        document.getElementById('stCount').textContent = members.length;

        const listEl = document.getElementById('memberList');
        listEl.innerHTML = members.map(p => {
          const pl = linkMap[p.node_id];
          const pqOk = p.pq_handshake_confirmed || (pl?.pq_posture?.mode === 'hybrid_pq_psk');
          const epoch = p.psk_epoch ?? pl?.psk_epoch ?? 0;
          const isConn = p.is_self || p.state === 'connected';
          const mode = p.path_mode || p.state || 'unknown';
          const modeCls = (isConn && (mode === 'direct' || p.is_self)) ? 'badge-ok' : (mode === 'relayed' ? 'badge-info' : 'badge-warn');
          const selfBadge = p.is_self ? '<span class="badge badge-self mono">This Device</span>' : '';
          const pqBadge = pqOk ? '<span class="badge badge-pq mono">PQ</span>' : '';
          const rmBtn = (!p.is_self && !isConn) ? `<button class="danger" style="padding:2px 7px;font-size:10px;" onclick="removeNode('${esc(p.node_id)}')">Remove</button>` : '';
          return `<div class="peer">
            <div class="row">
              <div style="display:flex;align-items:center;gap:8px;font-weight:600;">
                <span class="dot dot-sm ${isConn ? 'ok' : ''}"></span>
                <span>${esc(p.node_id)}</span>
                ${selfBadge}
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                ${pqBadge}
                <span class="badge ${modeCls} mono">${esc(mode)}</span>
                ${rmBtn}
              </div>
            </div>
            <div class="meta mono">
              <span>Allowed: ${esc((p.allowed_ips || []).join(', ') || '—')}</span>
              <span>Endpoint: ${esc(p.endpoint || p.relay_endpoint || '—')}</span>
            </div>
            <div class="submeta mono">
              <span>RX: ${p.rx_packets ?? 0} pkts (${p.rx_bytes ?? 0} B)</span>
              <span>TX: ${p.tx_packets ?? 0} pkts (${p.tx_bytes ?? 0} B)</span>
              <span>Epoch: ${epoch}</span>
            </div>
          </div>`;
        }).join('');
      } catch (e) {
        showBanner('Failed loading state: ' + e, true);
      }
    }
    async function copyMeshIp() {
      if (!lastMeshIp) return;
      try { await navigator.clipboard.writeText(lastMeshIp); showBanner('Copied Mesh IP: ' + lastMeshIp, false); } catch (_) {}
    }
    async function runSelfUpdate() {
      showBanner('Checking signed CDN release...', false);
      const r = await apiCall('/api/update', 'POST', { restart_after: true });
      showBanner(r.ok ? ('Update result: ' + (r.report?.action || 'ok') + ' (' + (r.report?.version || '') + ')') : ('Update failed: ' + (r.error || 'unknown')), !r.ok);
    }
    async function restartNode() {
      showBanner('Restarting local Nexus-IO node...', false);
      const r = await apiCall('/api/restart', 'POST', {});
      showBanner(r.ok ? 'Restart scheduled cleanly.' : ('Restart failed: ' + (r.error || 'unknown')), !r.ok);
      setTimeout(refresh, 3500);
    }
    async function removeNode(nodeId) {
      if (!confirm('Remove retired node "' + nodeId + '" from the cluster and revoke its key?')) return;
      const r = await apiCall('/api/remove', 'POST', { node_id: nodeId });
      showBanner(r.ok ? ('Removed ' + nodeId + ' from cluster.') : ('Remove failed: ' + (r.error || 'unknown')), !r.ok);
      refresh();
    }
    refresh();
    setInterval(refresh, 10000);
  </script>
</body>
</html>
"##;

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
                    // Outer cyan/sky ring
                    rgba[idx] = 56;
                    rgba[idx + 1] = 189;
                    rgba[idx + 2] = 248;
                    rgba[idx + 3] = 255;
                } else if dist <= 5.2 {
                    // Inner emerald hub core
                    rgba[idx] = 34;
                    rgba[idx + 1] = 197;
                    rgba[idx + 2] = 94;
                    rgba[idx + 3] = 255;
                } else {
                    // Dark navy interior
                    rgba[idx] = 15;
                    rgba[idx + 1] = 23;
                    rgba[idx + 2] = 42;
                    rgba[idx + 3] = 255;
                }
            }
        }
    }
    tray_icon::Icon::from_rgba(rgba, W, H)
        .map_err(|e| anyhow::anyhow!("Failed building Nexus-IO tray icon: {}", e))
}

/// Launch the optional Desktop System Tray + Native WebView Mesh Dashboard (`nexus tray`).
/// Must be invoked on the main OS thread. Uses zero polling (`ControlFlow::Wait`) and keeps the
/// background Nexus-IO daemon/service running independently when the tray or window closes.
#[cfg(all(feature = "gui-tray", not(any(target_os = "android", target_os = "ios"))))]
pub fn launch_system_tray_app(config: DesktopTrayConfig) -> Result<()> {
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
    }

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
                #[handler]
                async fn ui_index(req: &mut Request, depot: &mut Depot, res: &mut Response) {
                    let st = depot.get_typed::<Arc<LocalTrayProxyState>>().unwrap();
                    if req.query::<String>("token").as_deref() != Some(st.token.as_str()) {
                        res.status_code(StatusCode::FORBIDDEN);
                        return;
                    }
                    res.render(Text::Html(DESKTOP_MESH_DASHBOARD_HTML));
                }

                #[handler]
                async fn ui_state(req: &mut Request, depot: &mut Depot, res: &mut Response) {
                    let st = depot.get_typed::<Arc<LocalTrayProxyState>>().unwrap().clone();
                    if req.query::<String>("token").as_deref() != Some(st.token.as_str()) {
                        res.status_code(StatusCode::FORBIDDEN);
                        return;
                    }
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
                            res.render(Json(serde_json::json!({
                                "ok": true,
                                "health": health,
                                "overlay": overlay
                            })));
                        }
                        (Err(e), _) | (_, Err(e)) => {
                            res.render(Json(serde_json::json!({
                                "ok": false,
                                "error": e.to_string()
                            })));
                        }
                        (Ok((c1, j1)), Ok((c2, j2))) => {
                            res.render(Json(serde_json::json!({
                                "ok": false,
                                "error": format!("Daemon returned HTTP {} / {}: {} {}", c1, c2, j1, j2)
                            })));
                        }
                    }
                }

                #[handler]
                async fn ui_post_proxy(req: &mut Request, depot: &mut Depot, res: &mut Response) {
                    let st = depot.get_typed::<Arc<LocalTrayProxyState>>().unwrap().clone();
                    if req.query::<String>("token").as_deref() != Some(st.token.as_str()) {
                        res.status_code(StatusCode::FORBIDDEN);
                        return;
                    }
                    let target_path = match req.uri().path() {
                        "/api/update" => "/api/v1/node/self-update",
                        "/api/restart" => "/api/v1/node/restart",
                        "/api/remove" => "/api/v1/cluster/remove",
                        _ => {
                            res.status_code(StatusCode::NOT_FOUND);
                            return;
                        }
                    };
                    let raw = req.payload().await.map(|b| b.to_vec()).unwrap_or_default();
                    let body: serde_json::Value =
                        serde_json::from_slice(&raw).unwrap_or_else(|_| serde_json::json!({}));
                    match crate::daemon::client::daemon_api_json_signed_with_alg_tls(
                        "POST",
                        &st.cfg.api_url,
                        target_path,
                        Some(&body),
                        st.cfg.operator_sig_alg,
                        &st.cfg.operator_key_id,
                        &st.cfg.operator_privkey,
                        st.tls.as_ref(),
                    )
                    .await
                    {
                        Ok((_, json)) => res.render(Json(json)),
                        Err(e) => res.render(Json(serde_json::json!({
                            "ok": false,
                            "error": e.to_string()
                        }))),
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
                    .push(Router::with_path("/api/state").get(ui_state))
                    .push(Router::with_path("/api/update").post(ui_post_proxy))
                    .push(Router::with_path("/api/restart").post(ui_post_proxy))
                    .push(Router::with_path("/api/remove").post(ui_post_proxy));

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

    let item_open = MenuItem::new("Open Nexus Mesh", true, None);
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
        .with_title("Aerea-Nexus Mesh")
        .with_inner_size(LogicalSize::new(820.0, 680.0))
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
        "Nexus-IO System Tray active ({}) -> daemon {} (close window hides to tray)",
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
                            .with_tooltip("Aerea-Nexus Mesh")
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
