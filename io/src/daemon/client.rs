//! Thin HTTP/1.1 + HTTPS (TLS 1.3 via `tokio-rustls`) JSON client for the Nexus-IO Daemon
//! Management API (`/api/v1/...`) and signed peer-node internal endpoints (`/mesh/v1/...`).
//!
//! Zero orchestration logic lives in the CLI: all node lifecycle, scheduling, consensus,
//! artifact distribution, and execution management happen inside `NexusNodeDaemon`.
//! Uses `tokio::net::TcpStream` + `tokio-rustls` (already transitive deps of `salvo/rustls`,
//! adding 0 crates to `core`).

use anyhow::{anyhow, Context, Result};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use bytes::Bytes;
use std::sync::Arc;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::TcpStream;

use crate::security::{
    build_rustls_provider_for_profile, sign_api_request, sign_api_request_with_alg,
    ApiSignatureHeaders, CryptoProfile, SignatureAlgorithm, HEADER_NEXUS_KEY_ID,
    HEADER_NEXUS_NONCE, HEADER_NEXUS_SIGNATURE, HEADER_NEXUS_SIG_ALG, HEADER_NEXUS_TIMESTAMP,
};

/// Optional TLS client verification config for `https://` daemon URLs.
#[derive(Debug, Clone)]
pub struct DaemonTlsClientConfig {
    /// PEM-encoded CA or pinned server certificate trusted for TLS verification.
    pub ca_cert_pem: Vec<u8>,
    /// Optional SNI server name override (defaults to URL host).
    pub server_name: Option<String>,
}

/// Decode all PEM blocks of `-----BEGIN <LABEL>-----` into raw DER byte vectors.
pub fn decode_pem_blocks(pem: &[u8]) -> Result<Vec<Vec<u8>>> {
    let text = std::str::from_utf8(pem).context("PEM input is not valid UTF-8")?;
    let mut blocks = Vec::new();
    let mut in_block = false;
    let mut b64_acc = String::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("-----BEGIN ") && trimmed.ends_with("-----") {
            in_block = true;
            b64_acc.clear();
        } else if trimmed.starts_with("-----END ") && trimmed.ends_with("-----") {
            if in_block {
                let der = B64
                    .decode(b64_acc.as_bytes())
                    .context("Invalid base64 inside PEM block")?;
                blocks.push(der);
                in_block = false;
                b64_acc.clear();
            }
        } else if in_block {
            b64_acc.push_str(trimmed);
        }
    }
    if blocks.is_empty() {
        anyhow::bail!("No PEM certificate/key blocks found");
    }
    Ok(blocks)
}

/// Send an unauthenticated HTTP/1.1 or HTTPS JSON request (used for `/healthz` or negative auth tests).
pub async fn daemon_api_json(
    method: &str,
    base_url: &str,
    path_and_query: &str,
    body: Option<&serde_json::Value>,
) -> Result<(u16, serde_json::Value)> {
    let body_bytes = match body {
        Some(v) => serde_json::to_vec(v)?,
        None => Vec::new(),
    };
    daemon_api_raw_with_headers(method, base_url, path_and_query, &body_bytes, None).await
}

/// Send an Ed25519-signed HTTP/1.1 or HTTPS JSON request authenticated with a principal's keypair.
pub async fn daemon_api_json_signed(
    method: &str,
    base_url: &str,
    path_and_query: &str,
    body: Option<&serde_json::Value>,
    key_id: &str,
    privkey_b64: &str,
) -> Result<(u16, serde_json::Value)> {
    daemon_api_json_signed_tls(method, base_url, path_and_query, body, key_id, privkey_b64, None)
        .await
}

/// Send an agile-signed (Ed25519, Composite ML-DSA-65+Ed25519, ML-DSA-65/87) JSON request over HTTPS or HTTP.
#[allow(clippy::too_many_arguments)]
pub async fn daemon_api_json_signed_with_alg_tls(
    method: &str,
    base_url: &str,
    path_and_query: &str,
    body: Option<&serde_json::Value>,
    sig_alg: SignatureAlgorithm,
    key_id: &str,
    privkey_b64: &str,
    tls: Option<&DaemonTlsClientConfig>,
) -> Result<(u16, serde_json::Value)> {
    let body_bytes = match body {
        Some(v) => serde_json::to_vec(v)?,
        None => Vec::new(),
    };
    let (canonical_path, canonical_query) = split_path_query(path_and_query);
    let headers = sign_api_request_with_alg(
        sig_alg,
        key_id,
        privkey_b64,
        method,
        canonical_path,
        canonical_query,
        &body_bytes,
    )?;
    daemon_api_raw_with_headers_tls(
        method,
        base_url,
        path_and_query,
        &body_bytes,
        Some(&headers),
        tls,
    )
    .await
}

/// Send an Ed25519-signed request over HTTPS (with explicit pinned CA/cert PEM) or HTTP.
pub async fn daemon_api_json_signed_tls(
    method: &str,
    base_url: &str,
    path_and_query: &str,
    body: Option<&serde_json::Value>,
    key_id: &str,
    privkey_b64: &str,
    tls: Option<&DaemonTlsClientConfig>,
) -> Result<(u16, serde_json::Value)> {
    let body_bytes = match body {
        Some(v) => serde_json::to_vec(v)?,
        None => Vec::new(),
    };
    let (canonical_path, canonical_query) = split_path_query(path_and_query);
    let headers = sign_api_request(
        key_id,
        privkey_b64,
        method,
        canonical_path,
        canonical_query,
        &body_bytes,
    )?;
    daemon_api_raw_with_headers_tls(
        method,
        base_url,
        path_and_query,
        &body_bytes,
        Some(&headers),
        tls,
    )
    .await
}

/// Send an HTTP/1.1 request with exact raw body bytes and optional pre-computed signature headers.
pub async fn daemon_api_raw_with_headers(
    method: &str,
    base_url: &str,
    path_and_query: &str,
    body_bytes: &[u8],
    auth_headers: Option<&ApiSignatureHeaders>,
) -> Result<(u16, serde_json::Value)> {
    daemon_api_raw_with_headers_tls(method, base_url, path_and_query, body_bytes, auth_headers, None)
        .await
}

/// Send a signature-algorithm-agile signed request with raw bytes returning zero-copy `Bytes`.
#[allow(clippy::too_many_arguments)]
pub async fn daemon_api_bytes_signed_with_alg_tls(
    method: &str,
    base_url: &str,
    path_and_query: &str,
    content_type: Option<&str>,
    body_bytes: &[u8],
    extra_headers: &[(String, String)],
    sig_alg: SignatureAlgorithm,
    key_id: &str,
    privkey_b64: &str,
    tls: Option<&DaemonTlsClientConfig>,
) -> Result<(u16, Vec<(String, String)>, Bytes)> {
    let (canonical_path, canonical_query) = split_path_query(path_and_query);
    let headers = sign_api_request_with_alg(
        sig_alg,
        key_id,
        privkey_b64,
        method,
        canonical_path,
        canonical_query,
        body_bytes,
    )?;
    daemon_api_raw_bytes_tls(
        method,
        base_url,
        path_and_query,
        content_type,
        body_bytes,
        Some(&headers),
        extra_headers,
        tls,
    )
    .await
}

/// Send an Ed25519-signed request with raw bytes (binary objects, L7 proxy, WAL replication, Wasm shards)
/// returning a zero-copy `Bytes` slice directly over the received HTTP buffer!
#[allow(clippy::too_many_arguments)]
pub async fn daemon_api_bytes_signed_tls(
    method: &str,
    base_url: &str,
    path_and_query: &str,
    content_type: Option<&str>,
    body_bytes: &[u8],
    extra_headers: &[(String, String)],
    key_id: &str,
    privkey_b64: &str,
    tls: Option<&DaemonTlsClientConfig>,
) -> Result<(u16, Vec<(String, String)>, Bytes)> {
    daemon_api_bytes_signed_with_alg_tls(
        method,
        base_url,
        path_and_query,
        content_type,
        body_bytes,
        extra_headers,
        SignatureAlgorithm::Ed25519,
        key_id,
        privkey_b64,
        tls,
    )
    .await
}

/// Send an HTTP/1.1 or HTTPS (TLS 1.3) request returning `(status_code, response_headers, Bytes)`.
/// Transfers ownership of the read buffer into `Bytes` and slices past `\r\n\r\n` with ZERO body copy!
#[allow(clippy::too_many_arguments)]
pub async fn daemon_api_raw_bytes_tls(
    method: &str,
    base_url: &str,
    path_and_query: &str,
    content_type: Option<&str>,
    body_bytes: &[u8],
    auth_headers: Option<&ApiSignatureHeaders>,
    extra_headers: &[(String, String)],
    tls: Option<&DaemonTlsClientConfig>,
) -> Result<(u16, Vec<(String, String)>, Bytes)> {
    let raw_url = base_url.trim().trim_end_matches('/');
    let (use_tls, rest) = if let Some(r) = raw_url.strip_prefix("https://") {
        (true, r)
    } else if let Some(r) = raw_url.strip_prefix("http://") {
        (false, r)
    } else {
        (tls.is_some(), raw_url)
    };
    // Strip any base path on base_url if present (e.g. http://127.0.0.1:11434/v1)
    let (authority, base_path) = match rest.split_once('/') {
        Some((auth, p)) => (auth, format!("/{}", p.trim_end_matches('/'))),
        None => (rest, String::new()),
    };
    let default_port = if use_tls { 443 } else { 80 };
    let (host, port): (&str, u16) = match authority.rsplit_once(':') {
        Some((h, p)) => (h, p.parse().context("Invalid port in URL")?),
        None => (authority, default_port),
    };
    let effective_path = if base_path.is_empty() {
        if path_and_query.is_empty() {
            "/".to_string()
        } else {
            path_and_query.to_string()
        }
    } else if path_and_query.starts_with('/') {
        format!("{}{}", base_path, path_and_query)
    } else if path_and_query.is_empty() {
        base_path
    } else {
        format!("{}/{}", base_path, path_and_query)
    };

    let mut req = format!(
        "{} {} HTTP/1.1\r\nHost: {}:{}\r\nConnection: close\r\n",
        method, effective_path, host, port
    );
    if let Some(h) = auth_headers {
        req.push_str(&format!(
            "{}: {}\r\n{}: {}\r\n{}: {}\r\n{}: {}\r\n{}: {}\r\n",
            HEADER_NEXUS_KEY_ID,
            h.key_id,
            HEADER_NEXUS_TIMESTAMP,
            h.timestamp_ms,
            HEADER_NEXUS_NONCE,
            h.nonce,
            HEADER_NEXUS_SIGNATURE,
            h.signature,
            HEADER_NEXUS_SIG_ALG,
            h.sig_alg.as_str()
        ));
    }
    for (k, v) in extra_headers {
        let kl = k.to_ascii_lowercase();
        if kl == "host"
            || kl == "connection"
            || kl == "content-length"
            || kl == "transfer-encoding"
        {
            continue;
        }
        req.push_str(&format!("{}: {}\r\n", k, v));
    }
    if let Some(ct) = content_type {
        req.push_str(&format!("Content-Type: {}\r\n", ct));
    }
    if !body_bytes.is_empty() || matches!(method, "POST" | "PUT" | "PATCH") {
        req.push_str(&format!("Content-Length: {}\r\n", body_bytes.len()));
    }
    req.push_str("\r\n");

    let io_timeout = std::time::Duration::from_secs(30);
    let tcp = tokio::time::timeout(io_timeout, TcpStream::connect((host, port)))
        .await
        .map_err(|_| anyhow!("Timed out connecting to HTTP endpoint {}:{}", host, port))?
        .with_context(|| format!("Failed connecting to HTTP endpoint {}:{}", host, port))?;

    if use_tls {
        let tls_cfg = tls.ok_or_else(|| {
            anyhow!(
                "HTTPS URL '{}' requires a DaemonTlsClientConfig with trusted CA/server cert PEM",
                base_url
            )
        })?;
        let mut root_store = rustls::RootCertStore::empty();
        for der in decode_pem_blocks(&tls_cfg.ca_cert_pem)? {
            root_store
                .add(rustls::pki_types::CertificateDer::from(der))
                .context("Failed adding trusted CA certificate to TLS RootCertStore")?;
        }
        let provider = Arc::new(build_rustls_provider_for_profile(
            CryptoProfile::HybridPqStandard,
        ));
        let client_cfg = rustls::ClientConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .context("Failed configuring PQ TLS 1.3 protocol versions")?
            .with_root_certificates(root_store)
            .with_no_client_auth();
        let connector = tokio_rustls::TlsConnector::from(Arc::new(client_cfg));
        let sni_host = tls_cfg.server_name.as_deref().unwrap_or(host);
        let server_name = rustls::pki_types::ServerName::try_from(sni_host.to_string())
            .map_err(|_| anyhow!("Invalid TLS SNI host '{}'", sni_host))?;
        let mut tls_stream = tokio::time::timeout(io_timeout, connector.connect(server_name, tcp))
            .await
            .map_err(|_| anyhow!("TLS handshake timed out for {}:{}", host, port))?
            .context("TLS handshake failed")?;
        tokio::time::timeout(
            io_timeout,
            exchange_http_bytes(&mut tls_stream, req.as_bytes(), body_bytes),
        )
        .await
        .map_err(|_| anyhow!("HTTPS request to {} timed out after 30s", effective_path))?
    } else {
        let mut tcp = tcp;
        tokio::time::timeout(
            io_timeout,
            exchange_http_bytes(&mut tcp, req.as_bytes(), body_bytes),
        )
        .await
        .map_err(|_| anyhow!("HTTP request to {} timed out after 30s", effective_path))?
    }
}

async fn exchange_http_bytes<S: AsyncRead + AsyncWrite + Unpin>(
    stream: &mut S,
    head_bytes: &[u8],
    body_bytes: &[u8],
) -> Result<(u16, Vec<(String, String)>, Bytes)> {
    stream.write_all(head_bytes).await?;
    if !body_bytes.is_empty() {
        stream.write_all(body_bytes).await?;
    }
    stream.flush().await?;

    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).await?;
    let sep = raw
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or_else(|| anyhow!("Malformed HTTP response"))?;
    let (status_code, resp_headers, is_chunked) = {
        let head = String::from_utf8_lossy(&raw[..sep]);
        let mut lines = head.lines();
        let status_line = lines.next().unwrap_or("");
        let status_code: u16 = status_line
            .split_whitespace()
            .nth(1)
            .and_then(|s| s.parse().ok())
            .ok_or_else(|| anyhow!("Malformed HTTP status line: {}", status_line))?;

        let mut resp_headers = Vec::new();
        let mut is_chunked = false;
        for line in lines {
            if let Some((k, v)) = line.split_once(':') {
                let key = k.trim().to_string();
                let val = v.trim().to_string();
                if key.eq_ignore_ascii_case("transfer-encoding")
                    && val.to_ascii_lowercase().contains("chunked")
                {
                    is_chunked = true;
                }
                resp_headers.push((key, val));
            }
        }
        (status_code, resp_headers, is_chunked)
    };

    // Ownership transfer: move `raw` directly into `Bytes` and slice past `\r\n\r\n` with ZERO copy!
    let body_decoded = if is_chunked {
        Bytes::from(decode_chunked(&raw[sep + 4..])?)
    } else {
        Bytes::from(raw).slice(sep + 4..)
    };
    Ok((status_code, resp_headers, body_decoded))
}

/// Send an HTTP/1.1 or HTTPS (TLS 1.3) request with exact raw body bytes and pre-computed signature
/// headers (preserves exact original operator signatures when forwarding from followers to leader!).
pub async fn daemon_api_raw_with_headers_tls(
    method: &str,
    base_url: &str,
    path_and_query: &str,
    body_bytes: &[u8],
    auth_headers: Option<&ApiSignatureHeaders>,
    tls: Option<&DaemonTlsClientConfig>,
) -> Result<(u16, serde_json::Value)> {
    let ct = if !body_bytes.is_empty() {
        Some("application/json")
    } else {
        None
    };
    let (status_code, _hdrs, body_decoded) = daemon_api_raw_bytes_tls(
        method,
        base_url,
        path_and_query,
        ct,
        body_bytes,
        auth_headers,
        &[("Accept".to_string(), "application/json".to_string())],
        tls,
    )
    .await?;
    let json: serde_json::Value = if body_decoded.is_empty() {
        serde_json::json!({})
    } else {
        serde_json::from_slice(&body_decoded).unwrap_or_else(|_| {
            serde_json::json!({ "raw": String::from_utf8_lossy(&body_decoded).to_string() })
        })
    };
    Ok((status_code, json))
}

pub fn split_path_query(path_and_query: &str) -> (&str, &str) {
    match path_and_query.split_once('?') {
        Some((p, q)) => (p, q),
        None => (path_and_query, ""),
    }
}

fn decode_chunked(mut data: &[u8]) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    loop {
        let Some(pos) = data.windows(2).position(|w| w == b"\r\n") else {
            break;
        };
        let len_str = std::str::from_utf8(&data[..pos])
            .unwrap_or("0")
            .split(';')
            .next()
            .unwrap_or("0")
            .trim();
        let chunk_len = usize::from_str_radix(len_str, 16).unwrap_or(0);
        data = &data[pos + 2..];
        if chunk_len == 0 {
            break;
        }
        if data.len() < chunk_len {
            out.extend_from_slice(data);
            break;
        }
        out.extend_from_slice(&data[..chunk_len]);
        data = &data[chunk_len..];
        if data.starts_with(b"\r\n") {
            data = &data[2..];
        }
    }
    Ok(out)
}

// =============================================================================
// Minimal RFC 6455 Binary WebSocket Client over TCP / PQ-TLS 1.3 (`DaemonTlsClientConfig`)
// =============================================================================

/// Unpinned duplex transport stream for `DaemonWsClient` (plain TCP or TLS 1.3).
pub enum DaemonWsTransport {
    Plain(TcpStream),
    Tls(Box<tokio_rustls::client::TlsStream<TcpStream>>),
}

impl AsyncRead for DaemonWsTransport {
    fn poll_read(
        self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
        buf: &mut tokio::io::ReadBuf<'_>,
    ) -> std::task::Poll<std::io::Result<()>> {
        match self.get_mut() {
            DaemonWsTransport::Plain(s) => std::pin::Pin::new(s).poll_read(cx, buf),
            DaemonWsTransport::Tls(s) => std::pin::Pin::new(s.as_mut()).poll_read(cx, buf),
        }
    }
}

impl AsyncWrite for DaemonWsTransport {
    fn poll_write(
        self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
        buf: &[u8],
    ) -> std::task::Poll<std::io::Result<usize>> {
        match self.get_mut() {
            DaemonWsTransport::Plain(s) => std::pin::Pin::new(s).poll_write(cx, buf),
            DaemonWsTransport::Tls(s) => std::pin::Pin::new(s.as_mut()).poll_write(cx, buf),
        }
    }

    fn poll_flush(
        self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
    ) -> std::task::Poll<std::io::Result<()>> {
        match self.get_mut() {
            DaemonWsTransport::Plain(s) => std::pin::Pin::new(s).poll_flush(cx),
            DaemonWsTransport::Tls(s) => std::pin::Pin::new(s.as_mut()).poll_flush(cx),
        }
    }

    fn poll_shutdown(
        self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
    ) -> std::task::Poll<std::io::Result<()>> {
        match self.get_mut() {
            DaemonWsTransport::Plain(s) => std::pin::Pin::new(s).poll_shutdown(cx),
            DaemonWsTransport::Tls(s) => std::pin::Pin::new(s.as_mut()).poll_shutdown(cx),
        }
    }
}

/// Authenticated RFC 6455 WebSocket client for `/api/v1/node/shell` (`NXSH` v1 binary framing).
pub struct DaemonWsClient {
    stream: DaemonWsTransport,
    read_buf: Vec<u8>,
}

impl DaemonWsClient {
    /// Connect and perform an operator-signed HTTP/1.1 -> WebSocket upgrade over TCP or TLS 1.3.
    #[allow(clippy::too_many_arguments)]
    pub async fn connect_signed(
        base_url: &str,
        path_and_query: &str,
        sig_alg: SignatureAlgorithm,
        key_id: &str,
        privkey_b64: &str,
        tls: Option<&DaemonTlsClientConfig>,
    ) -> Result<Self> {
        let raw_url = base_url.trim().trim_end_matches('/');
        let (use_tls, rest) = if let Some(r) = raw_url.strip_prefix("https://") {
            (true, r)
        } else if let Some(r) = raw_url.strip_prefix("wss://") {
            (true, r)
        } else if let Some(r) = raw_url.strip_prefix("http://") {
            (false, r)
        } else if let Some(r) = raw_url.strip_prefix("ws://") {
            (false, r)
        } else {
            (tls.is_some(), raw_url)
        };
        let (authority, _) = match rest.split_once('/') {
            Some((a, p)) => (a, p),
            None => (rest, ""),
        };
        let default_port = if use_tls { 443 } else { 80 };
        let (host, port): (&str, u16) = match authority.rsplit_once(':') {
            Some((h, p)) => (h, p.parse().context("Invalid port in WS URL")?),
            None => (authority, default_port),
        };

        let (canonical_path, canonical_query) = split_path_query(path_and_query);
        let auth = sign_api_request_with_alg(
            sig_alg,
            key_id,
            privkey_b64,
            "GET",
            canonical_path,
            canonical_query,
            &[],
        )?;

        let mut key_nonce = [0u8; 16];
        rand::RngCore::fill_bytes(&mut rand::rngs::OsRng, &mut key_nonce);
        let ws_key = B64.encode(key_nonce);

        let tcp = TcpStream::connect((host, port))
            .await
            .with_context(|| format!("Failed connecting WS to {}:{}", host, port))?;
        let _ = tcp.set_nodelay(true);

        let mut stream = if use_tls {
            let tls_cfg = tls.ok_or_else(|| {
                anyhow!("HTTPS/WSS URL '{}' requires --tls-ca / DaemonTlsClientConfig", base_url)
            })?;
            let mut root_store = rustls::RootCertStore::empty();
            for der in decode_pem_blocks(&tls_cfg.ca_cert_pem)? {
                root_store
                    .add(rustls::pki_types::CertificateDer::from(der))
                    .context("Failed adding CA cert to WS TLS RootCertStore")?;
            }
            let provider = Arc::new(build_rustls_provider_for_profile(
                CryptoProfile::HybridPqStandard,
            ));
            let client_cfg = rustls::ClientConfig::builder_with_provider(provider)
                .with_safe_default_protocol_versions()?
                .with_root_certificates(root_store)
                .with_no_client_auth();
            let connector = tokio_rustls::TlsConnector::from(Arc::new(client_cfg));
            let sni_host = tls_cfg.server_name.as_deref().unwrap_or(host);
            let server_name = rustls::pki_types::ServerName::try_from(sni_host.to_string())
                .map_err(|_| anyhow!("Invalid TLS SNI host '{}'", sni_host))?;
            let tls_stream = connector
                .connect(server_name, tcp)
                .await
                .context("WS TLS handshake failed")?;
            DaemonWsTransport::Tls(Box::new(tls_stream))
        } else {
            DaemonWsTransport::Plain(tcp)
        };

        let req = format!(
            "GET {} HTTP/1.1\r\n\
             Host: {}:{}\r\n\
             Upgrade: websocket\r\n\
             Connection: Upgrade\r\n\
             Sec-WebSocket-Key: {}\r\n\
             Sec-WebSocket-Version: 13\r\n\
             {}: {}\r\n\
             {}: {}\r\n\
             {}: {}\r\n\
             {}: {}\r\n\
             {}: {}\r\n\r\n",
            path_and_query,
            host,
            port,
            ws_key,
            HEADER_NEXUS_KEY_ID,
            auth.key_id,
            HEADER_NEXUS_TIMESTAMP,
            auth.timestamp_ms,
            HEADER_NEXUS_NONCE,
            auth.nonce,
            HEADER_NEXUS_SIGNATURE,
            auth.signature,
            HEADER_NEXUS_SIG_ALG,
            auth.sig_alg.as_str()
        );
        stream.write_all(req.as_bytes()).await?;
        stream.flush().await?;

        let mut raw = Vec::with_capacity(1024);
        let mut tmp = [0u8; 1024];
        let sep = loop {
            let n = stream.read(&mut tmp).await?;
            if n == 0 {
                anyhow::bail!("WebSocket handshake closed before HTTP response headers");
            }
            raw.extend_from_slice(&tmp[..n]);
            if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                break pos;
            }
            if raw.len() > 16 * 1024 {
                anyhow::bail!("WebSocket upgrade headers exceeded 16 KiB");
            }
        };
        let head = String::from_utf8_lossy(&raw[..sep]);
        let status_code = head
            .lines()
            .next()
            .and_then(|l| l.split_whitespace().nth(1))
            .and_then(|c| c.parse::<u16>().ok())
            .unwrap_or(0);
        if status_code != 101 {
            let body_hint = String::from_utf8_lossy(&raw[sep + 4..]);
            anyhow::bail!(
                "WebSocket upgrade rejected with HTTP {}: {}",
                status_code,
                body_hint.trim()
            );
        }
        let leftover = raw[sep + 4..].to_vec();
        Ok(Self {
            stream,
            read_buf: leftover,
        })
    }

    /// Send a client-masked RFC 6455 binary frame (`opcode = 0x02`).
    pub async fn send_binary(&mut self, payload: &[u8]) -> Result<()> {
        self.send_frame(0x82, payload).await
    }

    /// Send a client-masked RFC 6455 close frame (`opcode = 0x08`).
    pub async fn send_close(&mut self) -> Result<()> {
        self.send_frame(0x88, &[]).await
    }

    async fn send_frame(&mut self, first_byte: u8, payload: &[u8]) -> Result<()> {
        let mut mask = [0u8; 4];
        rand::RngCore::fill_bytes(&mut rand::rngs::OsRng, &mut mask);
        let mut frame = Vec::with_capacity(14 + payload.len());
        frame.push(first_byte);
        let len = payload.len();
        if len < 126 {
            frame.push(0x80 | (len as u8));
        } else if len <= u16::MAX as usize {
            frame.push(0x80 | 126);
            frame.extend_from_slice(&(len as u16).to_be_bytes());
        } else {
            frame.push(0x80 | 127);
            frame.extend_from_slice(&(len as u64).to_be_bytes());
        }
        frame.extend_from_slice(&mask);
        for (i, &b) in payload.iter().enumerate() {
            frame.push(b ^ mask[i & 3]);
        }
        self.stream.write_all(&frame).await?;
        self.stream.flush().await?;
        Ok(())
    }

    /// Read the next WebSocket binary/text payload (`Ok(None)` on clean close/EOF).
    pub async fn recv_binary(&mut self) -> Result<Option<Bytes>> {
        loop {
            while self.read_buf.len() < 2 {
                if !self.fill_more().await? {
                    return Ok(None);
                }
            }
            let b0 = self.read_buf[0];
            let b1 = self.read_buf[1];
            let opcode = b0 & 0x0F;
            let masked = (b1 & 0x80) != 0;
            let mut offset = 2usize;
            let mut payload_len = (b1 & 0x7F) as usize;
            if payload_len == 126 {
                while self.read_buf.len() < offset + 2 {
                    if !self.fill_more().await? {
                        return Ok(None);
                    }
                }
                payload_len =
                    u16::from_be_bytes([self.read_buf[offset], self.read_buf[offset + 1]]) as usize;
                offset += 2;
            } else if payload_len == 127 {
                while self.read_buf.len() < offset + 8 {
                    if !self.fill_more().await? {
                        return Ok(None);
                    }
                }
                let mut arr = [0u8; 8];
                arr.copy_from_slice(&self.read_buf[offset..offset + 8]);
                payload_len = u64::from_be_bytes(arr) as usize;
                offset += 8;
            }
            let mask_len = if masked { 4 } else { 0 };
            let total = offset + mask_len + payload_len;
            while self.read_buf.len() < total {
                if !self.fill_more().await? {
                    return Ok(None);
                }
            }
            let mut payload = self.read_buf[offset + mask_len..total].to_vec();
            if masked {
                let mask = [
                    self.read_buf[offset],
                    self.read_buf[offset + 1],
                    self.read_buf[offset + 2],
                    self.read_buf[offset + 3],
                ];
                for (i, b) in payload.iter_mut().enumerate() {
                    *b ^= mask[i & 3];
                }
            }
            self.read_buf.drain(..total);

            match opcode {
                0x01 | 0x02 => return Ok(Some(Bytes::from(payload))),
                0x08 => return Ok(None), // Close
                0x09 => {
                    // Ping -> Pong
                    let _ = self.send_frame(0x8A, &payload).await;
                }
                0x0A => {} // Pong
                _ => {}
            }
        }
    }

    async fn fill_more(&mut self) -> Result<bool> {
        let mut buf = [0u8; 8192];
        let n = self.stream.read(&mut buf).await?;
        if n == 0 {
            return Ok(false);
        }
        self.read_buf.extend_from_slice(&buf[..n]);
        Ok(true)
    }
}
