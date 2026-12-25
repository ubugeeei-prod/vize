#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/app-e2e-row/scripts/build-local-vize-packages.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/support/github/run-many.ts \
  vp run --filter './cli/npm/vize' build -- \
  vp run --filter './builders/vite' build -- \
  vp run --filter './linter/adapters/nuxt-lint-config' build -- \
  vp run --filter './linter/adapters/oxlint' build -- \
  vp run --filter './gallery/adapters/vite-plugin' build -- \
  vp run --filter './builders/nuxt' build -- \
  vp run --filter './gallery/adapters/nuxt' build
