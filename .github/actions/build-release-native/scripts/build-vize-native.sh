#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/build-release-native/scripts/build-vize-native.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
args=(ffi/node ../../ffi/core/Cargo.toml vize_ffi "$RELEASE_TARGET")
if [[ "$RELEASE_CROSS_COMPILE" == true ]]; then args+=(--cross-compile); fi
node .x/support/github/build-napi-package.ts "${args[@]}"
if [[ "$RUNNER_OS" == Linux && "$RELEASE_TARGET" == *-gnu ]]; then
  node .x/ci/commands/github/verify-glibc-symbols.ts ffi/node/*.linux-*-gnu.node
fi
