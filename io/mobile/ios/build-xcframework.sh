#!/usr/bin/env bash
# Packaging helper: builds Rust `libnexus_io.a` for iOS device + simulator and packages
# an Apple XCFramework together with `io/include/nexus_host_abi.h`.
#
# NOTE: XCFramework is strictly a build/packaging artifact; Rust owns the runtime.
# Requires macOS with Xcode Command Line Tools and rustup iOS targets installed.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
IO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
OUT_DIR="${1:-$IO_ROOT/target/ios-xcframework}"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "ERROR: Building an iOS XCFramework requires macOS + Xcode (current host: $(uname -s))." >&2
  exit 1
fi

cd "$IO_ROOT"
# Build strictly `staticlib` (`libnexus_io.a`) for Apple XCFramework packaging (avoiding iOS `cdylib` linking).
cargo rustc --release --no-default-features --features "core" --target aarch64-apple-ios --lib --crate-type staticlib
cargo rustc --release --no-default-features --features "core" --target aarch64-apple-ios-sim --lib --crate-type staticlib

rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR"

xcodebuild -create-xcframework \
  -library "$IO_ROOT/target/aarch64-apple-ios/release/libnexus_io.a" \
  -headers "$IO_ROOT/include" \
  -library "$IO_ROOT/target/aarch64-apple-ios-sim/release/libnexus_io.a" \
  -headers "$IO_ROOT/include" \
  -output "$OUT_DIR/NexusIO.xcframework"

# Sync the single shared Host UI (`io/host-ui` + `shell/`) into generated Swift Package resources
# so iOS renders the exact same Nexus-Shell UI as Android, Windows, macOS, and Linux.
HOST_UI_STAGE="$SCRIPT_DIR/Resources/HostUI"
rm -rf "$HOST_UI_STAGE"
mkdir -p "$HOST_UI_STAGE"
if [[ -d "$IO_ROOT/host-ui" ]]; then
  cp -R "$IO_ROOT/host-ui/." "$HOST_UI_STAGE/"
fi
SHELL_DIR="$IO_ROOT/../shell"
if [[ -d "$SHELL_DIR/_components" ]]; then
  mkdir -p "$HOST_UI_STAGE/_components"
  cp -R "$SHELL_DIR/_components/." "$HOST_UI_STAGE/_components/"
fi
if [[ -d "$SHELL_DIR/_assets" ]]; then
  mkdir -p "$HOST_UI_STAGE/_assets"
  cp -R "$SHELL_DIR/_assets/." "$HOST_UI_STAGE/_assets/"
fi
if [[ -f "$SHELL_DIR/_pages/error.html" ]]; then
  mkdir -p "$HOST_UI_STAGE/_pages"
  cp "$SHELL_DIR/_pages/error.html" "$HOST_UI_STAGE/_pages/error.html"
fi

echo "Built XCFramework at $OUT_DIR/NexusIO.xcframework and synced shared HostUI into $HOST_UI_STAGE"
