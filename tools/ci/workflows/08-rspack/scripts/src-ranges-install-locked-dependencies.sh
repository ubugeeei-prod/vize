#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/08-rspack/scripts/src-ranges-install-locked-dependencies.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
vp install --frozen-lockfile --prefer-offline \
  --filter '@vizejs/rspack-plugin...' --filter '@vizejs/builder-shared...' \
  --filter '@vizejs/native...' --filter '@vize/tsrx-oracle...' \
  --filter '@vize/jsx-vapor-oracle...'
