#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release-smoke-contracts/build-native-provider-and-bun-facing-packages.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp run --filter './ffi/node' build:ci
node .x/support/github/stage-built-native-packages.ts ffi/node
vp run --filter './cli/npm/vize' build
vp run --filter './builders/vite' build
vp run --filter './builders/unplugin' build
vp run --filter './linter/adapters/oxlint' build
