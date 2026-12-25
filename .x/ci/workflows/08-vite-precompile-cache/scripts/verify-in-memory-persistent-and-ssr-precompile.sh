#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/08-vite-precompile-cache/scripts/verify-in-memory-persistent-and-ssr-precompile.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node --test --test-concurrency=1 \
  builders/vite/src/plugin/compiled-module-cache.test.ts \
  builders/vite/src/plugin/precompile-cache-path.test.ts \
  builders/vite/src/plugin/precompile.test.ts
