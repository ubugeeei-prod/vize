#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/app-e2e-row/scripts/install-javascript-dependencies.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp install --frozen-lockfile --prefer-offline \
  --filter './tests...' \
  --filter './ffi/node...' \
  --filter './cli/npm/vize...' \
  --filter './builders/vite...' \
  --filter './linter/adapters/nuxt-lint-config...' \
  --filter './linter/adapters/oxlint...' \
  --filter './builders/nuxt...' \
  --filter './gallery/adapters/vite-plugin...' \
  --filter './gallery/adapters/nuxt...'
