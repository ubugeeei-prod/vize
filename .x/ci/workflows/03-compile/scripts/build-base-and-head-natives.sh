#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-compile/scripts/build-base-and-head-natives.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
for side in base head; do
  dir=$PWD
  if [[ $side == base ]]; then dir=$RUNNER_TEMP/base; fi
  # Commits from before the role folders call the same crate vize_vitrine.
  package=vize_ffi
  if [[ -d $dir/crates/vize_vitrine ]]; then package=vize_vitrine; fi
  (cd "$dir" && CARGO_TARGET_DIR="$RUNNER_TEMP/target-$side" cargo build --release -p "$package" --features napi,legacy --lib)
  cp "$RUNNER_TEMP/target-$side/release/lib$package.so" "$RUNNER_TEMP/$side.node"
  rm -rf "$RUNNER_TEMP/target-$side"
done
