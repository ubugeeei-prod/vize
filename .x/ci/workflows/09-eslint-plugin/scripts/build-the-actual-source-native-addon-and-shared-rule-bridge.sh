#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/09-eslint-plugin/scripts/build-the-actual-source-native-addon-and-shared-rule-bridge.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp run --filter './ffi/node' build:ci
vp run --filter './linter/adapters/oxlint' build
vp run --filter './linter/adapters/eslint' build
vp run --filter './linter/adapters/eslint' check
