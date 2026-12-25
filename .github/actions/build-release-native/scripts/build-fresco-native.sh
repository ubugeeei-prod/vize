#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/build-release-native/scripts/build-fresco-native.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
args=(tui/native ../../tui/core/Cargo.toml vize_tui "$RELEASE_TARGET")
if [[ "$RELEASE_CROSS_COMPILE" == true ]]; then args+=(--cross-compile); fi
node .x/support/github/build-napi-package.ts "${args[@]}"
if [[ "$RUNNER_OS" == Linux && "$RELEASE_TARGET" == *-gnu ]]; then
  node .x/ci/commands/github/verify-glibc-symbols.ts tui/native/*.linux-*-gnu.node
fi
