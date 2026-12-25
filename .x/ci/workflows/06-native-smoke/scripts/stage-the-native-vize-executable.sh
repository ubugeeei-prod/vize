#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/06-native-smoke/scripts/stage-the-native-vize-executable.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
build_dir=target
cargo_args=(--locked --release -p vize --features legacy)
if [ -n "${VIZE_NATIVE_SMOKE_CARGO_TARGET:-}" ]; then
  cargo_args+=(--target "$VIZE_NATIVE_SMOKE_CARGO_TARGET")
  build_dir="$build_dir/$VIZE_NATIVE_SMOKE_CARGO_TARGET"
fi
cargo build "${cargo_args[@]}"
executable="$build_dir/release/vize"
if [ -f "$executable.exe" ]; then executable="$executable.exe"; fi
node .x/support/github/native-cli.ts stage-host ffi/node "$executable" cli/npm/vize
