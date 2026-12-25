#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/08-rspack/scripts/src-ranges-retain-original-src-boundaries-complete-modules-and-source-maps.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node ffi/node/scripts/test-preparation.mjs node --test \
  builders/rspack/src/shared/src-blocks.test.ts \
  builders/rspack/src/shared/source-map.test.ts \
  builders/rspack/src/loader/index.test.ts
