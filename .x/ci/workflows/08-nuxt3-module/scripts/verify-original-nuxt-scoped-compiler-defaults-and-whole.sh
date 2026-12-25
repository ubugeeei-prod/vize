#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/08-nuxt3-module/scripts/verify-original-nuxt-scoped-compiler-defaults-and-whole.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp env exec node .x/support/compat/nuxt/compiler-defaults-build.ts "$RUNNER_TEMP/nuxt-compiler-defaults-proof" "$RUNNER_TEMP/nuxt3-module-proof/source-native/custody.json"
