//! Native Nexus-IO Mesh Remote Control & Fleet Operations HTTP/WebSocket Handlers.
//!
//! Endpoints:
//! - `GET  /api/v1/cluster/ca`              (`ReadOnly`)     — Inspect OpenRaft-replicated cluster CA certs
//! - `POST /api/v1/cluster/ca`              (`ClusterAdmin`) — Replicate a trusted CA PEM via OpenRaft (hot-reloads TLS!)
//! - `DELETE /api/v1/cluster/ca/{cert_id}`  (`ClusterAdmin`) — Remove a replicated CA cert via OpenRaft
//! - `POST /api/v1/node/self-update`        (`ClusterAdmin`) — Verified CDN self-update (pinned keys) + optional restart
//! - `POST /api/v1/node/restart`            (`ClusterAdmin`) — Graceful drain + supervised self-relaunch
//! - `POST /api/v1/node/exec`               (`ClusterAdmin` + `--allow-remote-exec`) — Bounded `argv` execution
//! - `GET  /api/v1/node/shell`              (`ClusterAdmin` + `--allow-remote-exec` + `ops-remote`) — Binary WS PTY/ConPTY
//! - `GET  /api/v1/node/fs`                 (`ClusterAdmin` + `--allow-remote-exec`) — Zero-copy raw binary file download
//! - `PUT  /api/v1/node/fs`                 (`ClusterAdmin` + `--allow-remote-exec`) — Atomic raw binary file upload
//! - `GET  /api/v1/node/audit`              (`ClusterAdmin`) — Immutable local `NexusDb` remote-control audit trail
//!
//! Every `/api/v1/node/*` endpoint supports transparent `?node=<target_node_id>` (or header
//! `X-Nexus-Target-Node`) mesh routing that forwards the EXACT original signed operator request
//! (method, path+query, body, and `X-Nexus-*` headers untouched) over TLS 1.3 + `nexus0` to the
//! target node, where the target node independently verifies `ClusterAdmin` auth and quorum freshness.

use salvo::http::header::{HeaderName, HeaderValue};
use salvo::prelude::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
#[cfg(all(feature = "ops-remote", not(any(target_os = "android", target_os = "ios"))))]
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

use crate::daemon::client::{daemon_api_raw_bytes_tls, decode_pem_blocks};
use crate::daemon::{
    authenticate_operator, extract_sig_headers, maybe_forward_mutation_to_leader,
    render_auth_error, DaemonState, MAX_API_BODY_BYTES,
};
use crate::mesh::openraft_proto::{NexusRaftCommand, NexusRaftResponse};
use crate::remote::{
    list_remote_audit, record_remote_audit, run_oneshot_exec, temp_path_for_atomic_write,
    RemoteAuditRecord, RemoteExecRequest,
};
use crate::security::{now_ms, OperatorRole};
use crate::update::{run_self_update, SelfUpdateOptions};

pub const HEADER_NEXUS_TARGET_NODE: &str = "x-nexus-target-node";

#[derive(Debug, Clone, Deserialize)]
pub struct UpsertClusterCaRequest {
    #[serde(default)]
    pub cert_id: Option<String>,
    pub pem: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct RemoteSelfUpdateRequest {
    #[serde(default)]
    pub channel: Option<String>,
    #[serde(default)]
    pub base_url: Option<String>,
    #[serde(default)]
    pub check_only: bool,
    #[serde(default)]
    pub force: bool,
    #[serde(default)]
    pub allow_downgrade: bool,
    #[serde(default)]
    pub restart_after: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteRestartResponse {
    pub ok: bool,
    pub node_id: String,
    pub audit_id: String,
    pub restarting: bool,
    pub supervised_mode: String,
}

/// Inspect `?node=<id>` or `X-Nexus-Target-Node`. If it targets a different peer node, forward
/// the EXACT original signed operator request (all `X-Nexus-*` headers + raw body bytes untouched)
/// to that peer's HTTPS/HTTP `api_addr` so the target node independently authenticates it.
///
/// Returns `Ok(true)` if forwarded and rendered, `Ok(false)` if addressed to this local node.
async fn maybe_forward_to_target_node(
    req: &mut Request,
    st: &Arc<DaemonState>,
    res: &mut Response,
) -> bool {
    let target_node = req
        .query::<String>("node")
        .or_else(|| {
            req.headers()
                .get(HEADER_NEXUS_TARGET_NODE)
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string())
        })
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let Some(target_id) = target_node else {
        return false;
    };
    if target_id == st.node_id {
        return false;
    }

    let Some(peer) = st
        .all_known_nodes()
        .into_iter()
        .find(|n| n.node_id == target_id)
    else {
        res.status_code(StatusCode::NOT_FOUND);
        res.render(Json(serde_json::json!({
            "error": format!("Target mesh node '{}' not found in cluster directory", target_id)
        })));
        return true;
    };

    let sig_headers = match extract_sig_headers(req) {
        Ok(h) => h,
        Err(e) => {
            render_auth_error(res, e);
            return true;
        }
    };

    let method = req.method().as_str().to_string();
    let path_and_query = req
        .uri()
        .path_and_query()
        .map(|pq| pq.as_str().to_string())
        .unwrap_or_else(|| req.uri().path().to_string());
    let content_type = req
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let body_bytes = match req.payload_with_max_size(MAX_API_BODY_BYTES).await {
        Ok(b) => b.to_vec(),
        Err(e) => {
            res.status_code(StatusCode::BAD_REQUEST);
            res.render(Json(serde_json::json!({
                "error": format!("Failed reading request body for mesh forwarding: {}", e)
            })));
            return true;
        }
    };

    let target_url = st.peer_api_url(&peer.api_addr);
    let tls_cfg = st.effective_tls_client();
    let extra = vec![(HEADER_NEXUS_TARGET_NODE.to_string(), target_id.clone())];

    match daemon_api_raw_bytes_tls(
        &method,
        &target_url,
        &path_and_query,
        content_type.as_deref(),
        &body_bytes,
        Some(&sig_headers),
        &extra,
        tls_cfg.as_ref(),
    )
    .await
    {
        Ok((status_code, resp_headers, resp_body)) => {
            res.status_code(StatusCode::from_u16(status_code).unwrap_or(StatusCode::BAD_GATEWAY));
            for (k, v) in resp_headers {
                let kl = k.to_ascii_lowercase();
                if kl == "content-type" || kl == "x-nexus-blake3" || kl == "x-nexus-audit-id" {
                    if let (Ok(hn), Ok(hv)) = (
                        HeaderName::from_bytes(k.as_bytes()),
                        HeaderValue::from_str(&v),
                    ) {
                        res.headers_mut().insert(hn, hv);
                    }
                }
            }
            let _ = res.write_body(resp_body);
        }
        Err(e) => {
            res.status_code(StatusCode::BAD_GATEWAY);
            res.render(Json(serde_json::json!({
                "error": format!(
                    "Failed forwarding remote op to target node '{}' ({}): {}",
                    target_id, target_url, e
                )
            })));
        }
    }
    true
}

/// Sync the merged local + OpenRaft-replicated cluster CA bundle to `<data_dir>/cluster_ca_bundle.pem`
/// for operator/CLI visibility and cold-restart continuity.
pub fn persist_merged_ca_bundle(st: &Arc<DaemonState>) {
    if let Some(eff) = st.effective_tls_client() {
        if !eff.ca_cert_pem.is_empty() {
            let path = st.data_dir.join("cluster_ca_bundle.pem");
            let tmp = temp_path_for_atomic_write(&path);
            if std::fs::write(&tmp, &eff.ca_cert_pem).is_ok() {
                let _ = std::fs::rename(&tmp, &path);
            }
        }
    }
}

/// `GET /api/v1/cluster/ca` — Inspect OpenRaft-replicated trusted cluster CA certificates.
#[handler]
pub async fn api_cluster_ca_list(req: &mut Request, depot: &mut Depot, res: &mut Response) {
    let st = depot.get_typed::<Arc<DaemonState>>().unwrap().clone();
    if authenticate_operator(req, &st, OperatorRole::ReadOnly, false, res)
        .await
        .is_none()
    {
        return;
    }
    match st.openraft.state_machine.read_applied_snapshot() {
        Ok(snap) => {
            let certs: Vec<_> = snap.state.cluster_ca_certs.values().cloned().collect();
            let bundle_pem = st
                .effective_tls_client()
                .map(|c| String::from_utf8_lossy(&c.ca_cert_pem).to_string())
                .unwrap_or_default();
            res.render(Json(serde_json::json!({
                "ok": true,
                "node_id": st.node_id,
                "count": certs.len(),
                "certs": certs,
                "bundle_pem": bundle_pem,
            })));
        }
        Err(e) => {
            res.status_code(StatusCode::INTERNAL_SERVER_ERROR);
            res.render(Json(serde_json::json!({ "error": e.to_string() })));
        }
    }
}

/// `POST /api/v1/cluster/ca` — Replicate a validated PEM CA root across all cluster nodes via OpenRaft.
#[handler]
pub async fn api_cluster_ca_upsert(req: &mut Request, depot: &mut Depot, res: &mut Response) {
    let st = depot.get_typed::<Arc<DaemonState>>().unwrap().clone();
    match maybe_forward_mutation_to_leader(req, &st, res).await {
        Ok(Some(())) => return,
        Ok(None) => {}
        Err(e) => {
            render_auth_error(res, e);
            return;
        }
    }
    let Some((principal, body_bytes)) =
        authenticate_operator(req, &st, OperatorRole::ClusterAdmin, true, res).await
    else {
        return;
    };
    let body: UpsertClusterCaRequest = match serde_json::from_slice(&body_bytes) {
        Ok(b) => b,
        Err(e) => {
            res.status_code(StatusCode::BAD_REQUEST);
            res.render(Json(serde_json::json!({ "error": format!("Invalid JSON: {}", e) })));
            return;
        }
    };
    let ders = match decode_pem_blocks(body.pem.as_bytes()) {
        Ok(d) => d,
        Err(e) => {
            res.status_code(StatusCode::BAD_REQUEST);
            res.render(Json(serde_json::json!({
                "error": format!("Invalid CA certificate PEM: {}", e)
            })));
            return;
        }
    };
    // Verify rustls accepts every certificate DER block before committing into OpenRaft!
    let mut probe_store = rustls::RootCertStore::empty();
    let mut hasher = Sha256::new();
    for der in &ders {
        if let Err(e) = probe_store.add(rustls::pki_types::CertificateDer::from(der.clone())) {
            res.status_code(StatusCode::BAD_REQUEST);
            res.render(Json(serde_json::json!({
                "error": format!("Certificate rejected by rustls RootCertStore: {}", e)
            })));
            return;
        }
        hasher.update(der);
    }
    let sha256 = hex::encode(hasher.finalize());
    let cert_id = body
        .cert_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("ca-{}", &sha256[..12]));

    let started = now_ms();
    match st
        .openraft
        .raft
        .client_write(NexusRaftCommand::UpsertClusterCa {
            cert_id: cert_id.clone(),
            pem: body.pem.trim().to_string(),
            sha256: sha256.clone(),
            added_by: principal.key_id.clone(),
            timestamp_ms: started,
        })
        .await
    {
        Ok(wr) => {
            persist_merged_ca_bundle(&st);
            let committed_index = match wr.data {
                NexusRaftResponse::ClusterCaUpdated {
                    committed_index, ..
                } => committed_index,
                _ => wr.log_id.index,
            };
            record_remote_audit(
                &st.nexus_db,
                &RemoteAuditRecord {
                    audit_id: uuid::Uuid::new_v4().to_string(),
                    node_id: st.node_id.clone(),
                    actor_key_id: principal.key_id,
                    transport: "api_http".to_string(),
                    operation: "cluster_ca_upsert".to_string(),
                    summary: format!("Upserted cluster CA '{}' (sha256={})", cert_id, &sha256[..16]),
                    peer_addr: None,
                    started_at_ms: started,
                    finished_at_ms: now_ms(),
                    exit_code: Some(0),
                    ok: true,
                    error: None,
                },
            );
            res.render(Json(serde_json::json!({
                "ok": true,
                "cert_id": cert_id,
                "sha256": sha256,
                "cert_count": ders.len(),
                "committed_index": committed_index,
            })));
        }
        Err(e) => {
            res.status_code(StatusCode::INTERNAL_SERVER_ERROR);
            res.render(Json(serde_json::json!({ "error": e.to_string() })));
        }
    }
}

/// `DELETE /api/v1/cluster/ca/{cert_id}` — Remove a replicated cluster CA certificate via OpenRaft.
#[handler]
pub async fn api_cluster_ca_delete(req: &mut Request, depot: &mut Depot, res: &mut Response) {
    let st = depot.get_typed::<Arc<DaemonState>>().unwrap().clone();
    match maybe_forward_mutation_to_leader(req, &st, res).await {
        Ok(Some(())) => return,
        Ok(None) => {}
        Err(e) => {
            render_auth_error(res, e);
            return;
        }
    }
    let Some((principal, _)) =
        authenticate_operator(req, &st, OperatorRole::ClusterAdmin, true, res).await
    else {
        return;
    };
    let cert_id = req.param::<String>("cert_id").unwrap_or_default();
    if cert_id.trim().is_empty() {
        res.status_code(StatusCode::BAD_REQUEST);
        res.render(Json(serde_json::json!({ "error": "Missing cert_id path parameter" })));
        return;
    }
    let started = now_ms();
    match st
        .openraft
        .raft
        .client_write(NexusRaftCommand::RemoveClusterCa {
            cert_id: cert_id.clone(),
        })
        .await
    {
        Ok(wr) => {
            persist_merged_ca_bundle(&st);
            record_remote_audit(
                &st.nexus_db,
                &RemoteAuditRecord {
                    audit_id: uuid::Uuid::new_v4().to_string(),
                    node_id: st.node_id.clone(),
                    actor_key_id: principal.key_id,
                    transport: "api_http".to_string(),
                    operation: "cluster_ca_delete".to_string(),
                    summary: format!("Removed cluster CA '{}'", cert_id),
                    peer_addr: None,
                    started_at_ms: started,
                    finished_at_ms: now_ms(),
                    exit_code: Some(0),
                    ok: true,
                    error: None,
                },
            );
            res.render(Json(serde_json::json!({
                "ok": true,
                "cert_id": cert_id,
                "committed_index": wr.log_id.index,
            })));
        }
        Err(e) => {
            res.status_code(StatusCode::INTERNAL_SERVER_ERROR);
            res.render(Json(serde_json::json!({ "error": e.to_string() })));
        }
    }
}

/// `POST /api/v1/node/self-update` — Trigger cryptographically verified CDN self-update remotely
/// (always verified against pinned release signing keys) with optional graceful supervised restart.
#[handler]
pub async fn api_node_self_update(req: &mut Request, depot: &mut Depot, res: &mut Response) {
    let st = depot.get_typed::<Arc<DaemonState>>().unwrap().clone();
    if maybe_forward_to_target_node(req, &st, res).await {
        return;
    }
    let Some((principal, body_bytes)) =
        authenticate_operator(req, &st, OperatorRole::ClusterAdmin, true, res).await
    else {
        return;
    };
    let body: RemoteSelfUpdateRequest = if body_bytes.is_empty() {
        RemoteSelfUpdateRequest::default()
    } else {
        match serde_json::from_slice(&body_bytes) {
            Ok(b) => b,
            Err(e) => {
                res.status_code(StatusCode::BAD_REQUEST);
                res.render(Json(serde_json::json!({ "error": format!("Invalid JSON: {}", e) })));
                return;
            }
        }
    };

    let mut opts = SelfUpdateOptions::default();
    if let Some(ch) = body.channel.filter(|s| !s.trim().is_empty()) {
        opts.channel = ch;
    }
    if let Some(url) = body.base_url.filter(|s| !s.trim().is_empty()) {
        opts.base_url = url;
    }
    opts.check_only = body.check_only;
    opts.force = body.force;
    opts.allow_downgrade = body.allow_downgrade;
    opts.exe_path_override = Some(st.startup_exe_path.clone());

    let started = now_ms();
    let audit_id = uuid::Uuid::new_v4().to_string();
    let trust_store = crate::update::trust::ReleaseTrustStore::pinned();
    match run_self_update(&opts, &trust_store).await {
        Ok(report) => {
            let restart_scheduled = body.restart_after && report.action == "updated";
            record_remote_audit(
                &st.nexus_db,
                &RemoteAuditRecord {
                    audit_id: audit_id.clone(),
                    node_id: st.node_id.clone(),
                    actor_key_id: principal.key_id,
                    transport: "api_http".to_string(),
                    operation: "self_update".to_string(),
                    summary: format!(
                        "action={} channel={} version={} restart={}",
                        report.action, report.channel, report.version, restart_scheduled
                    ),
                    peer_addr: None,
                    started_at_ms: started,
                    finished_at_ms: now_ms(),
                    exit_code: Some(0),
                    ok: true,
                    error: None,
                },
            );
            if restart_scheduled {
                st.request_supervised_restart();
            }
            res.render(Json(serde_json::json!({
                "ok": true,
                "node_id": st.node_id,
                "audit_id": audit_id,
                "restart_scheduled": restart_scheduled,
                "report": report,
            })));
        }
        Err(e) => {
            record_remote_audit(
                &st.nexus_db,
                &RemoteAuditRecord {
                    audit_id: audit_id.clone(),
                    node_id: st.node_id.clone(),
                    actor_key_id: principal.key_id,
                    transport: "api_http".to_string(),
                    operation: "self_update".to_string(),
                    summary: format!("self_update failed (channel={})", opts.channel),
                    peer_addr: None,
                    started_at_ms: started,
                    finished_at_ms: now_ms(),
                    exit_code: Some(1),
                    ok: false,
                    error: Some(e.to_string()),
                },
            );
            res.status_code(StatusCode::BAD_GATEWAY);
            res.render(Json(serde_json::json!({
                "ok": false,
                "node_id": st.node_id,
                "audit_id": audit_id,
                "error": e.to_string(),
            })));
        }
    }
}

/// `POST /api/v1/node/restart` — Gracefully drain this node and trigger supervised self-relaunch.
#[handler]
pub async fn api_node_restart(req: &mut Request, depot: &mut Depot, res: &mut Response) {
    let st = depot.get_typed::<Arc<DaemonState>>().unwrap().clone();
    if maybe_forward_to_target_node(req, &st, res).await {
        return;
    }
    let Some((principal, _)) =
        authenticate_operator(req, &st, OperatorRole::ClusterAdmin, true, res).await
    else {
        return;
    };
    let started = now_ms();
    let audit_id = uuid::Uuid::new_v4().to_string();
    let supervised_mode = if std::env::var_os("INVOCATION_ID").is_some() {
        "systemd_exit_restart"
    } else {
        "detached_self_relaunch"
    }
    .to_string();

    record_remote_audit(
        &st.nexus_db,
        &RemoteAuditRecord {
            audit_id: audit_id.clone(),
            node_id: st.node_id.clone(),
            actor_key_id: principal.key_id,
            transport: "api_http".to_string(),
            operation: "restart".to_string(),
            summary: format!("Graceful restart requested ({})", supervised_mode),
            peer_addr: None,
            started_at_ms: started,
            finished_at_ms: now_ms(),
            exit_code: Some(0),
            ok: true,
            error: None,
        },
    );

    st.request_supervised_restart();
    res.render(Json(RemoteRestartResponse {
        ok: true,
        node_id: st.node_id.clone(),
        audit_id,
        restarting: true,
        supervised_mode,
    }));
}

/// `POST /api/v1/node/exec` — Bounded, `ClusterAdmin`-authenticated one-shot remote `argv` execution.
#[handler]
pub async fn api_node_exec(req: &mut Request, depot: &mut Depot, res: &mut Response) {
    let st = depot.get_typed::<Arc<DaemonState>>().unwrap().clone();
    if maybe_forward_to_target_node(req, &st, res).await {
        return;
    }
    let Some((principal, body_bytes)) =
        authenticate_operator(req, &st, OperatorRole::ClusterAdmin, true, res).await
    else {
        return;
    };
    if !st.allow_remote_exec {
        res.status_code(StatusCode::FORBIDDEN);
        res.render(Json(serde_json::json!({
            "error": format!(
                "Remote command execution is disabled on node '{}' (restart node with --allow-remote-exec to enable)",
                st.node_id
            )
        })));
        return;
    }
    let body: RemoteExecRequest = match serde_json::from_slice(&body_bytes) {
        Ok(b) => b,
        Err(e) => {
            res.status_code(StatusCode::BAD_REQUEST);
            res.render(Json(serde_json::json!({ "error": format!("Invalid JSON: {}", e) })));
            return;
        }
    };

    let started = now_ms();
    let audit_id = uuid::Uuid::new_v4().to_string();
    let summary = if body.args.is_empty() {
        body.program.clone()
    } else {
        format!("{} {}", body.program, body.args.join(" "))
    };
    match run_oneshot_exec(&st.node_id, &audit_id, &body).await {
        Ok(resp) => {
            record_remote_audit(
                &st.nexus_db,
                &RemoteAuditRecord {
                    audit_id: audit_id.clone(),
                    node_id: st.node_id.clone(),
                    actor_key_id: principal.key_id,
                    transport: "api_http".to_string(),
                    operation: "exec".to_string(),
                    summary,
                    peer_addr: None,
                    started_at_ms: started,
                    finished_at_ms: now_ms(),
                    exit_code: Some(resp.exit_code),
                    ok: resp.ok,
                    error: if resp.timed_out {
                        Some("timed_out".to_string())
                    } else {
                        None
                    },
                },
            );
            res.render(Json(resp));
        }
        Err(e) => {
            record_remote_audit(
                &st.nexus_db,
                &RemoteAuditRecord {
                    audit_id: audit_id.clone(),
                    node_id: st.node_id.clone(),
                    actor_key_id: principal.key_id,
                    transport: "api_http".to_string(),
                    operation: "exec".to_string(),
                    summary,
                    peer_addr: None,
                    started_at_ms: started,
                    finished_at_ms: now_ms(),
                    exit_code: Some(1),
                    ok: false,
                    error: Some(e.to_string()),
                },
            );
            res.status_code(StatusCode::BAD_REQUEST);
            res.render(Json(serde_json::json!({
                "ok": false,
                "node_id": st.node_id,
                "audit_id": audit_id,
                "error": e.to_string(),
            })));
        }
    }
}

/// `GET /api/v1/node/fs?path=...` — Raw binary streaming file download (`ClusterAdmin` + `--allow-remote-exec`).
#[handler]
pub async fn api_node_fs_get(req: &mut Request, depot: &mut Depot, res: &mut Response) {
    let st = depot.get_typed::<Arc<DaemonState>>().unwrap().clone();
    if maybe_forward_to_target_node(req, &st, res).await {
        return;
    }
    let Some((principal, _)) =
        authenticate_operator(req, &st, OperatorRole::ClusterAdmin, true, res).await
    else {
        return;
    };
    if !st.allow_remote_exec {
        res.status_code(StatusCode::FORBIDDEN);
        res.render(Json(serde_json::json!({
            "error": format!("Remote file transfer is disabled on node '{}' (--allow-remote-exec required)", st.node_id)
        })));
        return;
    }
    let raw_path = req.query::<String>("path").unwrap_or_default();
    if raw_path.trim().is_empty() {
        res.status_code(StatusCode::BAD_REQUEST);
        res.render(Json(serde_json::json!({ "error": "Missing required query param 'path'" })));
        return;
    }
    let path = PathBuf::from(&raw_path);
    let started = now_ms();
    let audit_id = uuid::Uuid::new_v4().to_string();
    match tokio::fs::metadata(&path).await {
        Ok(meta) if meta.len() as usize > MAX_API_BODY_BYTES => {
            res.status_code(StatusCode::PAYLOAD_TOO_LARGE);
            res.render(Json(serde_json::json!({
                "error": format!("File '{}' exceeds {} byte transfer limit", raw_path, MAX_API_BODY_BYTES)
            })));
            return;
        }
        Err(e) => {
            res.status_code(StatusCode::NOT_FOUND);
            res.render(Json(serde_json::json!({ "error": e.to_string() })));
            return;
        }
        Ok(_) => {}
    }
    match tokio::fs::read(&path).await {
        Ok(bytes) => {
            let b3 = blake3::hash(&bytes).to_hex().to_string();
            record_remote_audit(
                &st.nexus_db,
                &RemoteAuditRecord {
                    audit_id: audit_id.clone(),
                    node_id: st.node_id.clone(),
                    actor_key_id: principal.key_id,
                    transport: "api_http".to_string(),
                    operation: "fs_read".to_string(),
                    summary: format!("read {} ({} bytes)", raw_path, bytes.len()),
                    peer_addr: None,
                    started_at_ms: started,
                    finished_at_ms: now_ms(),
                    exit_code: Some(0),
                    ok: true,
                    error: None,
                },
            );
            res.headers_mut().insert(
                HeaderName::from_static("content-type"),
                HeaderValue::from_static("application/octet-stream"),
            );
            if let Ok(hv) = HeaderValue::from_str(&b3) {
                res.headers_mut()
                    .insert(HeaderName::from_static("x-nexus-blake3"), hv);
            }
            if let Ok(hv) = HeaderValue::from_str(&audit_id) {
                res.headers_mut()
                    .insert(HeaderName::from_static("x-nexus-audit-id"), hv);
            }
            let _ = res.write_body(bytes);
        }
        Err(e) => {
            res.status_code(StatusCode::INTERNAL_SERVER_ERROR);
            res.render(Json(serde_json::json!({ "error": e.to_string() })));
        }
    }
}

/// `PUT /api/v1/node/fs?path=...&mkdir=true` — Atomic raw binary file upload (`ClusterAdmin` + `--allow-remote-exec`).
#[handler]
pub async fn api_node_fs_put(req: &mut Request, depot: &mut Depot, res: &mut Response) {
    let st = depot.get_typed::<Arc<DaemonState>>().unwrap().clone();
    if maybe_forward_to_target_node(req, &st, res).await {
        return;
    }
    let Some((principal, body_bytes)) =
        authenticate_operator(req, &st, OperatorRole::ClusterAdmin, true, res).await
    else {
        return;
    };
    if !st.allow_remote_exec {
        res.status_code(StatusCode::FORBIDDEN);
        res.render(Json(serde_json::json!({
            "error": format!("Remote file transfer is disabled on node '{}' (--allow-remote-exec required)", st.node_id)
        })));
        return;
    }
    let raw_path = req.query::<String>("path").unwrap_or_default();
    if raw_path.trim().is_empty() {
        res.status_code(StatusCode::BAD_REQUEST);
        res.render(Json(serde_json::json!({ "error": "Missing required query param 'path'" })));
        return;
    }
    let mkdir = req
        .query::<String>("mkdir")
        .is_some_and(|v| v == "1" || v.eq_ignore_ascii_case("true"));
    let dst = PathBuf::from(&raw_path);
    let started = now_ms();
    let audit_id = uuid::Uuid::new_v4().to_string();

    if mkdir {
        if let Some(parent) = dst.parent() {
            if let Err(e) = tokio::fs::create_dir_all(parent).await {
                res.status_code(StatusCode::INTERNAL_SERVER_ERROR);
                res.render(Json(serde_json::json!({ "error": e.to_string() })));
                return;
            }
        }
    }

    let tmp = temp_path_for_atomic_write(&dst);
    let b3 = blake3::hash(&body_bytes).to_hex().to_string();
    let write_res = async {
        tokio::fs::write(&tmp, &body_bytes).await?;
        #[cfg(windows)]
        if dst.exists() {
            let _ = tokio::fs::remove_file(&dst).await;
        }
        tokio::fs::rename(&tmp, &dst).await
    }
    .await;

    match write_res {
        Ok(()) => {
            record_remote_audit(
                &st.nexus_db,
                &RemoteAuditRecord {
                    audit_id: audit_id.clone(),
                    node_id: st.node_id.clone(),
                    actor_key_id: principal.key_id,
                    transport: "api_http".to_string(),
                    operation: "fs_write".to_string(),
                    summary: format!("write {} ({} bytes, b3={})", raw_path, body_bytes.len(), &b3[..12]),
                    peer_addr: None,
                    started_at_ms: started,
                    finished_at_ms: now_ms(),
                    exit_code: Some(0),
                    ok: true,
                    error: None,
                },
            );
            res.render(Json(serde_json::json!({
                "ok": true,
                "node_id": st.node_id,
                "path": raw_path,
                "size_bytes": body_bytes.len(),
                "blake3": b3,
                "audit_id": audit_id,
            })));
        }
        Err(e) => {
            let _ = tokio::fs::remove_file(&tmp).await;
            record_remote_audit(
                &st.nexus_db,
                &RemoteAuditRecord {
                    audit_id: audit_id.clone(),
                    node_id: st.node_id.clone(),
                    actor_key_id: principal.key_id,
                    transport: "api_http".to_string(),
                    operation: "fs_write".to_string(),
                    summary: format!("write failed {}", raw_path),
                    peer_addr: None,
                    started_at_ms: started,
                    finished_at_ms: now_ms(),
                    exit_code: Some(1),
                    ok: false,
                    error: Some(e.to_string()),
                },
            );
            res.status_code(StatusCode::INTERNAL_SERVER_ERROR);
            res.render(Json(serde_json::json!({ "error": e.to_string() })));
        }
    }
}

/// `GET /api/v1/node/audit?limit=50` — Query immutable remote-control audit log from `NexusDb`.
#[handler]
pub async fn api_node_audit(req: &mut Request, depot: &mut Depot, res: &mut Response) {
    let st = depot.get_typed::<Arc<DaemonState>>().unwrap().clone();
    if maybe_forward_to_target_node(req, &st, res).await {
        return;
    }
    if authenticate_operator(req, &st, OperatorRole::ClusterAdmin, false, res)
        .await
        .is_none()
    {
        return;
    }
    let limit = req.query::<usize>("limit").unwrap_or(50).clamp(1, 500);
    match list_remote_audit(&st.nexus_db, limit) {
        Ok(entries) => {
            res.render(Json(serde_json::json!({
                "ok": true,
                "node_id": st.node_id,
                "count": entries.len(),
                "entries": entries,
            })));
        }
        Err(e) => {
            res.status_code(StatusCode::INTERNAL_SERVER_ERROR);
            res.render(Json(serde_json::json!({ "error": e.to_string() })));
        }
    }
}

/// `GET /api/v1/node/shell` — Authenticated binary-framed (`NXSH` v1) WebSocket interactive PTY/ConPTY.
/// Strictly requires `--allow-remote-exec`, `ClusterAdmin`, live quorum freshness, and `ops-remote`.
#[handler]
pub async fn api_node_shell_ws(req: &mut Request, depot: &mut Depot, res: &mut Response) {
    let st = depot.get_typed::<Arc<DaemonState>>().unwrap().clone();
    let Some((principal, _)) =
        authenticate_operator(req, &st, OperatorRole::ClusterAdmin, true, res).await
    else {
        return;
    };
    if !st.allow_remote_exec {
        res.status_code(StatusCode::FORBIDDEN);
        res.render(Json(serde_json::json!({
            "error": format!(
                "Interactive remote shell is disabled on node '{}' (--allow-remote-exec required)",
                st.node_id
            )
        })));
        return;
    }

    #[cfg(not(all(feature = "ops-remote", not(any(target_os = "android", target_os = "ios")))))]
    {
        let _ = principal;
        res.status_code(StatusCode::NOT_IMPLEMENTED);
        res.render(Json(serde_json::json!({
            "error": "Interactive PTY shell is not compiled into this target profile (requires ops-remote on non-mobile targets)"
        })));
        return;
    }

    #[cfg(all(feature = "ops-remote", not(any(target_os = "android", target_os = "ios"))))]
    {
        use crate::remote::pty::RemotePtySession;
        use crate::remote::{
            NXSH_FRAME_DATA, NXSH_FRAME_ERROR, NXSH_FRAME_EXIT, NXSH_FRAME_RESIZE,
        };
        use futures::{SinkExt, StreamExt};
        use salvo::websocket::{Message, WebSocketUpgrade};

        let cols = req.query::<u16>("cols").unwrap_or(100).max(16);
        let rows = req.query::<u16>("rows").unwrap_or(30).max(4);
        let program = req.query::<String>("program");
        let cwd = req.query::<String>("cwd");
        let actor_key_id = principal.key_id.clone();

        if let Err(e) = WebSocketUpgrade::new()
            .upgrade(req, res, move |ws| async move {
                let started = now_ms();
                let audit_id = uuid::Uuid::new_v4().to_string();
                let (mut ws_tx, mut ws_rx) = ws.split();

                let mut pty = match RemotePtySession::spawn(
                    program.as_deref(),
                    &[],
                    cwd.as_deref(),
                    &BTreeMap::new(),
                    cols,
                    rows,
                ) {
                    Ok(p) => p,
                    Err(err) => {
                        let mut frame = Vec::with_capacity(1 + err.to_string().len());
                        frame.push(NXSH_FRAME_ERROR);
                        frame.extend_from_slice(err.to_string().as_bytes());
                        let _ = ws_tx.send(Message::binary(frame)).await;
                        record_remote_audit(
                            &st.nexus_db,
                            &RemoteAuditRecord {
                                audit_id,
                                node_id: st.node_id.clone(),
                                actor_key_id,
                                transport: "api_ws".to_string(),
                                operation: "shell".to_string(),
                                summary: "WebSocket PTY shell spawn failed".to_string(),
                                peer_addr: None,
                                started_at_ms: started,
                                finished_at_ms: now_ms(),
                                exit_code: None,
                                ok: false,
                                error: Some(err.to_string()),
                            },
                        );
                        return;
                    }
                };

                let mut exit_code: Option<i32> = None;
                loop {
                    tokio::select! {
                        maybe_chunk = pty.output_rx.recv() => {
                            match maybe_chunk {
                                Some(chunk) => {
                                    let mut frame = Vec::with_capacity(1 + chunk.len());
                                    frame.push(NXSH_FRAME_DATA);
                                    frame.extend_from_slice(&chunk);
                                    if ws_tx.send(Message::binary(frame)).await.is_err() {
                                        break;
                                    }
                                }
                                None => {
                                    let _ = pty.exit_rx.changed().await;
                                    let code = pty.exit_rx.borrow().unwrap_or(0);
                                    exit_code = Some(code);
                                    let mut frame = Vec::with_capacity(5);
                                    frame.push(NXSH_FRAME_EXIT);
                                    frame.extend_from_slice(&code.to_be_bytes());
                                    let _ = ws_tx.send(Message::binary(frame)).await;
                                    let _ = ws_tx.close().await;
                                    break;
                                }
                            }
                        }
                        maybe_msg = ws_rx.next() => {
                            match maybe_msg {
                                Some(Ok(msg)) => {
                                    if msg.is_close() {
                                        break;
                                    }
                                    if msg.is_binary() {
                                        let data = msg.as_bytes();
                                        if data.is_empty() {
                                            continue;
                                        }
                                        match data[0] {
                                            NXSH_FRAME_DATA => {
                                                let _ = pty.write_input(&data[1..]);
                                            }
                                            NXSH_FRAME_RESIZE if data.len() >= 5 => {
                                                let c = u16::from_be_bytes([data[1], data[2]]);
                                                let r = u16::from_be_bytes([data[3], data[4]]);
                                                let _ = pty.resize(c, r);
                                            }
                                            _ => {}
                                        }
                                    } else if let Ok(txt) = msg.as_str() {
                                        let _ = pty.write_input(txt.as_bytes());
                                    }
                                }
                                Some(Err(_)) | None => break,
                            }
                        }
                    }
                }

                pty.kill();
                record_remote_audit(
                    &st.nexus_db,
                    &RemoteAuditRecord {
                        audit_id,
                        node_id: st.node_id.clone(),
                        actor_key_id,
                        transport: "api_ws".to_string(),
                        operation: "shell".to_string(),
                        summary: format!("WebSocket PTY shell session ({}x{})", cols, rows),
                        peer_addr: None,
                        started_at_ms: started,
                        finished_at_ms: now_ms(),
                        exit_code,
                        ok: exit_code.unwrap_or(0) == 0,
                        error: None,
                    },
                );
            })
            .await
        {
            res.status_code(StatusCode::BAD_REQUEST);
            res.render(Json(serde_json::json!({
                "error": format!("WebSocket upgrade failed: {}", e)
            })));
        }
    }
}
