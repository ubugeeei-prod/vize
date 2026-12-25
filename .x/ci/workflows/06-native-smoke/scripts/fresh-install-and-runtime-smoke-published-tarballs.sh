#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/06-native-smoke/scripts/fresh-install-and-runtime-smoke-published-tarballs.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
# MAPPER_LAUNCH_CHECKS is set where the packed platform package ships its vize executable.
# shellcheck disable=SC2086
node .x/commands/release/npm/smoke-release-install.ts --prepare-manifests --runtime-checks --bun-runtime-checks ${MAPPER_LAUNCH_CHECKS:-} \
  ffi/node ffi/node/npm/* \
  cli/npm/vize builders/vite
