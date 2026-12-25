#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/06-native-smoke/scripts/install-package-dependencies.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp install --frozen-lockfile --prefer-offline \
  --filter . \
  --filter '@vize/tools' \
  --filter './ffi/node...' \
  --filter './cli/npm/vize...' \
  --filter './builders/vite...'
