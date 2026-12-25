#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/08-nuxt3-module/scripts/verify-original-relative-glob-keys-and-outside-root-vite.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp env exec node .x/support/compat/nuxt/relative-glob-build.ts "$RUNNER_TEMP/vite-relative-glob-proof" "$RUNNER_TEMP/nuxt3-module-proof/source-native/custody.json"
