#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/scripts/workflows/v1-supported-matrix/pack-nuxt-module.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
vp run --filter './npm/framework/nuxt-lint-config' build
vp run --filter './npm/framework/nuxt' build
vp run --filter './npm/linter/oxlint' build
