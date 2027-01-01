#!/usr/bin/env bash
# One-command cryptographically verified installer & updater for Nexus-IO on Linux (x86_64/aarch64) & macOS.
# - Existing node (cluster.json, start-node.sh, or nexus.service present): zero-prompt update,
#   preserves all cluster config/keys/data, and automatically restarts systemd nexus.service.
# - Fresh install (interactive): prompts to Start a New Cluster, Join an Existing Cluster
#   (by hostname or IP), or install CLI-only.
# Example:
#   curl -fsSL https://github.com/aereaco/aerea-nexus/releases/download/beta/install.sh | bash
set -euo pipefail

CHANNEL="${NEXUS_CHANNEL:-beta}"
BASE_URL="${NEXUS_UPDATE_BASE_URL:-https://github.com/aereaco/aerea-nexus/releases/download}"

OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
ARCH="$(uname -m)"
case "$OS" in
  linux)  OS_KEY="linux" ;;
  darwin) OS_KEY="macos" ;;
  *) echo "Unsupported OS: $OS" >&2; exit 1 ;;
esac
case "$ARCH" in
  x86_64|amd64)  ARCH_KEY="x86_64" ;;
  aarch64|arm64) ARCH_KEY="aarch64" ;;
  *) echo "Unsupported CPU architecture: $ARCH" >&2; exit 1 ;;
esac
TARGET="${OS_KEY}-${ARCH_KEY}"

if [[ -n "${NEXUS_INSTALL_DIR:-}" ]]; then
  INSTALL_DIR="$NEXUS_INSTALL_DIR"
elif [[ -x "/opt/nexus/nexus" ]] || [[ -f "/opt/nexus/cluster.json" ]]; then
  INSTALL_DIR="/opt/nexus"
elif [[ -w "/usr/local/bin" ]]; then
  INSTALL_DIR="/usr/local/bin"
else
  INSTALL_DIR="${HOME}/.local/bin"
fi

SUDO=""
if [[ ! -w "$INSTALL_DIR" ]] && [[ ! -w "$(dirname "$INSTALL_DIR")" ]] && command -v sudo >/dev/null 2>&1; then
  SUDO="sudo"
fi
$SUDO mkdir -p "$INSTALL_DIR"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

CHANNEL_BASE="${BASE_URL%/}/${CHANNEL}"
MANIFEST_PATH="${TMP_DIR}/manifest.json"
SIG_PATH="${TMP_DIR}/manifest.json.sig"

echo "[nexus-install] Fetching signed release manifest (${CHANNEL} / ${TARGET})..."
curl -fsSL "${CHANNEL_BASE}/manifest.json" -o "$MANIFEST_PATH"
curl -fsSL "${CHANNEL_BASE}/manifest.json.sig" -o "$SIG_PATH"

parse_target() {
  if command -v python3 >/dev/null 2>&1; then
    python3 - "$MANIFEST_PATH" "$TARGET" "$CHANNEL" <<'PY'
import json, sys
m = json.load(open(sys.argv[1]))
target, ch = sys.argv[2], sys.argv[3]
if m.get("schema_version") != 1 or m.get("channel") != ch:
    sys.exit("Invalid or mismatched release manifest")
t = m.get("targets", {}).get(target)
if not t:
    sys.exit(f"Target {target} not found in manifest")
print(t["filename"])
print(t["size_bytes"])
print(t["sha256"])
print(t["blake3"])
print(m["version"])
print(m["git_sha"])
print(m["published_at_ms"])
print(t.get("url") or "")
PY
  elif command -v jq >/dev/null 2>&1; then
    jq -r --arg t "$TARGET" '
      .targets[$t] as $a |
      if $a == null then error("target not found") else
        $a.filename, $a.size_bytes, $a.sha256, $a.blake3, .version, .git_sha, .published_at_ms, ($a.url // "")
      end
    ' "$MANIFEST_PATH"
  else
    echo "Either python3 or jq is required for bootstrap JSON parsing." >&2
    exit 1
  fi
}

mapfile -t META < <(parse_target)
FILENAME="${META[0]}"
EXPECTED_SIZE="${META[1]}"
EXPECTED_SHA256="${META[2]}"
EXPECTED_BLAKE3="${META[3]}"
VERSION="${META[4]}"
GIT_SHA="${META[5]}"
PUBLISHED_AT_MS="${META[6]}"
EXPLICIT_URL="${META[7]:-}"

if [[ "$EXPLICIT_URL" == https://* ]]; then
  ARTIFACT_URL="$EXPLICIT_URL"
else
  ARTIFACT_URL="${CHANNEL_BASE}/${FILENAME}"
fi

STAGING_BIN="${TMP_DIR}/nexus.new"
echo "[nexus-install] Downloading ${FILENAME} (${VERSION})..."
curl -fsSL "$ARTIFACT_URL" -o "$STAGING_BIN"

ACTUAL_SIZE="$(wc -c < "$STAGING_BIN" | tr -d '[:space:]')"
if [[ "$ACTUAL_SIZE" != "$EXPECTED_SIZE" ]]; then
  rm -f "$STAGING_BIN"
  echo "Size mismatch: expected ${EXPECTED_SIZE}, got ${ACTUAL_SIZE}" >&2
  exit 1
fi

if command -v sha256sum >/dev/null 2>&1; then
  ACTUAL_SHA256="$(sha256sum "$STAGING_BIN" | awk '{print tolower($1)}')"
else
  ACTUAL_SHA256="$(shasum -a 256 "$STAGING_BIN" | awk '{print tolower($1)}')"
fi
if [[ "$ACTUAL_SHA256" != "$(echo "$EXPECTED_SHA256" | tr '[:upper:]' '[:lower:]')" ]]; then
  rm -f "$STAGING_BIN"
  echo "SHA-256 mismatch: expected ${EXPECTED_SHA256}, got ${ACTUAL_SHA256}" >&2
  exit 1
fi

chmod 0755 "$STAGING_BIN"

echo "[nexus-install] Verifying pinned Ed25519 manifest signature & binary integrity..."
if ! "$STAGING_BIN" release verify-manifest --channel "$CHANNEL" --manifest "$MANIFEST_PATH" --sig "$SIG_PATH" >/dev/null; then
  rm -f "$STAGING_BIN"
  echo "Cryptographic manifest signature verification failed." >&2
  exit 1
fi
"$STAGING_BIN" version >/dev/null

TARGET_BIN="${INSTALL_DIR}/nexus"
BACKUP_BIN="${INSTALL_DIR}/nexus.old"
if [[ -f "$TARGET_BIN" ]]; then
  $SUDO cp -f "$TARGET_BIN" "$BACKUP_BIN"
fi
$SUDO mv -f "$STAGING_BIN" "$TARGET_BIN"
$SUDO chmod 0755 "$TARGET_BIN"

STATE_TMP="${TMP_DIR}/state.json"
cat > "$STATE_TMP" <<EOF
{
  "channel": "${CHANNEL}",
  "version": "${VERSION}",
  "git_sha": "${GIT_SHA}",
  "published_at_ms": ${PUBLISHED_AT_MS},
  "target": "${TARGET}",
  "blake3": "${EXPECTED_BLAKE3}",
  "updated_at_ms": $(date +%s)000
}
EOF
$SUDO mv -f "$STATE_TMP" "${INSTALL_DIR}/.nexus-update-state.json"

echo ""
echo "[nexus-install] Installed Nexus-IO ${VERSION} (${GIT_SHA}) -> ${TARGET_BIN}"

# Detect existing configured node (preserve cluster config & auto-restart — zero prompts!)
IS_EXISTING=0
if [[ -f "${INSTALL_DIR}/cluster.json" ]] || [[ -f "/opt/nexus/cluster.json" ]]; then
  IS_EXISTING=1
elif command -v systemctl >/dev/null 2>&1 && systemctl list-unit-files nexus.service >/dev/null 2>&1 && systemctl is-enabled nexus.service >/dev/null 2>&1; then
  IS_EXISTING=1
fi

if [[ "$IS_EXISTING" -eq 1 ]]; then
  echo "[nexus-install] Existing cluster configuration detected — preserving identity, data, and cluster membership."
  if [[ "${NEXUS_NO_RESTART:-0}" != "1" ]] && command -v systemctl >/dev/null 2>&1; then
    if systemctl list-unit-files nexus.service >/dev/null 2>&1 && systemctl is-enabled nexus.service >/dev/null 2>&1; then
      echo "[nexus-install] Restarting systemd nexus.service..."
      ${SUDO:-sudo} systemctl restart nexus.service
      echo "[nexus-install] nexus.service is $(systemctl is-active nexus.service || true)."
    fi
  fi
  exit 0
fi

# Fresh install interactive prompt (reads from /dev/tty so `curl ... | bash` works cleanly!)
if [[ "${NEXUS_NONINTERACTIVE:-0}" == "1" ]] || [[ ! -r /dev/tty ]] || [[ ! -t 1 ]]; then
  echo "[nexus-install] Fresh install complete. Run 'nexus help' to start or join a cluster."
  exit 0
fi

normalize_url() {
  local a="${1%/}"
  [[ "$a" != http://* && "$a" != https://* ]] && a="https://${a}"
  [[ "$a" != *:[0-9]* ]] && a="${a}:8443"
  printf '%s' "$a"
}

echo ""
echo "Nexus-IO Node Setup"
echo "  [1] Start a new cluster on this machine"
echo "  [2] Join an existing cluster (by hostname or IP)"
echo "  [3] CLI only (skip node setup for now)"
read -r -p "Choose an option [1/2/3] (default: 3): " CHOICE </dev/tty || CHOICE="3"
CHOICE="${CHOICE:-3}"

DEFAULT_NODE_ID="$(hostname | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9-')"
NODE_BASE="${NEXUS_HOME:-${HOME}/.nexus}"

if [[ "$CHOICE" == "1" ]]; then
  read -r -p "Node ID (default: ${DEFAULT_NODE_ID}): " NODE_ID </dev/tty || NODE_ID="$DEFAULT_NODE_ID"
  NODE_ID="${NODE_ID:-$DEFAULT_NODE_ID}"
  read -r -p "Bind IP or hostname (default: 127.0.0.1): " BIND_IP </dev/tty || BIND_IP="127.0.0.1"
  BIND_IP="${BIND_IP:-127.0.0.1}"
  mkdir -p "${NODE_BASE}/data-${NODE_ID}" "${NODE_BASE}/op-admin"
  "$TARGET_BIN" node init --id "$NODE_ID" --data-dir "${NODE_BASE}/data-${NODE_ID}" --mesh-addr "${BIND_IP}:7443" --api-addr "${BIND_IP}:8443" --pub-out "${NODE_BASE}/${NODE_ID}.pub.json"
  "$TARGET_BIN" operator init --id op-admin --role cluster_admin --out "${NODE_BASE}/op-admin/op-admin.json" --pub-out "${NODE_BASE}/op-admin/op-admin.pub.json"
  "$TARGET_BIN" cluster init --group "pool:nexus" --org "org-nexus" --admin-key "${NODE_BASE}/op-admin/op-admin.json" --node-pub "${NODE_BASE}/${NODE_ID}.pub.json" --operator-pub "${NODE_BASE}/op-admin/op-admin.pub.json" --out "${NODE_BASE}/cluster.json"
  echo "[nexus-install] New cluster initialized in ${NODE_BASE}. Start with:"
  echo "  ${TARGET_BIN} node start --id ${NODE_ID} --cluster ${NODE_BASE}/cluster.json --data-dir ${NODE_BASE}/data-${NODE_ID} --dev-allow-insecure-http --allow-remote-exec --enable-ssh"
elif [[ "$CHOICE" == "2" ]]; then
  read -r -p "Existing cluster address (hostname or IP, e.g. 100.64.57.4): " RAW_ADDR </dev/tty || RAW_ADDR=""
  if [[ -z "$RAW_ADDR" ]]; then
    echo "Cluster address is required to join." >&2
    exit 1
  fi
  CLUSTER_URL="$(normalize_url "$RAW_ADDR")"
  read -r -p "Node ID for this machine (default: ${DEFAULT_NODE_ID}): " NODE_ID </dev/tty || NODE_ID="$DEFAULT_NODE_ID"
  NODE_ID="${NODE_ID:-$DEFAULT_NODE_ID}"
  read -r -p "Local mesh/API IP for this node (default: 127.0.0.1): " BIND_IP </dev/tty || BIND_IP="127.0.0.1"
  BIND_IP="${BIND_IP:-127.0.0.1}"
  mkdir -p "${NODE_BASE}/data-${NODE_ID}"
  "$TARGET_BIN" node init --id "$NODE_ID" --data-dir "${NODE_BASE}/data-${NODE_ID}" --mesh-addr "${BIND_IP}:7443" --api-addr "${BIND_IP}:8443" --pub-out "${NODE_BASE}/${NODE_ID}.pub.json"
  echo ""
  echo "[nexus-install] Node public descriptor saved to: ${NODE_BASE}/${NODE_ID}.pub.json"
  echo "[nexus-install] Approve this node from any ClusterAdmin machine:"
  echo "  nexus node join --api ${CLUSTER_URL} --operator-key <op-admin.json> --tls-ca <ca.crt> --node-pub ${NODE_BASE}/${NODE_ID}.pub.json --raft-id <unique-id>"
else
  echo "[nexus-install] CLI installed. Run 'nexus help' to get started."
fi
