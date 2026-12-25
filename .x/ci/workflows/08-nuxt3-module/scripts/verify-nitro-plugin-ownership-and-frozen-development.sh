#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/08-nuxt3-module/scripts/verify-nitro-plugin-ownership-and-frozen-development.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node --test \
  builders/nuxt/src/server-plugins.test.ts \
  builders/nuxt/src/builder.test.ts \
  tests/tooling/nuxt5-dev-runtime.test.ts
