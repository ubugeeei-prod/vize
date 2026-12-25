#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release-glibc-floor/install-packed-runtime-dependencies.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp install --frozen-lockfile --prefer-offline \
  --filter . \
  --filter '@vize/tools' \
  --filter './ffi/node...' \
  --filter './cli/npm/vize...' \
  --filter './builders/vite...'
