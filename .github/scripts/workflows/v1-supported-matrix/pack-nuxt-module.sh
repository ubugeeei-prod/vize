#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/v1-supported-matrix/pack-nuxt-module.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp run --filter './linter/adapters/nuxt-lint-config' build
vp run --filter './builders/nuxt' build
vp run --filter './linter/adapters/oxlint' build
