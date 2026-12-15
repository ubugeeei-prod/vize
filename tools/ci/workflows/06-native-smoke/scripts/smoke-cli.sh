#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/06-native-smoke/scripts/smoke-cli.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
build_dir=target
if [ -n "${VIZE_NATIVE_SMOKE_CARGO_TARGET:-}" ]; then
  build_dir="$build_dir/$VIZE_NATIVE_SMOKE_CARGO_TARGET"
fi
executable="$build_dir/ci/vize"
if [ -x "$executable.exe" ]; then
  "$executable.exe" --version
else
  "$executable" --version
fi
