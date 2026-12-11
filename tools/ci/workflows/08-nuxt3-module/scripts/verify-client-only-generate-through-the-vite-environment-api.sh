#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/08-nuxt3-module/scripts/verify-client-only-generate-through-the-vite-environment-api.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
"$VIZE_NUXT_SOURCE_NODE" tools/support/compat/nuxt/nuxt-environment-api-generate.ts "$RUNNER_TEMP/nuxt-environment-api-proof" "$(command -v node)"
