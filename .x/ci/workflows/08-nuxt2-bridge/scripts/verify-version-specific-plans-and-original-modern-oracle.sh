#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/08-nuxt2-bridge/scripts/verify-version-specific-plans-and-original-modern-oracle.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp node \
  --test linter/adapters/nuxt-lint-config/src/*.test.ts builders/nuxt/src/lint/generation*.test.ts builders/nuxt/src/builder.test.ts builders/nuxt/src/lint/checker/setup.test.ts
