#!/usr/bin/env bash
# One-command cryptographically verified installer & updater for Nexus-IO on Linux (x86_64/aarch64) & macOS.
# Handles fresh installs, in-place upgrades (auto-detecting /opt/nexus), and systemd service restart.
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
elif [[ -x "/opt/nexus/nexus" ]]; then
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

if [[ "${NEXUS_NO_RESTART:-0}" != "1" ]] && command -v systemctl >/dev/null 2>&1; then
  if systemctl list-unit-files nexus.service >/dev/null 2>&1 && systemctl is-enabled nexus.service >/dev/null 2>&1; then
    echo "[nexus-install] Restarting systemd nexus.service..."
    ${SUDO:-sudo} systemctl restart nexus.service
    echo "[nexus-install] nexus.service is $(systemctl is-active nexus.service || true)."
  fi
fi
