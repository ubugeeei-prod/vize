#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/08-nuxt3-module/scripts/verify-real-javascript-nuxt-and-vite-workspace-products.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp env exec node .x/ci/lib/scripts/temp-leak-gate.ts --label nuxt-vite-workspace -- \
  node .x/support/compat/nuxt/javascript-workspace-build.ts "$RUNNER_TEMP/javascript-workspace-proof" "$RUNNER_TEMP/nuxt3-module-proof/source-native/custody.json"
