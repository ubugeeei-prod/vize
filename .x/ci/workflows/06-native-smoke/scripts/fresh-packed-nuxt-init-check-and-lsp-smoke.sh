#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/06-native-smoke/scripts/fresh-packed-nuxt-init-check-and-lsp-smoke.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
read -ra js <<< "$RELEASE_JS_PACKAGES"
node .x/commands/release/npm/smoke-release-install.ts --prepare-manifests --runtime-checks --bun-runtime-checks \
  ffi/node ffi/node/npm/* "${js[@]}"
