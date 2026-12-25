#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/full-qualification/verify-declarations-build-native-package-and-check-ui-package.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp run --filter './tui/native' check:generated && vp run --filter './tui/native' check:types && vp run --filter './ffi/node' build:ci && vp run --filter './ui/core' check
