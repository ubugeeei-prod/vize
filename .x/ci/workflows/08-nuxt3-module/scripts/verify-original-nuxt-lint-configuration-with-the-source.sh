#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/08-nuxt3-module/scripts/verify-original-nuxt-lint-configuration-with-the-source.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp env exec node .x/support/compat/nuxt/lint-config-build.ts "$RUNNER_TEMP/nuxt-lint-config-proof" "$RUNNER_TEMP/nuxt3-module-proof/source-native/custody.json"
