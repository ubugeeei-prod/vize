#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/08-nuxt3-module/scripts/verify-live-edits-in-nuxt-and-vite-plus.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
vp env exec node tools/support/compat/nuxt/live-edits-build.ts "$RUNNER_TEMP/live-edits-proof" "$RUNNER_TEMP/nuxt3-module-proof/source-native/custody.json"
