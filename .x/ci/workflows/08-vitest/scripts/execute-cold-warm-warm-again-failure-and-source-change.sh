#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/08-vitest/scripts/execute-cold-warm-warm-again-failure-and-source-change.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node ffi/node/scripts/test-preparation.mjs node .x/support/compat/vitest-module-cache.ts \
  --candidate builders/vite/dist/index.mjs \
  --output target/vitest-module-cache
