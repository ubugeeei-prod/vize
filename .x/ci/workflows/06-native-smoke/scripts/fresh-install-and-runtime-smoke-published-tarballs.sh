#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/06-native-smoke/scripts/fresh-install-and-runtime-smoke-published-tarballs.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
# MAPPER_LAUNCH_CHECKS is set where the packed platform package ships its vize executable.
# shellcheck disable=SC2086
node tools/commands/release/npm/smoke-release-install.ts --prepare-manifests --runtime-checks --bun-runtime-checks ${MAPPER_LAUNCH_CHECKS:-} \
  npm/native npm/native/npm/* \
  npm/cli npm/builder/vite
